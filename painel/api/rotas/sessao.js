// Controller de sessão do WhatsApp (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
'use strict';

async function tratar(ctx, req, res, url, rota, metodo, ip) {
  const { config, sessaoWhatsapp, dto, json, erroJson, lerCorpo, auditar } = ctx;
  // Sessão do WhatsApp (WAHA): status, controle e QR Code. Tudo atrás
  // do login; POST exige o cabeçalho do painel (CSRF) como as demais
  // rotas, e o QR também — ele é credencial de pareamento, buscado
  // pela tela via fetch (nunca <img> direto, nunca logado/gravado).
  if (metodo === 'GET' && rota === '/api/sessao-whatsapp') {
    return json(res, 200, { sessao: await sessaoWhatsapp.status() });
  }
  if (metodo === 'GET' && rota === '/api/sessao-whatsapp/qr') {
    if (req.headers['x-painel'] !== '1') {
      return erroJson(res, 403, 'Requisição sem o cabeçalho do painel.', 'SEM_PERMISSAO');
    }
    const qr = await sessaoWhatsapp.qrCode();
    res.writeHead(200, { 'Content-Type': qr.tipoMime,
      'Cache-Control': 'no-store' });
    return res.end(qr.dados);
  }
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
