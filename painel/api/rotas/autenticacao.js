// Controller de autenticação e segurança (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
// Para que serve: a porta de entrada de pessoa do painel — login
// (com 2FA opcional), logout e a aba Segurança (ativar, confirmar
// e desativar o 2FA). Quem chama: o server.js, no despacho —
// tratarPublico só para POST /api/login, antes do portão de sessão
// (é a única rota pública de pessoa); tratarLogado só depois do
// portão de sessão + cabeçalho x-painel (trava CSRF). O que ele
// chama: os DTOs (validam o corpo), o serviço de segurança (2FA),
// as conferências de senha, criarSessao e auditar, todos vindos
// prontos no ctx que o server.js monta. Senha e código nunca são
// gravados nem auditados aqui: só o resultado (sucesso/falha).
'use strict';

// tratarPublico(ctx, req, res, url, rota, metodo, ip)
// Recebe: o ctx (serviços e ajudantes do server.js), o pedido e a
// resposta HTTP, a URL já lida, a rota, o método e o IP de quem
// chamou (o IP alimenta a trava de tentativas de login).
// Devolve: true quando respondeu o login (o json/erroJson devolve
// esse true, sinal de "rota tratada"); undefined se a rota não é
// POST /api/login, para o server.js seguir o despacho.
// Exemplo: POST /api/login com usuário e senha certos responde
// 200 { ok: true, usuario } e o cookie de sessão vai no cabeçalho.
async function tratarPublico(ctx, req, res, url, rota, metodo, ip) {
  const { config, repositorio, seguranca, dto, json, erroJson, lerCorpo, auditar, criarSessao, tokenDaRequisicao, loginBloqueado, registrarFalhaLogin, tentativas, comparacaoSegura, conferirSenha, hashToken } = ctx;
  // --- login ---
  if (metodo === 'POST' && rota === '/api/login') {
    // Sem hash de senha configurado não há como conferir ninguém:
    // 503 (serviço não pronto) em vez de recusar como senha errada,
    // para a tela mostrar que falta rodar o instalador, não culpar
    // quem digitou.
    if (!config.painelSenhaHash) {
      return erroJson(res, 503, 'Painel sem senha configurada. Rode o instalador da VPS para definir a senha do painel.', 'PAINEL_SEM_SENHA');
    }
    // A trava de tentativas vem ANTES de conferir a senha: IP
    // bloqueado nem gasta conferência, e a resposta não entrega se
    // a senha digitada estava certa ou errada.
    if (loginBloqueado(ip)) {
      return erroJson(res, 429, 'Muitas tentativas. Espere 15 minutos e tente de novo.', 'MUITAS_TENTATIVAS');
    }
    const credenciais = dto.loginDTO(await lerCorpo(req));
    // Usuário e senha são conferidos os dois, sempre, e o erro é
    // genérico ("usuário ou senha"): assim a resposta não revela
    // qual dos dois errou para quem está tentando adivinhar.
    // comparacaoSegura/conferirSenha comparam sem vazar pelo tempo
    // de resposta e a senha só existe como hash (scrypt).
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
    // Deu certo: limpa o contador de falhas deste IP (senão um
    // erro antigo bloquearia o próximo login legítimo) e cria a
    // sessão — o cookie HttpOnly é montado pelo server.js.
    tentativas.delete(ip);
    criarSessao(res);
    await auditar(req, 'login', 'sucesso',
      conferencia2fa.usouRecuperacao
        ? `entrou com código de recuperação (${conferencia2fa.codigosRestantes} restante(s))`
        : (seguranca.ativo() ? 'entrou com senha e 2FA' : 'entrou com senha'));
    return json(res, 200, { ok: true, usuario: config.painelUsuario });
  }
}

// tratarLogado(ctx, req, res, url, rota, metodo, ip)
// Recebe: os mesmos parâmetros de tratarPublico, mas só é chamado
// com sessão válida e, em POST, com o cabeçalho x-painel.
// Devolve: true quando tratou logout/segurança/2FA; undefined
// quando a rota é de outro controller (painel, mensagem etc.).
// Exemplo: GET /api/seguranca responde o estado do 2FA para a
// aba Segurança montar a tela, sem segredo nem hash na saída.
async function tratarLogado(ctx, req, res, url, rota, metodo, ip) {
  const { config, repositorio, seguranca, dto, json, erroJson, lerCorpo, auditar, criarSessao, tokenDaRequisicao, loginBloqueado, registrarFalhaLogin, tentativas, comparacaoSegura, conferirSenha, hashToken } = ctx;
  // Logout apaga a sessão NO SERVIDOR (pelo hash do token, nunca
  // pelo token cru gravado) e manda o navegador descartar o
  // cookie (Max-Age=0): só apagar o cookie deixaria o token
  // válido para quem tivesse copiado ele.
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
  // A ação do 2FA vem no fim da URL (iniciar/confirmar/desativar)
  // e o serviço exige a senha de novo em cada uma: sessão aberta
  // sozinha não ativa nem desativa o segundo fator. Ação
  // desconhecida cai no 404 abaixo, sem chamar o serviço.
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
      // Falha também é auditada (quem tentou mexer no 2FA e não
      // conseguiu) e o erro é relançado: quem transforma em
      // resposta no envelope { erro, codigo } é o server.js.
      await auditar(req, `2fa_${acao2fa}`, 'falha', e.message);
      throw e;
    }
    return erroJson(res, 404, 'Rota não encontrada.', 'ROTA_NAO_ENCONTRADA');
  }
}

module.exports = { tratarPublico, tratarLogado };
