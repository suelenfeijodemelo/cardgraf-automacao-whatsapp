// Controller de mensagem de prospecção e anexo (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
'use strict';

async function tratar(ctx, req, res, url, rota, metodo, ip) {
  const { painel, dto, json, erroJson, lerCorpo, auditar } = ctx;
  if (metodo === 'GET' && rota === '/api/mensagem') {
    return json(res, 200, await painel.dadosMensagem());
  }
  if (metodo === 'POST' && rota === '/api/mensagem') {
    const dadosMensagem = dto.mensagemDTO(await lerCorpo(req));
    const r = painel.salvarMensagem(dadosMensagem);
    await auditar(req, 'mensagem_salvar', 'sucesso',
      dadosMensagem.texto ? 'mensagem padrão salva' : 'mensagem padrão removida');
    return json(res, 200, r);
  }
  // Anexo da mensagem de prospecção (imagem/PDF até 5 MB em base64:
  // corpo maior que o padrão, só nesta rota e na de listas).
  if (metodo === 'POST' && rota === '/api/mensagem/anexo') {
    const dadosAnexo = dto.anexoMensagemDTO(await lerCorpo(req, 9000000));
    const r = painel.salvarAnexoMensagem(dadosAnexo);
    await auditar(req, 'anexo_salvar', 'sucesso',
      `anexo "${dadosAnexo.anexo.nome}" na mensagem`);
    return json(res, 200, r);
  }
  if (metodo === 'POST' && rota === '/api/mensagem/anexo/remover') {
    const r = painel.removerAnexoMensagem();
    await auditar(req, 'anexo_remover', 'sucesso');
    return json(res, 200, r);
  }
  if (metodo === 'GET' && rota === '/api/mensagem/anexo/conteudo') {
    const anexo = painel.anexoMensagemAtual();
    if (!anexo) {
      return erroJson(res, 404, 'Nenhum anexo salvo na mensagem.', 'ANEXO_NAO_ENCONTRADO');
    }
    res.writeHead(200, { 'Content-Type': anexo.tipoMime,
      'Content-Disposition': `inline; filename="${anexo.nome}"`,
      'Cache-Control': 'no-store' });
    return res.end(Buffer.from(anexo.base64, 'base64'));
  }
  if (metodo === 'POST' && rota === '/api/mensagem/aplicar-todas') {
    dto.aplicarTodasDTO(await lerCorpo(req));
    const r = await painel.aplicarMensagemTodas();
    await auditar(req, 'mensagem_aplicar_todas',
      r.ok ? 'sucesso' : 'parcial',
      `${r.atualizadas} de ${r.total} loja(s) atualizadas`);
    return json(res, 200, r);
  }
}

module.exports = { tratar };
