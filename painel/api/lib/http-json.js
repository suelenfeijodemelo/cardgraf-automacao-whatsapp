// CardGraf SG — chamada HTTP JSON para APIs externas, num lugar só.
//
// Todo cliente externo (WAHA, gestão, n8n) passa por aqui: timeout
// sempre, corpo sempre lido e erro de rede com causa nomeada (qual
// serviço, quanto tempo esperou) em vez de "fetch failed" solto.
'use strict';

const { ErroAplicacao } = require('./erros');

async function buscarJSON(url, opcoes = {}, timeoutMs = 15000, servico = 'serviço externo') {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...opcoes, signal: ctrl.signal });
    const texto = await r.text();
    let corpo = null;
    try { corpo = JSON.parse(texto); } catch { corpo = { bruto: texto.slice(0, 300) }; }
    return { status: r.status, corpo, headers: r.headers };
  } catch (e) {
    if (e.name === 'AbortError') {
      throw new ErroAplicacao(
        `Tempo esgotado falando com ${servico} (${Math.round(timeoutMs / 1000)}s). ` +
        'Confira se o serviço está rodando.', 502);
    }
    throw new ErroAplicacao(
      `Não consegui falar com ${servico}: ${e.cause?.code || e.message}.`, 502);
  } finally { clearTimeout(timer); }
}

module.exports = { buscarJSON };
