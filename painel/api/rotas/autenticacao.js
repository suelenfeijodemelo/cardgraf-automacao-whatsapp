// Controller de autenticação e segurança (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
'use strict';

async function tratarPublico(ctx, req, res, url, rota, metodo, ip) {
  const { config, repositorio, seguranca, dto, json, erroJson, lerCorpo, auditar, criarSessao, tokenDaRequisicao, loginBloqueado, registrarFalhaLogin, tentativas, comparacaoSegura, conferirSenha, hashToken } = ctx;
  // --- login ---
  if (metodo === 'POST' && rota === '/api/login') {
    if (!config.painelSenhaHash) {
      return erroJson(res, 503, 'Painel sem senha configurada. Rode o instalador da VPS para definir a senha do painel.', 'PAINEL_SEM_SENHA');
    }
    if (loginBloqueado(ip)) {
      return erroJson(res, 429, 'Muitas tentativas. Espere 15 minutos e tente de novo.', 'MUITAS_TENTATIVAS');
    }
    const credenciais = dto.loginDTO(await lerCorpo(req));
    const usuarioOk = comparacaoSegura(credenciais.usuario, config.painelUsuario);
    const senhaOk = conferirSenha(credenciais.senha, config.painelSenhaHash);
    if (!usuarioOk || !senhaOk) {
      registrarFalhaLogin(ip);
      await auditar(req, 'login', 'falha', 'usuário ou senha incorretos', 'desconhecido');
      return erroJson(res, 401, 'Usuário ou senha incorretos.', 'CREDENCIAIS_INVALIDAS');
    }
    // 2FA opcional: só pede código se estiver ativado. Sem código,
    // a tela mostra o campo e reenvia; isso não conta como falha.
    if (seguranca.ativo() && !credenciais.codigo) {
      return json(res, 401, {
        erro: 'Informe o código do aplicativo autenticador (ou um código de recuperação).',
        codigo: '2FA_NECESSARIO', campo: 'codigo', requer2fa: true,
      });
    }
    const conferencia2fa = seguranca.verificarCodigoLogin(credenciais.codigo);
    if (!conferencia2fa.ok) {
      registrarFalhaLogin(ip);
      await auditar(req, 'login', 'falha', 'código 2FA incorreto', 'desconhecido');
      return json(res, 401, {
        erro: 'Código 2FA incorreto. Confira o aplicativo e tente de novo.',
        codigo: '2FA_CODIGO_INVALIDO', campo: 'codigo', requer2fa: true,
      });
    }
    tentativas.delete(ip);
    criarSessao(res);
    await auditar(req, 'login', 'sucesso',
      conferencia2fa.usouRecuperacao
        ? `entrou com código de recuperação (${conferencia2fa.codigosRestantes} restante(s))`
        : (seguranca.ativo() ? 'entrou com senha e 2FA' : 'entrou com senha'));
    return json(res, 200, { ok: true, usuario: config.painelUsuario });
  }
}

async function tratarLogado(ctx, req, res, url, rota, metodo, ip) {
  const { config, repositorio, seguranca, dto, json, erroJson, lerCorpo, auditar, criarSessao, tokenDaRequisicao, loginBloqueado, registrarFalhaLogin, tentativas, comparacaoSegura, conferirSenha, hashToken } = ctx;
  if (metodo === 'POST' && rota === '/api/logout') {
    const token = tokenDaRequisicao(req);
    if (token) delete repositorio.estado.sessoes[hashToken(token)];
    repositorio.salvar();
    res.setHeader('Set-Cookie',
      'painel_sessao=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    await auditar(req, 'logout', 'sucesso');
    return json(res, 200, { ok: true });
  }
  if (metodo === 'GET' && rota === '/api/seguranca') {
    return json(res, 200, seguranca.estado());
  }
  if (metodo === 'POST' && rota.startsWith('/api/seguranca/2fa/')) {
    const dados2fa = dto.doisFatoresDTO(await lerCorpo(req));
    const acao2fa = rota.slice('/api/seguranca/2fa/'.length);
    try {
      if (acao2fa === 'iniciar') {
        const r = seguranca.iniciarAtivacao(dados2fa.senha);
        await auditar(req, '2fa_iniciar', 'sucesso', 'ativação iniciada');
        return json(res, 200, r);
      }
      if (acao2fa === 'confirmar') {
        const r = seguranca.confirmarAtivacao(dados2fa.senha, dados2fa.codigo);
        await auditar(req, '2fa_ativar', 'sucesso', '2FA ativado');
        return json(res, 200, r);
      }
      if (acao2fa === 'desativar') {
        const r = seguranca.desativar(dados2fa.senha, dados2fa.codigo);
        await auditar(req, '2fa_desativar', 'sucesso', '2FA desativado');
        return json(res, 200, r);
      }
    } catch (e) {
      await auditar(req, `2fa_${acao2fa}`, 'falha', e.message);
      throw e;
    }
    return erroJson(res, 404, 'Rota não encontrada.', 'ROTA_NAO_ENCONTRADA');
  }
}

module.exports = { tratarPublico, tratarLogado };
