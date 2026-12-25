// CardGraf SG — serviço de segurança do painel: 2FA TOTP opcional.
//
// Regras (fase 1, 21/12/2026):
// - Opcional de verdade: sem ativar, o login continua só usuário+senha.
// - Ativar/desativar só logada, confirmando a senha atual; ativar
//   ainda exige o primeiro código do aplicativo (prova que o segredo
//   foi guardado certo antes de valer no login — ninguém se tranca fora).
// - Segredo TOTP e hashes dos códigos de recuperação moram na
//   configuração do banco (chave seguranca2fa); nunca vão para a tela
//   depois da ativação, nunca para log/auditoria.
// - Código de recuperação é de uso único: usar remove o hash.
'use strict';

const { ErroAplicacao } = require('../http/erros');
const { conferirSenha } = require('../seguranca/senha');
const { agoraISO } = require('../domain/datas');
const totp = require('../seguranca/totp');

function criarServicoSeguranca({ config, repositorio }) {
  const cfg = () => repositorio.estado.config;
  const dados = () => cfg().seguranca2fa || null;

  function ativo() {
    const d = dados();
    return !!(d && d.ativo && d.segredo);
  }

  // O que a tela pode ver: nunca o segredo nem os hashes.
  function estado() {
    const d = dados();
    return {
      doisFatoresAtivo: ativo(),
      ativadoEm: ativo() ? (d.ativadoEm || null) : null,
      codigosRecuperacaoRestantes: ativo()
        ? (d.codigosRecuperacaoHashes || []).length : 0,
      ativacaoPendente: !!(d && d.segredoPendente),
    };
  }

  function conferirSenhaAtual(senha) {
    if (!config.painelSenhaHash || !conferirSenha(senha, config.painelSenhaHash)) {
      throw new ErroAplicacao('Senha atual incorreta. Nada foi alterado.',
        401, 'SENHA_INCORRETA', 'senha');
    }
  }

  // Passo 1 da ativação: gera segredo pendente e devolve para ela
  // cadastrar no aplicativo autenticador. Ainda NÃO vale no login.
  function iniciarAtivacao(senha) {
    conferirSenhaAtual(senha);
    if (ativo()) {
      throw new ErroAplicacao('O 2FA já está ativado. Para trocar de ' +
        'aplicativo, desative e ative de novo.', 409, '2FA_JA_ATIVO');
    }
    const segredo = totp.gerarSegredoTotp();
    cfg().seguranca2fa = {
      ...(dados() || {}), ativo: false, segredo: null,
      segredoPendente: segredo, pendenteEm: agoraISO(),
      codigosRecuperacaoHashes: [],
    };
    repositorio.salvar();
    return {
      segredo,
      uri: totp.uriOtpauth(segredo, config.painelUsuario),
      aviso: 'Cadastre este segredo no aplicativo autenticador e ' +
        'confirme com o código de 6 dígitos. O 2FA só passa a valer ' +
        'no login depois da confirmação.',
    };
  }

  // Passo 2: senha + primeiro código conferem -> ativa e devolve os
  // códigos de recuperação (mostrados uma única vez).
  function confirmarAtivacao(senha, codigo) {
    conferirSenhaAtual(senha);
    const d = dados();
    if (!d || !d.segredoPendente) {
      throw new ErroAplicacao('Nenhuma ativação de 2FA em andamento. ' +
        'Comece a ativação de novo.', 409, '2FA_SEM_PENDENCIA');
    }
    if (!totp.verificarTotp(d.segredoPendente, codigo)) {
      throw new ErroAplicacao('Código do aplicativo não confere. ' +
        'Confira o relógio do celular e digite o código atual.',
        401, '2FA_CODIGO_INVALIDO', 'codigo');
    }
    const { codigos, hashes } = totp.gerarCodigosRecuperacao(8);
    cfg().seguranca2fa = {
      ativo: true, segredo: d.segredoPendente, segredoPendente: null,
      pendenteEm: null, ativadoEm: agoraISO(),
      codigosRecuperacaoHashes: hashes,
    };
    repositorio.salvar();
    return {
      ok: true, codigosRecuperacao: codigos,
      aviso: '2FA ativado. Guarde os códigos de recuperação fora do ' +
        'celular: cada um entra uma única vez se você perder o ' +
        'aplicativo. Eles não serão mostrados de novo.',
    };
  }

  // Desativar exige senha + código do aplicativo OU de recuperação.
  function desativar(senha, codigo) {
    conferirSenhaAtual(senha);
    if (!ativo()) {
      throw new ErroAplicacao('O 2FA não está ativado.', 409, '2FA_INATIVO');
    }
    if (!verificarCodigoLogin(codigo).ok) {
      throw new ErroAplicacao('Código não confere. Informe o código ' +
        'do aplicativo ou um código de recuperação.',
        401, '2FA_CODIGO_INVALIDO', 'codigo');
    }
    cfg().seguranca2fa = {
      ativo: false, segredo: null, segredoPendente: null,
      pendenteEm: null, ativadoEm: null, codigosRecuperacaoHashes: [],
    };
    repositorio.salvar();
    return { ok: true, aviso: '2FA desativado. O login volta a pedir ' +
      'só usuário e senha.' };
  }

  // Conferência do login: código TOTP ou de recuperação (uso único,
  // removido na hora). Sem 2FA ativo, sempre ok (não trava ninguém).
  function verificarCodigoLogin(codigo) {
    if (!ativo()) return { ok: true, usouRecuperacao: false };
    const d = dados();
    if (totp.verificarTotp(d.segredo, codigo)) {
      return { ok: true, usouRecuperacao: false };
    }
    const indice = totp.indiceCodigoRecuperacao(
      d.codigosRecuperacaoHashes, codigo);
    if (indice >= 0) {
      d.codigosRecuperacaoHashes.splice(indice, 1);
      repositorio.salvar();
      return { ok: true, usouRecuperacao: true,
        codigosRestantes: d.codigosRecuperacaoHashes.length };
    }
    return { ok: false, usouRecuperacao: false };
  }

  return { ativo, estado, iniciarAtivacao, confirmarAtivacao, desativar,
    verificarCodigoLogin };
}

module.exports = { criarServicoSeguranca };
