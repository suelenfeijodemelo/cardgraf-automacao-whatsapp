// Controller de mensagem de prospecção e anexo (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
// Para que serve: a mensagem padrão da prospecção e o anexo dela
// — ver, salvar/remover o texto, subir/remover o anexo, baixar o
// anexo atual para conferir e aplicar a mensagem a todas as
// lojas. Quem chama: o server.js, só depois do portão de sessão
// + cabeçalho x-painel nos POST (trava CSRF); a tela é quem pede
// cada rota. O que ele chama: o serviço do painel (regras da
// mensagem/anexo e a conversa com a gestão ao aplicar em todas),
// os DTOs e auditar, vindos prontos no ctx.
'use strict';

// tratar(ctx, req, res, url, rota, metodo, ip)
// Recebe: o ctx (serviços e ajudantes do server.js), o pedido e a
// resposta HTTP, a URL já lida, a rota, o método e o IP.
// Devolve: true quando respondeu alguma rota daqui (via
// json/erroJson, ou os bytes do anexo); undefined quando a rota
// é de outro controller logado, para o próximo tentar.
// Exemplo: POST /api/mensagem com o texto novo salva a mensagem
// padrão e devolve o aviso do serviço para a tela mostrar.
async function tratar(ctx, req, res, url, rota, metodo, ip) {
  const { painel, dto, json, erroJson, lerCorpo, auditar } = ctx;
  if (metodo === 'GET' && rota === '/api/mensagem') {
    return json(res, 200, await painel.dadosMensagem());
  }
  // Texto vazio não é erro: é o jeito de remover a mensagem
  // padrão. A auditoria diferencia salvou de removeu pelo texto
  // que veio, sem gravar o conteúdo da mensagem no registro.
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
  // Remover o anexo volta a mensagem para só texto; o texto
  // padrão em si não é tocado por esta rota.
  if (metodo === 'POST' && rota === '/api/mensagem/anexo/remover') {
    const r = painel.removerAnexoMensagem();
    await auditar(req, 'anexo_remover', 'sucesso');
    return json(res, 200, r);
  }
  // Esta é a única rota daqui que responde arquivo, não JSON:
  // os bytes saem do base64 guardado, com o tipo do anexo e
  // Cache-Control no-store — anexo trocado não pode ficar preso
  // em cópia velha do navegador. Sem anexo, 404 nomeando o caso.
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
  // Aplicar em todas é a ação em massa: o DTO confere a
  // confirmação digitada antes de o serviço mexer loja a loja,
  // e a auditoria guarda quantas de quantas atualizaram —
  // resultado parcial é registrado como parcial, não sucesso.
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
