// Controller de webhook do WAHA (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
'use strict';

async function tratar(ctx, req, res, url, rota, metodo, ip) {
  const { config, resposta, dto, json, erroJson, lerCorpo, comparacaoSegura, logInfo, logErro } = ctx;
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
}

module.exports = { tratar };
