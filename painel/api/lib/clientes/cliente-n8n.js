// CardGraf SG — cliente do n8n: só o "executar agora" do painel, que
// chama o webhook interno do workflow com o token (rede do Docker).
// --- Guia de estudo (Lote 3, clientes) ---
// Para que serve: é a única peça do painel que fala com o n8n (o
// workflow de prospecção): dispara o 'executar agora' e confere se
// ele está respondendo. O n8n continua dono do envio em lote e das
// travas dele; aqui só aperta o botão de fora.
// Quem chama: server.js monta uma vez (criarClienteN8n(config)) e
// entrega pronto a servico-painel.js (botão Executar agora) e a
// servico-saude.js (saude). A tela nunca chama o n8n direto: o
// webhook é interno, na rede do Docker, e exige o token do painel.
// O que ele chama: http/http-json.js (buscarJSON, com timeout) e
// http/erros.js (erro nomeado).
// Cuidado central: o token (config.painelToken, do .env) só vai no
// cabeçalho x-painel-token entre containers — nunca para o
// navegador, nunca em log. Sem token certo, o workflow recusa: é
// a trava que impede qualquer um de disparar envio chamando a URL.
'use strict';

const { buscarJSON } = require('../http/http-json');
const { ErroAplicacao } = require('../http/erros');

// criarClienteN8n(config)
// Recebe: config (endereço interno do n8n e token do painel, do
// .env). Devolve: { executarAgora, saude }. Exemplo:
// const n8n = criarClienteN8n(config); depois n8n.executarAgora().
function criarClienteN8n(config) {
  // executarAgora()
  // Recebe: nada. Devolve: o corpo da resposta do webhook.
  // Exemplo: botão Executar agora → servico-painel chama aqui e o
  // workflow roda uma volta na hora, fora do agendamento das 9h.
  // Porquê dois erros diferentes: sem contato (rede/timeout) a
  // mensagem manda conferir se o n8n está rodando; com resposta de
  // recusa (HTTP fora de 2xx) manda conferir o workflow importado
  // e o interruptor Active — e o Path do webhook, que a importação
  // já trocou por UUID uma vez (erro real de 21-22/12/2026: painel
  // chamando o caminho certo recebia 404). Timeout de 20s: o
  // webhook responde ao aceitar a execução, não espera o lote
  // inteiro (a pausa entre lojas é do nó Wait, dentro do n8n).
  // O corpo { origem: 'painel' } identifica quem disparou, para o
  // workflow/auditoria separarem manual de agendado.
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
  // saude() — detalhe no comentário acima da função.
  // Recebe: nada. Devolve: { alcancavel, detalhe }. Exemplo: cartão
  // de Saúde mostra 'n8n respondendo'. Porquê sem token aqui: o
  // /healthz do n8n é público na rede interna e só diz 'estou vivo';
  // saúde é consulta frequente, não pode depender de segredo nem
  // lançar exceção — sem contato vira alcancavel false e o painel
  // relata. Timeout curto (5s) para a tela de saúde não travar.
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

// Exporta só a fábrica: o token fica dentro do fechamento do
// cliente criado, fora do alcance de quem importa.
module.exports = { criarClienteN8n };
