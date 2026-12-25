// Controller de rotas internas do workflow (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
'use strict';

async function tratar(ctx, req, res, url, rota, metodo, ip) {
  const { config, painel, envios, repositorio, alertas, dto, json, erroJson, lerCorpo, comparacaoSegura } = ctx;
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
}

module.exports = { tratar };
