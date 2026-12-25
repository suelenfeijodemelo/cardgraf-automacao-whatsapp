// CardGraf SG — painel de gerenciamento da automação n8n + WAHA.
// Node com uma única dependência (driver `pg`): roda leve na VPS de
// 4 GB ao lado de WAHA, n8n e PostgreSQL.
//
// Este arquivo é só a MONTAGEM (ver docs/ARQUITETURA.md): cria os
// serviços, guarda sessão/login e despacha para os controllers em
// rotas/ por área (autenticação, painel, mensagem, promoções,
// sessão, interno, webhook — Etapa 3, 25/12/2026). Em produção quem serve a tela é o container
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
const rotasInterno = require('./rotas/interno');
const rotasWebhook = require('./rotas/webhook');
const rotasAutenticacao = require('./rotas/autenticacao');
const rotasPainel = require('./rotas/painel');
const rotasSessao = require('./rotas/sessao');
const rotasMensagem = require('./rotas/mensagem');
const rotasPromocoes = require('./rotas/promocoes');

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
  return true; // sinal de "rota tratada" para os controllers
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
  // Módulos da tela moram em js/ (Etapa 4): subpasta simples é
  // permitida, mas ".." nunca — nada fora da pasta pública.
  if (!/^[a-z0-9._/-]+$/i.test(nome) || nome.includes('..')) {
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
// Despacho na MESMA ordem de sempre: interno e webhook (token, rede
// interna), healthz, login, estáticos, portão de sessão+CSRF e só
// então os controllers logados. Controller que trata a rota devolve
// true; quem não reconhece devolve undefined e o próximo tenta.
async function tratar(req, res) {
  const url = new URL(req.url, 'http://painel');
  const rota = url.pathname;
  const metodo = req.method;
  const ip = req.socket.remoteAddress || '?';
  const ctx = { config, repositorio, painel, promocoes, resposta,
    envios, alertas, seguranca, saude, sessaoWhatsapp, dto, json,
    erroJson, lerCorpo, auditar, criarSessao, tokenDaRequisicao,
    loginBloqueado, registrarFalhaLogin, tentativas, comparacaoSegura,
    conferirSenha, hashToken, logInfo, logErro };

  if (rota.startsWith('/api/interno/')) {
    return rotasInterno.tratar(ctx, req, res, url, rota, metodo, ip);
  }
  if (metodo === 'POST' && rota === '/api/waha/webhook') {
    return rotasWebhook.tratar(ctx, req, res, url, rota, metodo, ip);
  }
  // --- saúde mínima p/ healthcheck do Docker/nginx (sem dado) ---
  if (metodo === 'GET' && rota === '/healthz') {
    return json(res, 200, { ok: true, servico: 'painel-api' });
  }
  if (metodo === 'POST' && rota === '/api/login') {
    return rotasAutenticacao.tratarPublico(
      ctx, req, res, url, rota, metodo, ip);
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

  for (const controller of [rotasAutenticacao.tratarLogado,
    rotasPainel.tratar, rotasSessao.tratar, rotasMensagem.tratar,
    rotasPromocoes.tratar]) {
    if (await controller(ctx, req, res, url, rota, metodo, ip)) return;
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
