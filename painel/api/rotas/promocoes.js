// Controller de promoções (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
// Para que serve: as listas de promoção da aba Promoções — ver
// as listas, criar, editar, excluir e executar (enviar) uma
// lista. Quem chama: o server.js, só depois do portão de sessão
// + cabeçalho x-painel nos POST (trava CSRF); a tela é quem pede
// cada rota. O que ele chama: o serviço de promoções (limite do
// dia, janela de envio, opt-out e o envio em si), o DTO da lista
// e auditar, vindos prontos no ctx. Executar aqui só dispara:
// quem decide se pode enviar agora é o serviço.
'use strict';

// tratar(ctx, req, res, url, rota, metodo, ip)
// Recebe: o ctx (serviços e ajudantes do server.js), o pedido e a
// resposta HTTP, a URL já lida, a rota, o método e o IP.
// Devolve: true quando respondeu alguma rota daqui (via
// json/erroJson); undefined quando a rota é de outro controller
// logado, para o próximo tentar. Lista nova responde 201
// (criado); editar/excluir/executar respondem 200.
// Exemplo: POST /api/promocoes/<id>/executar envia a lista e
// devolve o aviso do serviço com quantos saíram.
async function tratar(ctx, req, res, url, rota, metodo, ip) {
  const { promocoes, dto, json, erroJson, lerCorpo, auditar } = ctx;
  // Listas de promoção (aba Promoções): criar/editar/excluir/executar.
  if (metodo === 'GET' && rota === '/api/promocoes') {
    return json(res, 200, await promocoes.dadosPromocoes());
  }
  if (metodo === 'POST' && rota === '/api/promocoes') {
    // Corpo maior que o padrão (9 MB) só aqui e na edição: a
    // lista pode trazer muitos números e anexo em base64, e o
    // limite normal do server.js recusaria lista legítima.
    const r = promocoes.criarLista(
      dto.listaPromocaoDTO(await lerCorpo(req, 9000000)));
    await auditar(req, 'lista_promocao_criar', 'sucesso',
      `lista "${r.lista.nome}" (${r.lista.totalNumeros} número(s))`);
    return json(res, 201, r);
  }
  // Uma rota só para as três ações sobre uma lista: o id e a
  // ação opcional (excluir/executar) vêm na URL; sem ação, o
  // POST é edição. Id fora do formato nem casa aqui e cai no
  // 404 do server.js, sem chamar o serviço.
  const listaMatch = /^\/api\/promocoes\/([a-z0-9-]+)(\/(excluir|executar))?$/
    .exec(rota);
  if (metodo === 'POST' && listaMatch) {
    const [, id, , acaoLista] = listaMatch;
    if (acaoLista === 'excluir') {
      const r = promocoes.excluirLista(id);
      await auditar(req, 'lista_promocao_excluir', 'sucesso', r.aviso);
      return json(res, 200, r);
    }
    // Executar audita sucesso e falha e relança o erro: quem
    // monta a resposta de erro no envelope { erro, codigo } é o
    // server.js. Envio recusado por janela/limite chega como
    // erro nomeando o motivo, nunca como sucesso silencioso.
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
