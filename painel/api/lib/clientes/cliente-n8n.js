// CardGraf SG — cliente do n8n: só o "executar agora" do painel, que
// chama o webhook interno do workflow com o token (rede do Docker).
'use strict';

const { buscarJSON } = require('../http/http-json');
const { ErroAplicacao } = require('../http/erros');

function criarClienteN8n(config) {
  async function executarAgora() {
    let r;
    try {
      r = await buscarJSON(`${config.n8nUrl}/webhook/cardgraf-executar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json',
          'x-painel-token': config.painelToken },
        body: JSON.stringify({ origem: 'painel' }),
      }, 20000, 'o n8n');
    } catch {
      throw new ErroAplicacao(
        'Não consegui falar com o n8n. Confira se ele está rodando na VPS.', 502);
    }
    if (r.status < 200 || r.status >= 300) {
      throw new ErroAplicacao(`O n8n recusou a execução (HTTP ${r.status}). ` +
        'Confira se o workflow está importado e com o interruptor Active ligado.', 502);
    }
    return r.corpo;
  }
  // Saúde para o painel: o n8n responde /healthz sem autenticação.
  async function saude() {
    try {
      const r = await buscarJSON(`${config.n8nUrl}/healthz`, {}, 5000, 'o n8n');
      return { alcancavel: r.status === 200, detalhe: r.status === 200
        ? 'n8n respondendo' : `n8n respondeu HTTP ${r.status}` };
    } catch {
      return { alcancavel: false, detalhe: 'sem contato com o n8n' };
    }
  }
  return { executarAgora, saude };
}

module.exports = { criarClienteN8n };
