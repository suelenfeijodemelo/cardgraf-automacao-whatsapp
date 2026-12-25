// Controller de promoções (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
'use strict';

async function tratar(ctx, req, res, url, rota, metodo, ip) {
  const { promocoes, dto, json, erroJson, lerCorpo, auditar } = ctx;
  // Listas de promoção (aba Promoções): criar/editar/excluir/executar.
  if (metodo === 'GET' && rota === '/api/promocoes') {
    return json(res, 200, await promocoes.dadosPromocoes());
  }
  if (metodo === 'POST' && rota === '/api/promocoes') {
    const r = promocoes.criarLista(
      dto.listaPromocaoDTO(await lerCorpo(req, 9000000)));
    await auditar(req, 'lista_promocao_criar', 'sucesso',
      `lista "${r.lista.nome}" (${r.lista.totalNumeros} número(s))`);
    return json(res, 201, r);
  }
  const listaMatch = /^\/api\/promocoes\/([a-z0-9-]+)(\/(excluir|executar))?$/
    .exec(rota);
  if (metodo === 'POST' && listaMatch) {
    const [, id, , acaoLista] = listaMatch;
    if (acaoLista === 'excluir') {
      const r = promocoes.excluirLista(id);
      await auditar(req, 'lista_promocao_excluir', 'sucesso', r.aviso);
      return json(res, 200, r);
    }
    if (acaoLista === 'executar') {
      try {
        const r = await promocoes.executarLista(id);
        await auditar(req, 'promocao_enviar', 'sucesso', r.aviso);
        return json(res, 200, r);
      } catch (e) {
        await auditar(req, 'promocao_enviar', 'falha', e.message);
        throw e;
      }
    }
    const r = promocoes.editarLista(id,
      dto.listaPromocaoDTO(await lerCorpo(req, 9000000)));
    await auditar(req, 'lista_promocao_editar', 'sucesso',
      `lista "${r.lista.nome}"`);
    return json(res, 200, r);
  }
}

module.exports = { tratar };
