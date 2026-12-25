// CardGraf SG — painel de gerenciamento da automação n8n + WAHA.
// Node com uma única dependência (driver `pg`): roda leve na VPS de
// 4 GB ao lado de WAHA, n8n e PostgreSQL.
//
// Este arquivo é só a FACHADA HTTP (ver docs/ARQUITETURA.md):
// rotas e login/sessão. Em produção quem serve a tela é o container
// painel-web (nginx, proxy /api para cá); a API só serve estáticos no
// fallback local documentado (PAINEL_SERVIR_ESTATICO=true). O resto
// mora em camadas:
// - lib/http/configuracao.js      ambiente validado na subida, sem expor segredo
// - lib/dto/dto.js               validação/conversão nas fronteiras (DTOs)
// - lib/repositories/repositorio-banco.js  estado no PostgreSQL (migrations SQL em
//                              painel/api/migrations/; importa o estado.json
//                              antigo uma única vez, com backup)
// - lib/clientes/cliente-*.js         WAHA, sistema de gestão e n8n (infraestrutura)
// - lib/services/servico-*.js         aplicação: painel e resposta automática
// - lib/telefones|senha|datas|textos|conversa.js  regras puras testáveis
//
// Segurança: login próprio com senha em hash scrypt, sessão em cookie
// HttpOnly e limite de tentativas de login. Envio real é automático:
// quem liga/desliga é o interruptor enviosReaisAtivos do painel (decisão
// da Suelen em 20/12/2026 — sem digitar ENVIAR). Ações destrutivas
// mantém confirmação digitada: TROCAR (mensagem de todas as lojas).
// Não há botão nem rota para limpar o banco (decisão da Suelen em
// 21/12/2026): a limpeza operacional é só manutenção interna fora da
// tela/API, documentada em docs/OPERACAO.md.
// Erro de API sai sempre no envelope { erro, codigo, campo? }: `erro` é
// o texto que a tela mostra, `codigo` é estável para tela/testes.
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { carregarConfiguracao } = require('./lib/http/configuracao');
const { ErroAplicacao, ErroValidacao } = require('./lib/http/erros');
const { logInfo, logErro } = require('./lib/http/log');
const dto = require('./lib/dto/dto');
const { criarRepositorioBanco } = require('./lib/repositories/repositorio-banco');
const { criarClienteWaha } = require('./lib/clientes/cliente-waha');
const { criarClienteGestao } = require('./lib/clientes/cliente-gestao');
const { criarClienteN8n } = require('./lib/clientes/cliente-n8n');
const { criarServicoRespostaAutomatica } =
  require('./lib/services/servico-resposta-automatica');
const { criarServicoPainel } = require('./lib/services/servico-painel');
const { criarServicoPromocoes } = require('./lib/services/servico-promocoes');
const { criarServicoSeguranca } = require('./lib/services/servico-seguranca');
const { criarServicoSaude } = require('./lib/services/servico-saude');
const { criarServicoEnvios } = require('./lib/services/servico-envios');
const { criarServicoAlertas } = require('./lib/services/servico-alertas');
const { criarServicoSessaoWhatsapp } =
  require('./lib/services/servico-sessao-whatsapp');
const { criarClienteBrevo } = require('./lib/clientes/cliente-brevo');
const { comparacaoSegura, conferirSenha, hashToken } = require('./lib/seguranca/senha');
const { agoraISO } = require('./lib/domain/datas');

// Configuração validada na subida: o que falta ou está em formato
// inválido aparece no log com o nome da variável, sem valor de segredo.
const { config, avisos, erros } = carregarConfiguracao(process.env, __dirname);
for (const erro of erros) logErro('configuracao', erro);
for (const aviso of avisos) logInfo('configuracao', `AVISO: ${aviso}`);

const repositorio = criarRepositorioBanco(config);
const waha = criarClienteWaha(config);
const gestao = criarClienteGestao(config);
const n8n = criarClienteN8n(config);
const envios = criarServicoEnvios({ config, repositorio });
const alertas = criarServicoAlertas(
  { config, repositorio, brevo: criarClienteBrevo(config) });
const resposta = criarServicoRespostaAutomatica(
  { config, repositorio, waha, gestao, envios, alertas });
const promocoes = criarServicoPromocoes(
  { config, repositorio, waha, resposta, envios });
const painel = criarServicoPainel(
  { config, repositorio, waha, gestao, n8n, resposta, promocoes,
    envios, alertas });
const sessaoWhatsapp = criarServicoSessaoWhatsapp({ waha });
const seguranca = criarServicoSeguranca({ config, repositorio });
const saude = criarServicoSaude(
  { config, repositorio, waha, n8n, gestao, resposta, alertas });

const SESSAO_DIAS = 7;

// ---------------------------------------------------------------- sessão
function criarSessao(res) {
  const token = crypto.randomBytes(32).toString('hex');
  repositorio.estado.sessoes[hashToken(token)] = {
    criadaEm: agoraISO(),
    expiraEm: new Date(Date.now() + SESSAO_DIAS * 86400000).toISOString(),
  };
  repositorio.salvar();
  res.setHeader('Set-Cookie',
    `painel_sessao=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSAO_DIAS * 86400}` +
    (config.cookieSeguro ? '; Secure' : ''));
}
function tokenDaRequisicao(req) {
  const cookies = Object.fromEntries(String(req.headers.cookie || '').split(';')
    .map(c => c.trim().split('=').map(decodeURIComponent)).filter(p => p[0]));
  return cookies.painel_sessao || '';
}
function sessaoValida(req) {
  const token = tokenDaRequisicao(req);
  if (!token) return false;
  const s = repositorio.estado.sessoes[hashToken(token)];
  return !!(s && new Date(s.expiraEm) >= new Date());
}

// Limite de tentativas de login por IP: 5 erros em 15 min bloqueia 15 min.
const tentativas = new Map();
function loginBloqueado(ip) {
  const t = tentativas.get(ip);
  return !!(t && t.bloqueadoAte > Date.now());
}
function registrarFalhaLogin(ip) {
  const t = tentativas.get(ip) || { erros: 0, bloqueadoAte: 0 };
  t.erros++;
  if (t.erros >= 5) { t.bloqueadoAte = Date.now() + 15 * 60000; t.erros = 0; }
  tentativas.set(ip, t);
}

// ---------------------------------------------------------------- HTTP
function json(res, status, corpo) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store' });
  res.end(JSON.stringify(corpo));
}
// Envelope único de erro da API (padrão do Sistema de Pedidos).
function erroJson(res, status, mensagem, codigo, campo = null) {
  return json(res, status, { erro: mensagem, codigo,
    ...(campo ? { campo } : {}) });
}
async function lerCorpo(req, limite = 200000) {
  const partes = [];
  let tamanho = 0;
  for await (const p of req) {
    tamanho += p.length;
    if (tamanho > limite) {
      throw new ErroAplicacao('Corpo da requisição grande demais.', 413);
    }
    partes.push(p);
  }
  if (!partes.length) return {};
  try {
    return JSON.parse(Buffer.concat(partes).toString('utf8'));
  } catch {
    throw new ErroValidacao('corpo',
      'Corpo da requisição não é JSON válido.');
  }
}

const TIPOS = { '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
function servirEstatico(res, caminho) {
  const nome = caminho === '/' ? 'index.html' : caminho.slice(1);
  if (!/^[a-z0-9._-]+$/i.test(nome)) {
    return erroJson(res, 404, 'Não encontrado.', 'ROTA_NAO_ENCONTRADA');
  }
  fs.readFile(path.join(config.diretorioPublico, nome), (err, dados) => {
    if (err) return erroJson(res, 404, 'Não encontrado.', 'ROTA_NAO_ENCONTRADA');
    res.writeHead(200, {
      'Content-Type': TIPOS[path.extname(nome)] || 'application/octet-stream',
      'Cache-Control': 'no-store' });
    res.end(dados);
  });
}

// ---------------------------------------------------------------- rotas
async function tratar(req, res) {
  const url = new URL(req.url, 'http://painel');
  const rota = url.pathname;
  const metodo = req.method;
  const ip = req.socket.remoteAddress || '?';

  // --- chamadas internas do workflow (rede do Docker, com token) ---
  if (rota.startsWith('/api/interno/')) {
    if (!config.painelToken ||
        !comparacaoSegura(req.headers['x-painel-token'], config.painelToken)) {
      return erroJson(res, 401, 'Token interno inválido.', 'TOKEN_INVALIDO');
    }
    if (metodo === 'GET' && rota === '/api/interno/config') {
      return json(res, 200, await painel.configInterna());
    }
    if (metodo === 'POST' && rota === '/api/interno/execucao') {
      const execucao = await painel.registrarExecucao(
        dto.execucaoDTO(await lerCorpo(req)));
      return json(res, 201, { ok: true, id: execucao.id });
    }
    // Fila idempotente/limite global: o workflow reserva ANTES de
    // enviar e transiciona conforme o WAHA/gestão respondem.
    if (metodo === 'POST' && rota === '/api/interno/fila/reservar') {
      const reserva = await envios.reservar(
        dto.filaReservaDTO(await lerCorpo(req)));
      return json(res, reserva.permitido ? 201 : 200, reserva);
    }
    const filaMatch = /^\/api\/interno\/fila\/([a-z0-9-]+)\/transicao$/
      .exec(rota);
    if (metodo === 'POST' && filaMatch) {
      const dados = dto.filaTransicaoDTO(await lerCorpo(req));
      const item = await envios.transicionar(
        filaMatch[1], dados.para, dados.motivo);
      return json(res, 200, { ok: true, item });
    }
    if (metodo === 'GET' && rota === '/api/interno/optout') {
      const telefone = url.searchParams.get('telefone') || '';
      return json(res, 200, {
        optout: await envios.estaEmOptout(telefone) });
    }
    // backup.sh sinaliza sucesso/falha (além do arquivo de status).
    if (metodo === 'POST' && rota === '/api/interno/backup-status') {
      const status = dto.backupStatusDTO(await lerCorpo(req));
      await repositorio.registrarAuditoria({
        ator: 'sistema', acao: 'backup_status',
        resultado: status.resultado,
        detalhe: status.detalhe || status.em || null,
      }).catch(() => {});
      if (status.resultado === 'falha') {
        await alertas.notificar('backup_falhou',
          'O backup do painel falhou' +
          (status.detalhe ? `: ${status.detalhe}` : '') +
          '. Rode ./backup.sh na VPS e confira a chave/destino.');
      }
      return json(res, 200, { ok: true });
    }
    return erroJson(res, 404, 'Rota interna não encontrada.', 'ROTA_NAO_ENCONTRADA');
  }

  // --- webhook do WAHA (mensagem recebida; rede interna, com token) ---
  if (metodo === 'POST' && rota === '/api/waha/webhook') {
    if (!config.wahaWebhookToken ||
        !comparacaoSegura(req.headers['x-webhook-token'], config.wahaWebhookToken)) {
      return erroJson(res, 401, 'Token do webhook inválido.', 'TOKEN_INVALIDO');
    }
    const evento = dto.webhookWahaDTO(await lerCorpo(req));
    if (evento.evento !== 'message') {
      logInfo('resposta-automatica', `evento ignorado: ${evento.evento}`);
      return json(res, 200, { ok: true, ignorado: `evento ${evento.evento}` });
    }
    try {
      const resultado = await resposta.processarMensagemRecebida(evento.mensagem);
      return json(res, 200, { ok: true, ...resultado });
    } catch (e) {
      logErro('resposta-automatica', `erro ao processar mensagem: ${e.message}`);
      return erroJson(res, e.status || 502, e.message,
        e.codigo || 'SERVICO_EXTERNO_INDISPONIVEL', e.campo || null);
    }
  }

  // --- saúde mínima p/ healthcheck do Docker/nginx (sem dado) ---
  if (metodo === 'GET' && rota === '/healthz') {
    return json(res, 200, { ok: true, servico: 'painel-api' });
  }

  // --- login ---
  if (metodo === 'POST' && rota === '/api/login') {
    if (!config.painelSenhaHash) {
      return erroJson(res, 503, 'Painel sem senha configurada. Rode o instalador da VPS para definir a senha do painel.', 'PAINEL_SEM_SENHA');
    }
    if (loginBloqueado(ip)) {
      return erroJson(res, 429, 'Muitas tentativas. Espere 15 minutos e tente de novo.', 'MUITAS_TENTATIVAS');
    }
    const credenciais = dto.loginDTO(await lerCorpo(req));
    const usuarioOk = comparacaoSegura(credenciais.usuario, config.painelUsuario);
    const senhaOk = conferirSenha(credenciais.senha, config.painelSenhaHash);
    if (!usuarioOk || !senhaOk) {
      registrarFalhaLogin(ip);
      await auditar(req, 'login', 'falha', 'usuário ou senha incorretos', 'desconhecido');
      return erroJson(res, 401, 'Usuário ou senha incorretos.', 'CREDENCIAIS_INVALIDAS');
    }
    // 2FA opcional: só pede código se estiver ativado. Sem código,
    // a tela mostra o campo e reenvia; isso não conta como falha.
    if (seguranca.ativo() && !credenciais.codigo) {
      return json(res, 401, {
        erro: 'Informe o código do aplicativo autenticador (ou um código de recuperação).',
        codigo: '2FA_NECESSARIO', campo: 'codigo', requer2fa: true,
      });
    }
    const conferencia2fa = seguranca.verificarCodigoLogin(credenciais.codigo);
    if (!conferencia2fa.ok) {
      registrarFalhaLogin(ip);
      await auditar(req, 'login', 'falha', 'código 2FA incorreto', 'desconhecido');
      return json(res, 401, {
        erro: 'Código 2FA incorreto. Confira o aplicativo e tente de novo.',
        codigo: '2FA_CODIGO_INVALIDO', campo: 'codigo', requer2fa: true,
      });
    }
    tentativas.delete(ip);
    criarSessao(res);
    await auditar(req, 'login', 'sucesso',
      conferencia2fa.usouRecuperacao
        ? `entrou com código de recuperação (${conferencia2fa.codigosRestantes} restante(s))`
        : (seguranca.ativo() ? 'entrou com senha e 2FA' : 'entrou com senha'));
    return json(res, 200, { ok: true, usuario: config.painelUsuario });
  }

  if (!rota.startsWith('/api/')) {
    // Produção: tela é do painel-web. Fallback local documentado só
    // com PAINEL_SERVIR_ESTATICO=true (rodar sem o container web).
    if (config.servirEstatico) return servirEstatico(res, rota);
    return erroJson(res, 404,
      'A tela do painel é servida pelo container painel-web; esta é só a API.',
      'ROTA_NAO_ENCONTRADA');
  }

  // --- daqui para baixo, só com sessão ---
  if (!sessaoValida(req)) {
    return erroJson(res, 401, 'Sessão expirada. Entre de novo.', 'NAO_AUTENTICADO');
  }
  if (metodo === 'POST' && req.headers['x-painel'] !== '1') {
    return erroJson(res, 403, 'Requisição sem o cabeçalho do painel.', 'SEM_PERMISSAO');
  }

  if (metodo === 'POST' && rota === '/api/logout') {
    const token = tokenDaRequisicao(req);
    if (token) delete repositorio.estado.sessoes[hashToken(token)];
    repositorio.salvar();
    res.setHeader('Set-Cookie',
      'painel_sessao=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    await auditar(req, 'logout', 'sucesso');
    return json(res, 200, { ok: true });
  }
  if (metodo === 'GET' && rota === '/api/saude') {
    return json(res, 200, await saude.verificar());
  }
  if (metodo === 'GET' && rota === '/api/auditoria') {
    const eventos = await repositorio.listarAuditoria(100);
    return json(res, 200, { eventos: eventos.map(dto.auditoriaSaidaDTO) });
  }
  if (metodo === 'GET' && rota === '/api/seguranca') {
    return json(res, 200, seguranca.estado());
  }
  if (metodo === 'POST' && rota.startsWith('/api/seguranca/2fa/')) {
    const dados2fa = dto.doisFatoresDTO(await lerCorpo(req));
    const acao2fa = rota.slice('/api/seguranca/2fa/'.length);
    try {
      if (acao2fa === 'iniciar') {
        const r = seguranca.iniciarAtivacao(dados2fa.senha);
        await auditar(req, '2fa_iniciar', 'sucesso', 'ativação iniciada');
        return json(res, 200, r);
      }
      if (acao2fa === 'confirmar') {
        const r = seguranca.confirmarAtivacao(dados2fa.senha, dados2fa.codigo);
        await auditar(req, '2fa_ativar', 'sucesso', '2FA ativado');
        return json(res, 200, r);
      }
      if (acao2fa === 'desativar') {
        const r = seguranca.desativar(dados2fa.senha, dados2fa.codigo);
        await auditar(req, '2fa_desativar', 'sucesso', '2FA desativado');
        return json(res, 200, r);
      }
    } catch (e) {
      await auditar(req, `2fa_${acao2fa}`, 'falha', e.message);
      throw e;
    }
    return erroJson(res, 404, 'Rota não encontrada.', 'ROTA_NAO_ENCONTRADA');
  }
  if (metodo === 'GET' && rota === '/api/resumo') {
    return json(res, 200, await painel.resumo());
  }
  // Janela de envio configurável (dias + horas, America/Recife).
  if (metodo === 'GET' && rota === '/api/janela-envio') {
    return json(res, 200, painel.dadosJanelaEnvio());
  }
  if (metodo === 'POST' && rota === '/api/janela-envio') {
    const janela = dto.janelaEnvioDTO(await lerCorpo(req));
    const r = painel.salvarJanelaEnvio(janela);
    await auditar(req, 'janela_envio_salvar', 'sucesso',
      r.janelaEnvio.descricao);
    return json(res, 200, r);
  }
  // Sessão do WhatsApp (WAHA): status, controle e QR Code. Tudo atrás
  // do login; POST exige o cabeçalho do painel (CSRF) como as demais
  // rotas, e o QR também — ele é credencial de pareamento, buscado
  // pela tela via fetch (nunca <img> direto, nunca logado/gravado).
  if (metodo === 'GET' && rota === '/api/sessao-whatsapp') {
    return json(res, 200, { sessao: await sessaoWhatsapp.status() });
  }
  if (metodo === 'GET' && rota === '/api/sessao-whatsapp/qr') {
    if (req.headers['x-painel'] !== '1') {
      return erroJson(res, 403, 'Requisição sem o cabeçalho do painel.', 'SEM_PERMISSAO');
    }
    const qr = await sessaoWhatsapp.qrCode();
    res.writeHead(200, { 'Content-Type': qr.tipoMime,
      'Cache-Control': 'no-store' });
    return res.end(qr.dados);
  }
  const sessaoMatch = /^\/api\/sessao-whatsapp\/([a-z]+)$/.exec(rota);
  if (metodo === 'POST' && sessaoMatch) {
    const comando = dto.sessaoWhatsappDTO(sessaoMatch[1]);
    if (!comando) {
      return erroJson(res, 404, 'Ação de sessão não encontrada.', 'ROTA_NAO_ENCONTRADA');
    }
    await lerCorpo(req); // corpo vazio/{}; consome para não travar a conexão
    try {
      const r = await sessaoWhatsapp.controlar(comando.acao);
      await auditar(req, `sessao_whatsapp_${comando.acao}`, 'sucesso',
        `sessão ${config.wahaSessao}: ${r.acaoEfetiva}`);
      return json(res, 200, r);
    } catch (e) {
      await auditar(req, `sessao_whatsapp_${comando.acao}`, 'falha',
        e.message);
      throw e;
    }
  }
  if (metodo === 'GET' && rota === '/api/fila') {
    return json(res, 200, await painel.fila());
  }
  if (metodo === 'GET' && rota === '/api/historico') {
    const historico = await painel.historico();
    historico.auditoria = (await repositorio.listarAuditoria(50))
      .map(dto.auditoriaSaidaDTO);
    return json(res, 200, historico);
  }
  if (metodo === 'GET' && rota === '/api/resposta-automatica') {
    return json(res, 200, painel.dadosRespostaAutomatica());
  }
  if (metodo === 'POST' && rota === '/api/resposta-automatica') {
    const r = painel.salvarRespostaAutomatica(
      dto.respostaAutomaticaDTO(await lerCorpo(req)));
    await auditar(req, 'resposta_automatica_salvar', 'sucesso');
    return json(res, 200, r);
  }
  if (metodo === 'GET' && rota === '/api/mensagem') {
    return json(res, 200, await painel.dadosMensagem());
  }
  if (metodo === 'POST' && rota === '/api/mensagem') {
    const dadosMensagem = dto.mensagemDTO(await lerCorpo(req));
    const r = painel.salvarMensagem(dadosMensagem);
    await auditar(req, 'mensagem_salvar', 'sucesso',
      dadosMensagem.texto ? 'mensagem padrão salva' : 'mensagem padrão removida');
    return json(res, 200, r);
  }
  // Anexo da mensagem de prospecção (imagem/PDF até 5 MB em base64:
  // corpo maior que o padrão, só nesta rota e na de listas).
  if (metodo === 'POST' && rota === '/api/mensagem/anexo') {
    const dadosAnexo = dto.anexoMensagemDTO(await lerCorpo(req, 9000000));
    const r = painel.salvarAnexoMensagem(dadosAnexo);
    await auditar(req, 'anexo_salvar', 'sucesso',
      `anexo "${dadosAnexo.anexo.nome}" na mensagem`);
    return json(res, 200, r);
  }
  if (metodo === 'POST' && rota === '/api/mensagem/anexo/remover') {
    const r = painel.removerAnexoMensagem();
    await auditar(req, 'anexo_remover', 'sucesso');
    return json(res, 200, r);
  }
  if (metodo === 'GET' && rota === '/api/mensagem/anexo/conteudo') {
    const anexo = painel.anexoMensagemAtual();
    if (!anexo) {
      return erroJson(res, 404, 'Nenhum anexo salvo na mensagem.', 'ANEXO_NAO_ENCONTRADO');
    }
    res.writeHead(200, { 'Content-Type': anexo.tipoMime,
      'Content-Disposition': `inline; filename="${anexo.nome}"`,
      'Cache-Control': 'no-store' });
    return res.end(Buffer.from(anexo.base64, 'base64'));
  }
  // Listas de promoção (aba Promoções): criar/editar/excluir/executar.
  if (metodo === 'GET' && rota === '/api/promocoes') {
    return json(res, 200, await promocoes.dadosPromocoes());
  }
  if (metodo === 'POST' && rota === '/api/promocoes') {
    const r = promocoes.criarLista(
      dto.listaPromocaoDTO(await lerCorpo(req, 9000000)));
    await auditar(req, 'lista_promocao_criar', 'sucesso',
      `lista "${r.lista.nome}" (${r.lista.totalNumeros} número(s))`);
    return json(res, 201, r);
  }
  const listaMatch = /^\/api\/promocoes\/([a-z0-9-]+)(\/(excluir|executar))?$/
    .exec(rota);
  if (metodo === 'POST' && listaMatch) {
    const [, id, , acaoLista] = listaMatch;
    if (acaoLista === 'excluir') {
      const r = promocoes.excluirLista(id);
      await auditar(req, 'lista_promocao_excluir', 'sucesso', r.aviso);
      return json(res, 200, r);
    }
    if (acaoLista === 'executar') {
      try {
        const r = await promocoes.executarLista(id);
        await auditar(req, 'promocao_enviar', 'sucesso', r.aviso);
        return json(res, 200, r);
      } catch (e) {
        await auditar(req, 'promocao_enviar', 'falha', e.message);
        throw e;
      }
    }
    const r = promocoes.editarLista(id,
      dto.listaPromocaoDTO(await lerCorpo(req, 9000000)));
    await auditar(req, 'lista_promocao_editar', 'sucesso',
      `lista "${r.lista.nome}"`);
    return json(res, 200, r);
  }
  if (metodo === 'POST' && rota === '/api/mensagem/aplicar-todas') {
    dto.aplicarTodasDTO(await lerCorpo(req));
    const r = await painel.aplicarMensagemTodas();
    await auditar(req, 'mensagem_aplicar_todas',
      r.ok ? 'sucesso' : 'parcial',
      `${r.atualizadas} de ${r.total} loja(s) atualizadas`);
    return json(res, 200, r);
  }

  // Fase 1/2/3 logadas: alertas, fila, opt-outs, funil, campanha.
  if (metodo === 'GET' && rota === '/api/alertas') {
    return json(res, 200, { ...alertas.estado(),
      historico: await repositorio.listarAlertas().catch(() => []) });
  }
  if (metodo === 'POST' && rota === '/api/alertas/testar') {
    const r = await alertas.testar();
    await auditar(req, 'alerta_teste', r.enviado ? 'sucesso' : 'falha',
      r.aviso);
    return json(res, r.enviado ? 200 : 409, { ok: r.enviado, ...r });
  }
  if (metodo === 'GET' && rota === '/api/fila-envios') {
    return json(res, 200, await envios.listarFilaSaida(100));
  }
  const resolverMatch = /^\/api\/fila-envios\/([a-z0-9-]+)\/resolver$/
    .exec(rota);
  if (metodo === 'POST' && resolverMatch) {
    const dados = dto.resolverIncertoDTO(await lerCorpo(req));
    const r = await envios.resolverIncerto(resolverMatch[1], dados.resolucao);
    await auditar(req, 'fila_resolver_incerto', 'sucesso',
      `${resolverMatch[1]}: ${dados.resolucao}`);
    return json(res, 200, r);
  }
  if (metodo === 'GET' && rota === '/api/optouts') {
    return json(res, 200, await envios.listarOptoutsSaida());
  }
  if (metodo === 'GET' && rota === '/api/funil') {
    return json(res, 200, await envios.funil());
  }
  const funilMatch = /^\/api\/funil\/([A-Za-z0-9-]+)\/marcar$/.exec(rota);
  if (metodo === 'POST' && funilMatch) {
    const dados = dto.marcarProtocoloDTO(await lerCorpo(req));
    const r = await envios.marcarProtocolo(
      funilMatch[1], dados.campo, config.painelUsuario);
    await auditar(req, 'funil_marcar', 'sucesso',
      `${funilMatch[1]} como ${dados.campo}`);
    return json(res, 200, r);
  }
  if (metodo === 'POST' && rota === '/api/configuracao-campanha') {
    const r = envios.salvarConfiguracaoCampanha(
      dto.configuracaoCampanhaDTO(await lerCorpo(req)));
    await auditar(req, 'configuracao_campanha', 'sucesso', r.aviso);
    return json(res, 200, r);
  }
  if (metodo === 'POST' && rota === '/api/campanha/retomar') {
    const r = envios.retomarCampanha();
    await auditar(req, 'campanha_retomar', 'sucesso',
      'retomada manual após pausa automática por SAIR');
    return json(res, 200, r);
  }

  if (metodo === 'POST' && rota.startsWith('/api/acoes/')) {
    const comando = dto.comandoDTO(
      rota.slice('/api/acoes/'.length), await lerCorpo(req));
    if (!comando) return erroJson(res, 404, 'Ação não encontrada.', 'ROTA_NAO_ENCONTRADA');
    if (comando.acao === 'testar-fluxo') {
      try {
        const r = await painel.testarFluxo(comando);
        await auditar(req, 'teste_fluxo', 'sucesso', 'teste de fluxo enviado');
        return json(res, 200, r);
      } catch (e) {
        await auditar(req, 'teste_fluxo', 'falha', e.message);
        throw e;
      }
    }
    if (comando.acao === 'executar') {
      try {
        const r = await painel.executarAgora();
        await auditar(req, 'executar_agora', 'sucesso', r.aviso);
        return json(res, 200, r);
      } catch (e) {
        await auditar(req, 'executar_agora', 'falha', e.message);
        throw e;
      }
    }
    if (comando.acao === 'reenviar-encaminhamento') {
      try {
        const contato = await resposta.reenviarEncaminhamento(comando.protocolo);
        await auditar(req, 'reenviar_encaminhamento', 'sucesso',
          `protocolo ${contato.protocolo}`);
        return json(res, 200, { ok: true, protocolo: contato.protocolo,
          aviso: `Encaminhamento do protocolo ${contato.protocolo} ` +
            'reenviado para o número da CardGraf.' });
      } catch (e) {
        return erroJson(res, e.status || 502, e.message +
          ' O aviso continua guardado no painel para nova tentativa.',
          e.codigo || 'SERVICO_EXTERNO_INDISPONIVEL', e.campo || null);
      }
    }
    const r = painel.aplicarComando(comando);
    if (r) {
      const detalhe = comando.acao === 'modo' ? `modo ${comando.modo}`
        : ('ativo' in comando
          ? `${comando.acao} ${comando.ativo ? 'ligado' : 'desligado'}`
          : comando.acao);
      await auditar(req, 'comando_painel', 'sucesso', detalhe);
    }
    return json(res, 200, r);
  }

  return erroJson(res, 404, 'Rota não encontrada.', 'ROTA_NAO_ENCONTRADA');
}

// Auditoria sem dado sensível: ação, resultado e detalhe curto.
// Nunca senha, código 2FA, token ou conteúdo de mensagem.
function auditar(req, acao, resultado, detalhe = null, ator = null) {
  return repositorio.registrarAuditoria({
    ator: ator || config.painelUsuario, acao, resultado, detalhe,
    ip: req.socket.remoteAddress || null,
  });
}

const servidor = http.createServer((req, res) => {
  tratar(req, res).catch(e => {
    if (e instanceof ErroAplicacao) {
      return erroJson(res, e.status, e.message, e.codigo, e.campo || null);
    }
    logErro('painel', `erro interno: ${e.message}`);
    if (!res.headersSent) {
      erroJson(res, 500, 'Erro interno do painel.', 'ERRO_INTERNO');
    }
  });
});
// Sobe só depois de conectar no PostgreSQL, aplicar as migrations e
// carregar o estado (importando o estado.json antigo, se houver).
// Sem banco, o painel não sobe em silêncio com arquivo: o erro nomeia
// a causa no log e o processo termina para o Docker mostrar o problema.
repositorio.carregar()
  .then(() => {
    servidor.listen(config.porta, '0.0.0.0', () => {
      console.log(`Painel CardGraf ouvindo na porta ${config.porta} ` +
        '(dados no PostgreSQL).');
      // Conferência periódica de saúde/alertas (sessão caída,
      // agendamento que não rodou, backup que falhou, encaminhamento
      // pendente) sem depender de abrir a tela. Não envia mensagem
      // nenhuma para cliente: só alerta operacional, com anti-spam.
      if (config.alertasIntervaloMinutos > 0) {
        const conferir = () => saude.verificar().catch((e) =>
          logErro('saude', `conferência periódica falhou: ${e.message}`));
        setTimeout(conferir, 30000).unref();
        setInterval(conferir,
          config.alertasIntervaloMinutos * 60000).unref();
      }
    });
  })
  .catch((e) => {
    logErro('banco', `painel não subiu: ${e.message}`);
    process.exit(1);
  });

// Desligamento limpo: espera a última gravação no banco antes de sair.
for (const sinal of ['SIGTERM', 'SIGINT']) {
  process.on(sinal, () => {
    servidor.close(() => {
      repositorio.fechar().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
