// Controller de sessão do WhatsApp (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
// Para que serve: a sessão do WhatsApp no WAHA pela tela — ver o
// status, pegar o QR Code de pareamento e comandar a sessão
// (iniciar, parar, reiniciar, reconectar). Quem chama: o
// server.js, só depois do portão de sessão do painel; a tela é
// quem pede cada rota. O que ele chama: o serviço de sessão do
// WhatsApp (que fala com o WAHA sem expor a chave dele), o DTO
// da ação e auditar, vindos prontos no ctx. Não confundir: a
// sessão daqui é a do WhatsApp; a sessão de login do painel é
// do server.js/autenticacao.js.
'use strict';

// tratar(ctx, req, res, url, rota, metodo, ip)
// Recebe: o ctx (serviços e ajudantes do server.js), o pedido e a
// resposta HTTP, a URL já lida, a rota, o método e o IP.
// Devolve: true quando respondeu alguma rota daqui (JSON, ou os
// bytes da imagem do QR); undefined quando a rota é de outro
// controller logado, para o próximo tentar.
// Exemplo: GET /api/sessao-whatsapp responde o status para a
// tela mostrar se está conectado e com qual número.
async function tratar(ctx, req, res, url, rota, metodo, ip) {
  const { config, sessaoWhatsapp, dto, json, erroJson, lerCorpo, auditar } = ctx;
  // Sessão do WhatsApp (WAHA): status, controle e QR Code. Tudo atrás
  // do login; POST exige o cabeçalho do painel (CSRF) como as demais
  // rotas, e o QR também — ele é credencial de pareamento, buscado
  // pela tela via fetch (nunca <img> direto, nunca logado/gravado).
  if (metodo === 'GET' && rota === '/api/sessao-whatsapp') {
    return json(res, 200, { sessao: await sessaoWhatsapp.status() });
  }
  // O QR é GET, mas exige o cabeçalho x-painel mesmo assim (o
  // portão do server.js só cobra o cabeçalho em POST): QR é
  // credencial de pareamento, então outro site aberto no
  // navegador não pode buscá-lo, e a resposta vai com no-store
  // para nenhuma cópia ficar guardada.
  if (metodo === 'GET' && rota === '/api/sessao-whatsapp/qr') {
    if (req.headers['x-painel'] !== '1') {
      return erroJson(res, 403, 'Requisição sem o cabeçalho do painel.', 'SEM_PERMISSAO');
    }
    const qr = await sessaoWhatsapp.qrCode();
    res.writeHead(200, { 'Content-Type': qr.tipoMime,
      'Cache-Control': 'no-store' });
    return res.end(qr.dados);
  }
  // A ação vem no fim da URL e o DTO só aceita as ações
  // conhecidas; ação inventada devolve null e aqui vira 404,
  // sem chamar o WAHA. Sucesso e falha são auditados com a
  // ação efetiva que o serviço executou, e o erro é relançado
  // para o envelope { erro, codigo } do server.js.
  const sessaoMatch = /^\/api\/sessao-whatsapp\/([a-z]+)$/.exec(rota);
  if (metodo === 'POST' && sessaoMatch) {
    const comando = dto.sessaoWhatsappDTO(sessaoMatch[1]);
    if (!comando) {
      return erroJson(res, 404, 'Ação de sessão não encontrada.', 'ROTA_NAO_ENCONTRADA');
    }
    await lerCorpo(req); // corpo vazio/{}; consome para não travar a conexão
    try {
      const r = await sessaoWhatsapp.controlar(comando.acao);
      await auditar(req, `sessao_whatsapp_${comando.acao}`, 'sucesso',
        `sessão ${config.wahaSessao}: ${r.acaoEfetiva}`);
      return json(res, 200, r);
    } catch (e) {
      await auditar(req, `sessao_whatsapp_${comando.acao}`, 'falha',
        e.message);
      throw e;
    }
  }
}

module.exports = { tratar };
