// Controller de rotas internas do workflow (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
// Para que serve: as rotas de máquina para máquina da automação
// — o workflow do n8n lê a configuração, registra execução,
// reserva/transiciona itens da fila de envios e consulta
// opt-out; o backup.sh avisa sucesso/falha. Quem chama: o
// server.js, ANTES do portão de login (workflow e backup não
// têm sessão de pessoa), só para rotas /api/interno/*; quem
// pede é o n8n/backup na rede interna do Docker, com o token
// interno no cabeçalho. O que ele chama: os serviços painel/
// envios/alertas, o repositório (auditoria do backup) e os
// DTOs, vindos prontos no ctx.
'use strict';

// tratar(ctx, req, res, url, rota, metodo, ip)
// Recebe: o ctx (serviços e ajudantes do server.js), o pedido e a
// resposta HTTP, a URL já lida (a consulta de opt-out lê o
// telefone dela), a rota, o método e o IP.
// Devolve: sempre a resposta quando a rota começa com
// /api/interno/ (inclusive 401 sem token e 404 interna);
// undefined só quando a rota nem é interna.
// Exemplo: GET /api/interno/config devolve ao workflow a janela
// de envio e os interruptores, para ele decidir se pode enviar.
async function tratar(ctx, req, res, url, rota, metodo, ip) {
  const { config, painel, envios, repositorio, alertas, dto, json, erroJson, lerCorpo, comparacaoSegura } = ctx;
  // --- chamadas internas do workflow (rede do Docker, com token) ---
  if (rota.startsWith('/api/interno/')) {
    // Token conferido em TODA rota interna, antes de qualquer
    // serviço, e com comparação segura (sem vazar pelo tempo de
    // resposta). Sem token configurado, tudo é recusado: rota
    // interna aberta seria comando da automação para qualquer um
    // que alcançasse a API.
    if (!config.painelToken ||
        !comparacaoSegura(req.headers['x-painel-token'], config.painelToken)) {
      return erroJson(res, 401, 'Token interno inválido.', 'TOKEN_INVALIDO');
    }
    if (metodo === 'GET' && rota === '/api/interno/config') {
      return json(res, 200, await painel.configInterna());
    }
    // Execução registrada responde 201 (criado) com o id: é o
    // registro que depois aparece no histórico do painel.
    if (metodo === 'POST' && rota === '/api/interno/execucao') {
      const execucao = await painel.registrarExecucao(
        dto.execucaoDTO(await lerCorpo(req)));
      return json(res, 201, { ok: true, id: execucao.id });
    }
    // Fila idempotente/limite global: o workflow reserva ANTES de
    // enviar e transiciona conforme o WAHA/gestão respondem.
    if (metodo === 'POST' && rota === '/api/interno/fila/reservar') {
      // Reserva negada responde 200, não erro: negar por limite,
      // janela ou duplicado é resposta normal do fluxo, e o
      // workflow lê o motivo no corpo para pular a loja sem
      // tratar como falha da automação.
      const reserva = await envios.reservar(
        dto.filaReservaDTO(await lerCorpo(req)));
      return json(res, reserva.permitido ? 201 : 200, reserva);
    }
    // Transição é o workflow contando o desfecho da reserva
    // (aceito, marcado, falhou, incerto...): o id vem na URL, o
    // destino e o motivo no corpo. Quem valida se a transição é
    // permitida é o serviço de envios, não esta rota.
    const filaMatch = /^\/api\/interno\/fila\/([a-z0-9-]+)\/transicao$/
      .exec(rota);
    if (metodo === 'POST' && filaMatch) {
      const dados = dto.filaTransicaoDTO(await lerCorpo(req));
      const item = await envios.transicionar(
        filaMatch[1], dados.para, dados.motivo);
      return json(res, 200, { ok: true, item });
    }
    // Consulta de opt-out é só leitura e devolve sim/não: o
    // workflow pergunta antes de enviar para nunca mandar para
    // quem pediu SAIR, sem receber a lista inteira.
    if (metodo === 'GET' && rota === '/api/interno/optout') {
      const telefone = url.searchParams.get('telefone') || '';
      return json(res, 200, {
        optout: await envios.estaEmOptout(telefone) });
    }
    // backup.sh sinaliza sucesso/falha (além do arquivo de status).
    if (metodo === 'POST' && rota === '/api/interno/backup-status') {
      const status = dto.backupStatusDTO(await lerCorpo(req));
      // Auditoria do backup é best-effort (catch vazio): se o
      // registro falhar, o aviso de falha ainda precisa sair e a
      // resposta ao backup.sh não pode virar erro por isso.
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
