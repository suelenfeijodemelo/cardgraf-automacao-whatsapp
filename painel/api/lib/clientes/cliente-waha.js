// CardGraf SG — cliente do WAHA (WhatsApp). Camada de infraestrutura:
// só fala com a API e converte a resposta pelo DTO; quem decide o que
// fazer com o resultado são os serviços.
'use strict';

const { buscarJSON } = require('../http/http-json');
const { ErroAplicacao, resumirErroExterno } = require('../http/erros');
const { sessaoWahaDTO, conferenciaWhatsAppDTO, lidDTO } = require('../dto/dto');
const { semNono, formatarTelefone, formasComSemNono,
  mascararIdentificador, telefoneDeIdentificador } = require('../domain/telefones');
const { logErro } = require('../http/log');

function criarClienteWaha(config) {
  const cabecalhos = { 'X-Api-Key': config.wahaApiKey };
  const segredos = [config.wahaApiKey, config.painelToken];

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

  async function enviarTexto(telefoneDigitos, texto, chatId) {
    return enviarMensagem(telefoneDigitos, texto, chatId, null);
  }

  // Lids API do WAHA: identidade oculta (@lid) -> telefone real.
  // Erro real de 20/12/2026: ignorar @lid fazia a resposta automática
  // não disparar em silêncio.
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
  const ROTAS_SESSAO = { iniciar: 'start', parar: 'stop',
    reiniciar: 'restart' };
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

module.exports = { criarClienteWaha };
