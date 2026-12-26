// CardGraf SG — cliente do WAHA (WhatsApp). Camada de infraestrutura:
// só fala com a API e converte a resposta pelo DTO; quem decide o que
// fazer com o resultado são os serviços.
// --- Guia de estudo (Lote 3, clientes) ---
// Para que serve: é a única peça do painel que fala com o WAHA (a
// ponte com o WhatsApp): status da sessão, conferir se número tem
// WhatsApp, enviar texto/anexo, resolver identidade oculta (@lid),
// iniciar/parar/reiniciar a sessão e buscar o QR Code.
// Quem chama: server.js monta uma vez (criarClienteWaha(config)) e
// entrega pronto aos serviços — servico-painel.js (status, teste de
// fluxo), servico-promocoes.js (conferir/enviar),
// servico-resposta-automatica.js (enviar, resolver @lid),
// servico-sessao-whatsapp.js (status/controle/QR) e
// servico-saude.js (status). A tela NUNCA chama o WAHA direto.
// O que ele chama: http/http-json.js (buscarJSON, com timeout),
// dto/dto.js (converte a resposta crua do WAHA), domain/telefones.js
// (nono dígito, máscara), http/erros.js e http/log.js.
// Cuidados que valem para o arquivo inteiro: a chave do WAHA
// (config.wahaApiKey, vinda do .env da VPS) só sai no cabeçalho
// X-Api-Key entre containers — nunca vai para o navegador, nunca
// entra em log nem em mensagem de erro (o detalhe externo passa por
// resumirErroExterno com a lista de segredos). Ele NÃO decide regra
// (janela, limite, opt-out): só executa e devolve o resultado ou um
// erro nomeado para o serviço decidir.
'use strict';

const { buscarJSON } = require('../http/http-json');
const { ErroAplicacao, resumirErroExterno } = require('../http/erros');
const { sessaoWahaDTO, conferenciaWhatsAppDTO, lidDTO } = require('../dto/dto');
const { semNono, formatarTelefone, formasComSemNono,
  mascararIdentificador, telefoneDeIdentificador } = require('../domain/telefones');
const { logErro } = require('../http/log');

// criarClienteWaha(config)
// Recebe: config, a configuração já validada na subida (endereço do
// WAHA, nome da sessão, chave e número esperado — tudo do .env).
// Devolve: o objeto com as funções abaixo, fechado sobre a config
// (closure: as funções internas enxergam config sem recebê-la de
// novo a cada chamada). Exemplo: const waha = criarClienteWaha(config);
// depois waha.status(). Nos testes, troca-se este cliente inteiro
// por um de mentira (mock), sem WAHA de verdade.
function criarClienteWaha(config) {
  // Cabeçalho de autenticação montado uma vez e reusado em toda
  // chamada. segredos é a lista que resumirErroExterno apaga de
  // qualquer detalhe vindo de fora, para a chave e o token do painel
  // nunca vazarem numa mensagem de erro mostrada na tela.
  const cabecalhos = { 'X-Api-Key': config.wahaApiKey };
  const segredos = [config.wahaApiKey, config.painelToken];

  // status()
  // Recebe: nada. Devolve: { alcancavel, status, numeroConectado,
  // numeroEsperadoConfigurado, numeroEsperado, numeroConfere }.
  // Exemplo: sessão logada no número certo devolve status 'WORKING'
  // e numeroConfere true; WAHA fora do ar devolve alcancavel false
  // (não lança erro: quem chama mostra 'sem contato' na tela).
  // Porquê: a comparação do número é SEM o nono dígito dos dois
  // lados (semNono), porque o WhatsApp guarda alguns números
  // brasileiros sem ele — comparar cru reprovaria o número certo.
  // Timeout curto (8s): status é consulta de tela/saúde, não pode
  // travar o painel esperando um WAHA morto. numeroConfere false
  // é trava de envio nos serviços (falha fechada).
  async function status() {
    const esperado = semNono(config.numeroEsperado);
    const base = {
      numeroEsperadoConfigurado: !!esperado,
      numeroEsperado: esperado ? formatarTelefone(esperado) : null,
    };
    try {
      const r = await buscarJSON(
        `${config.wahaUrl}/api/sessions/${encodeURIComponent(config.wahaSessao)}`,
        { headers: cabecalhos }, 8000, 'o WAHA');
      const sessao = sessaoWahaDTO(r.corpo);
      const conectado = semNono(sessao.meId);
      return {
        alcancavel: r.status === 200,
        status: sessao.status,
        numeroConectado: conectado ? formatarTelefone(conectado) : null,
        ...base,
        numeroConfere: !!(conectado && esperado && conectado === esperado),
      };
    } catch {
      return { alcancavel: false, status: null, numeroConectado: null,
        ...base, numeroConfere: false };
    }
  }

  // Confere se o número tem WhatsApp, testando com e sem o nono dígito
  // (o WhatsApp guarda alguns números brasileiros sem ele). Devolve
  // {existe, chatId} ou null se a consulta não deu resposta conclusiva.
  // conferirWhatsApp(telefone)
  // Recebe: telefone em dígitos. Devolve: { existe, chatId } com o
  // chatId que o próprio WAHA reconhece, { existe: false } se as
  // duas formas responderam que não existe, ou null se nenhuma
  // consulta foi conclusiva (WAHA fora, erro HTTP). Exemplo:
  // conferirWhatsApp('55DDD9XXXXXXXX') pode devolver o chatId sem o
  // nono dígito, e é esse chatId que o envio deve usar.
  // Porquê null ≠ false: 'não consegui perguntar' não pode virar
  // 'não tem WhatsApp' e pular a loja — quem chama decide o que
  // fazer com a dúvida. Erro numa forma não desiste: tenta a outra.
  async function conferirWhatsApp(telefone) {
    let conclusivo = false;
    for (const forma of formasComSemNono(telefone)) {
      try {
        const qs = new URLSearchParams({ phone: forma, session: config.wahaSessao });
        const r = await buscarJSON(
          `${config.wahaUrl}/api/contacts/check-exists?${qs}`,
          { headers: cabecalhos }, 10000, 'o WAHA');
        if (r.status !== 200) continue;
        conclusivo = true;
        const conferencia = conferenciaWhatsAppDTO(r.corpo, forma);
        if (conferencia.existe) return conferencia;
      } catch { /* tenta a outra forma */ }
    }
    return conclusivo ? { existe: false, chatId: null } : null;
  }

  // Envia texto pelo WAHA. Sem chatId conhecido, resolve antes pelo
  // check-exists (com/sem nono dígito) e usa o chatId que o WAHA
  // devolver — montar "telefone@c.us" direto fez o encaminhamento para
  // o número da CardGraf falhar com HTTP 500 no teste real de
  // 20/12/2026 23:59, porque o identificador aceito nem sempre é o
  // telefone digitado. Consulta inconclusiva: formato direto como
  // último recurso.
  // resolverDestino(telefoneDigitos, chatId) — uso interno.
  // Recebe: telefone em dígitos e/ou chatId já conhecido (ex.: o
  // identificador de quem respondeu, inclusive @lid). Devolve: o
  // destino final do envio. Exemplo: com chatId conhecido, devolve
  // ele sem consultar nada; sem chatId, pergunta ao check-exists.
  // Porquê: se a conferência confirma que NÃO tem WhatsApp, lança
  // erro nomeado e nada é enviado (falha fechada, sem chute); se a
  // consulta foi inconclusiva (null), usa 'telefone@c.us' como
  // último recurso — travar todo envio porque a consulta falhou
  // seria pior, e o WAHA ainda pode aceitar o formato direto.
  async function resolverDestino(telefoneDigitos, chatId) {
    let destino = chatId || '';
    if (!destino && telefoneDigitos) {
      const conferencia = await conferirWhatsApp(telefoneDigitos);
      if (conferencia?.existe && conferencia.chatId) destino = conferencia.chatId;
      else if (conferencia && !conferencia.existe) {
        const erro = new ErroAplicacao(
          `Número ${formatarTelefone(telefoneDigitos)} sem WhatsApp ` +
          'confirmado (testei com e sem o nono dígito); nada foi enviado.', 502);
        logErro('waha', `envio não tentado: ${erro.message}`);
        throw erro;
      }
    }
    if (!destino) destino = `${telefoneDigitos}@c.us`;
    return destino;
  }

  // Envia a mensagem com ou sem anexo. Com anexo (imagem/PDF já
  // validado em lib/domain/anexos.js), usa sendImage/sendFile do WAHA com o
  // texto como legenda — uma mensagem só, como a Suelen pediu. Se o
  // WAHA recusar, lança erro nomeando o anexo: quem chama NÃO marca
  // como enviado e registra o motivo.
  // enviarMensagem(telefoneDigitos, texto, chatId, anexo)
  // Recebe: destino (telefone e/ou chatId), o texto e, opcional, o
  // anexo já validado (tipo, tipoMime, nome, base64). Devolve: o
  // corpo da resposta do WAHA quando ele aceita. Exemplo: promoção
  // com imagem chama com anexo e o texto vira a legenda, numa
  // mensagem só. Recusa do WAHA lança ErroAplicacao 502 nomeando o
  // anexo e o HTTP — quem chama NÃO marca como enviado.
  // Porquê timeout de 60s (o maior daqui): enviar mídia pelo
  // WhatsApp demora mais que consultar status; timeout curto
  // marcaria como falha um envio que ainda estava saindo. O log de
  // recusa mascara o destino (mascararIdentificador): telefone
  // inteiro nunca vai para log.
  async function enviarMensagem(telefoneDigitos, texto, chatId, anexo) {
    const destino = await resolverDestino(telefoneDigitos, chatId);
    const rota = !anexo ? '/api/sendText'
      : (anexo.tipo === 'imagem' ? '/api/sendImage' : '/api/sendFile');
    const corpo = !anexo
      ? { session: config.wahaSessao, chatId: destino, text: texto }
      : { session: config.wahaSessao, chatId: destino, caption: texto,
          file: { mimetype: anexo.tipoMime, filename: anexo.nome,
            data: anexo.base64 } };
    const r = await buscarJSON(`${config.wahaUrl}${rota}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...cabecalhos },
      body: JSON.stringify(corpo),
    }, 60000, 'o WAHA');
    if (r.status < 200 || r.status >= 300) {
      const detalhe = resumirErroExterno(r.corpo, segredos);
      logErro('waha', `envio recusado (HTTP ${r.status}) para ` +
        `${mascararIdentificador(destino)}${detalhe ? `: ${detalhe}` : ''}`);
      throw new ErroAplicacao(`WAHA recusou o envio` +
        `${anexo ? ` do anexo "${anexo.nome}"` : ''} (HTTP ${r.status})` +
        `${detalhe ? `: ${detalhe}` : ''}. Nada foi marcado como enviado.`, 502);
    }
    return r.corpo;
  }

  // enviarTexto(telefoneDigitos, texto, chatId)
  // Atalho de enviarMensagem sem anexo, para quem só manda texto
  // (resposta automática, menu, encaminhamento). Recebe e devolve o
  // mesmo que enviarMensagem com anexo null.
  async function enviarTexto(telefoneDigitos, texto, chatId) {
    return enviarMensagem(telefoneDigitos, texto, chatId, null);
  }

  // Lids API do WAHA: identidade oculta (@lid) -> telefone real.
  // Erro real de 20/12/2026: ignorar @lid fazia a resposta automática
  // não disparar em silêncio.
  // resolverLidParaTelefone(lid)
  // Recebe: o identificador oculto (ex.: '123456@lid'). Devolve: o
  // telefone real em dígitos, ou '' se não der para resolver.
  // Exemplo: a resposta automática recebe @lid, resolve aqui e
  // acha a loja pelo telefone. Porquê devolver '' em vez de lançar:
  // falhar a resolução não pode derrubar o webhook — quem chama
  // ainda responde para o próprio @lid recebido. Só os dígitos do
  // lid vão na URL (encodeURIComponent também), nunca o texto cru.
  async function resolverLidParaTelefone(lid) {
    const digitos = String(lid || '').replace(/\D/g, '');
    if (!digitos) return '';
    try {
      const r = await buscarJSON(
        `${config.wahaUrl}/api/${encodeURIComponent(config.wahaSessao)}/lids/${encodeURIComponent(digitos)}`,
        { headers: cabecalhos }, 10000, 'o WAHA');
      if (r.status !== 200) return '';
      return telefoneDeIdentificador(lidDTO(r.corpo).pn);
    } catch { return ''; }
  }

  // Controle da sessão default pelo painel (cartão Sessão do
  // WhatsApp): POST /api/sessions/{session}/start|stop|restart do
  // WAHA, com a chave só no cabeçalho interno. WAHA fora do ar ou
  // recusando vira erro nomeado (nunca "algo deu errado"), sem vazar
  // a chave no detalhe resumido.
  // Mapa ação em português (o que a tela pede) → rota do WAHA. Ação
  // fora do mapa é recusada com 400 nomeando a ação, antes de
  // qualquer chamada de rede: nada de montar URL com texto livre.
  const ROTAS_SESSAO = { iniciar: 'start', parar: 'stop',
    reiniciar: 'restart' };
  // controlarSessao(acao)
  // Recebe: 'iniciar', 'parar' ou 'reiniciar'. Devolve:
  // { ok: true, acao }. Exemplo: botão Parar sessão chama
  // controlarSessao('parar'). WAHA fora do ar vira erro 502 com
  // código WAHA_INDISPONIVEL; recusa vira WAHA_RECUSOU — códigos
  // estáveis para a tela/teste reconhecerem a causa sem ler texto.
  // Timeout de 30s: iniciar/reiniciar sessão é operação lenta do
  // WAHA, mas não pode pendurar o painel para sempre.
  async function controlarSessao(acao) {
    const rota = ROTAS_SESSAO[acao];
    if (!rota) {
      throw new ErroAplicacao(`Ação de sessão desconhecida: ${acao}.`, 400);
    }
    let r;
    try {
      r = await buscarJSON(
        `${config.wahaUrl}/api/sessions/${encodeURIComponent(config.wahaSessao)}/${rota}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json',
          ...cabecalhos }, body: '{}' }, 30000, 'o WAHA');
    } catch (e) {
      throw new ErroAplicacao(
        `WAHA fora do ar: não consegui ${acao} a sessão ` +
        `"${config.wahaSessao}" (${e.message}) Confira se o container ` +
        'do WAHA está rodando na VPS.', 502, 'WAHA_INDISPONIVEL');
    }
    if (r.status < 200 || r.status >= 300) {
      const detalhe = resumirErroExterno(r.corpo, segredos);
      logErro('waha', `sessão: ${acao} recusado (HTTP ${r.status})` +
        `${detalhe ? `: ${detalhe}` : ''}`);
      throw new ErroAplicacao(
        `WAHA recusou ${acao} a sessão "${config.wahaSessao}" ` +
        `(HTTP ${r.status})${detalhe ? `: ${detalhe}` : ''}.`,
        502, 'WAHA_RECUSOU');
    }
    return { ok: true, acao };
  }

  // QR Code da sessão aguardando leitura (SCAN_QR_CODE): busca a
  // imagem no WAHA com a chave no cabeçalho e devolve os bytes para a
  // rota logada repassar. O QR nunca é logado nem gravado: ele é
  // credencial de pareamento. Rota nova do WAHA primeiro
  // (/api/sessions/{s}/auth/qr), antiga como reserva
  // (/api/{s}/auth/qr), conforme a versão instalada.
  // obterQrCode()
  // Recebe: nada. Devolve: { tipoMime, dados } com os bytes da
  // imagem do QR, para a rota logada repassar à tela. Exemplo:
  // sessão em SCAN_QR_CODE, a Suelen abre o cartão e lê o QR com o
  // celular. Porquê fetch direto (sem buscarJSON): a resposta é
  // imagem binária, não JSON — por isso o AbortController manual
  // faz o papel do timeout (15s) e o finally sempre limpa o timer.
  // 404 numa rota não é erro final: tenta a rota da outra versão do
  // WAHA; só desiste nomeando os dois caminhos tentados. O conteúdo
  // do QR nunca é logado nem gravado: quem tem o QR pareia um
  // aparelho na conta, é credencial.
  async function obterQrCode() {
    const sessao = encodeURIComponent(config.wahaSessao);
    const caminhos = [
      `/api/sessions/${sessao}/auth/qr?format=image`,
      `/api/${sessao}/auth/qr?format=image`,
    ];
    let ultimoStatus = null;
    for (const caminho of caminhos) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      try {
        const r = await fetch(`${config.wahaUrl}${caminho}`, {
          headers: { ...cabecalhos, Accept: 'image/png' },
          signal: ctrl.signal,
        });
        ultimoStatus = r.status;
        if (r.status === 404) continue; // versão antiga: tenta a outra rota
        const tipo = String(r.headers.get('content-type') || '');
        if (r.status >= 200 && r.status < 300 && tipo.startsWith('image/')) {
          return { tipoMime: tipo.split(';')[0],
            dados: Buffer.from(await r.arrayBuffer()) };
        }
        // Algumas versões devolvem JSON { mimetype, data } mesmo com
        // format=image: converte sem registrar o conteúdo.
        const texto = await r.text();
        let corpo = null;
        try { corpo = JSON.parse(texto); } catch { /* não é JSON */ }
        if (r.status >= 200 && r.status < 300 && corpo?.data) {
          return { tipoMime: corpo.mimetype || 'image/png',
            dados: Buffer.from(String(corpo.data), 'base64') };
        }
        const detalhe = resumirErroExterno(corpo || { bruto: texto }, segredos);
        throw new ErroAplicacao(
          `WAHA não devolveu o QR Code da sessão "${config.wahaSessao}" ` +
          `(HTTP ${r.status})${detalhe ? `: ${detalhe}` : ''}. ` +
          'Confira se a sessão está aguardando leitura (SCAN_QR_CODE).',
          502, 'WAHA_QR_INDISPONIVEL');
      } catch (e) {
        if (e instanceof ErroAplicacao) throw e;
        throw new ErroAplicacao(
          `WAHA fora do ar: não consegui buscar o QR Code da sessão ` +
          `"${config.wahaSessao}" (${e.name === 'AbortError'
            ? 'tempo esgotado' : (e.cause?.code || e.message)}). ` +
          'Confira se o container do WAHA está rodando na VPS.',
          502, 'WAHA_INDISPONIVEL');
      } finally { clearTimeout(timer); }
    }
    throw new ErroAplicacao(
      `WAHA não tem rota de QR Code para a sessão "${config.wahaSessao}" ` +
      `(HTTP ${ultimoStatus || '?'} nas duas rotas conhecidas). ` +
      'Confira a versão do WAHA instalada.',
      502, 'WAHA_QR_INDISPONIVEL');
  }

  return { status, conferirWhatsApp, enviarTexto, enviarMensagem,
    resolverLidParaTelefone, controlarSessao, obterQrCode };
}

// Exporta só a fábrica: ninguém importa função solta nem enxerga a
// chave guardada no fechamento (closure) do cliente criado.
module.exports = { criarClienteWaha };
