// Controller de webhook do WAHA (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
// Para que serve: receber do WAHA o aviso de mensagem que chegou
// no WhatsApp da CardGraf e entregar para a resposta automática
// (protocolo, resposta e encaminhamento moram no serviço). Quem
// chama: o server.js, ANTES do portão de login (o WAHA é
// máquina, não tem sessão de pessoa), só para POST
// /api/waha/webhook; quem pede é o WAHA na rede interna, com o
// token do webhook no cabeçalho. O que ele chama: o DTO do
// evento, o serviço de resposta automática e os logs, vindos
// prontos no ctx.
'use strict';

// tratar(ctx, req, res, url, rota, metodo, ip)
// Recebe: o ctx (serviços e ajudantes do server.js), o pedido e a
// resposta HTTP, a URL já lida, a rota, o método e o IP.
// Devolve: a resposta quando é POST /api/waha/webhook (401 sem
// token, 200 processado/ignorado, erro do serviço); undefined
// para qualquer outra rota, para o despacho seguir.
// Exemplo: loja responde no WhatsApp, o WAHA chama esta rota e
// a resposta 200 confirma o recebimento para ele não reenviar.
async function tratar(ctx, req, res, url, rota, metodo, ip) {
  const { config, resposta, dto, json, erroJson, lerCorpo, comparacaoSegura, logInfo, logErro } = ctx;
  // --- webhook do WAHA (mensagem recebida; rede interna, com token) ---
  if (metodo === 'POST' && rota === '/api/waha/webhook') {
    // Token conferido antes de ler o corpo, com comparação
    // segura (sem vazar pelo tempo de resposta). Sem token
    // configurado, tudo é recusado: webhook aberto deixaria
    // qualquer um fingir mensagem recebida e disparar a
    // resposta automática/encaminhamento.
    if (!config.wahaWebhookToken ||
        !comparacaoSegura(req.headers['x-webhook-token'], config.wahaWebhookToken)) {
      return erroJson(res, 401, 'Token do webhook inválido.', 'TOKEN_INVALIDO');
    }
    const evento = dto.webhookWahaDTO(await lerCorpo(req));
    // O WAHA avisa vários tipos de evento (status, presença...);
    // só mensagem interessa aqui. Os outros são ignorados com
    // 200 e registro no log — responder erro faria o WAHA
    // tentar de novo um evento que nunca vamos processar.
    if (evento.evento !== 'message') {
      logInfo('resposta-automatica', `evento ignorado: ${evento.evento}`);
      return json(res, 200, { ok: true, ignorado: `evento ${evento.evento}` });
    }
    try {
      // O resultado do serviço volta no corpo (protocolo, se
      // respondeu, se encaminhou) para o log do WAHA e para
      // diagnóstico; erro do serviço vira resposta de erro com
      // o status/código dele, sem derrubar a API.
      const resultado = await resposta.processarMensagemRecebida(evento.mensagem);
      return json(res, 200, { ok: true, ...resultado });
    } catch (e) {
      logErro('resposta-automatica', `erro ao processar mensagem: ${e.message}`);
      return erroJson(res, e.status || 502, e.message,
        e.codigo || 'SERVICO_EXTERNO_INDISPONIVEL', e.campo || null);
    }
  }
}

module.exports = { tratar };
