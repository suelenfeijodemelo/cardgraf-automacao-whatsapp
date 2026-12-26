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
// --- Guia de estudo (Lote 2, services) ---
// Para que serve: o segundo fator (2FA) opcional do login do painel —
// código de 6 dígitos do aplicativo autenticador (TOTP) ou código de
// recuperação de uso único, por cima de usuário+senha.
// Quem chama: rotas/autenticacao.js (login confere o código; tela de
// segurança ativa/desativa, sempre logada).
// O que ele chama: seguranca/totp.js (regra pura do código),
// seguranca/senha.js (conferir a senha atual) e o repositório, onde
// segredo e hashes moram na configuração do banco (seguranca2fa).
'use strict';

const { ErroAplicacao } = require('../http/erros');
const { conferirSenha } = require('../seguranca/senha');
const { agoraISO } = require('../domain/datas');
const totp = require('../seguranca/totp');

// criarServicoSeguranca({ config, repositorio })
// Recebe: config (hash da senha e usuário do painel) e repositório
// (onde o estado do 2FA é salvo). Devolve { ativo, estado,
// iniciarAtivacao, confirmarAtivacao, desativar, verificarCodigoLogin }.
// Exemplo: server.js monta uma vez; o login e a tela usam o mesmo.
function criarServicoSeguranca({ config, repositorio }) {
  // cfg()/dados(): atalhos de leitura. São FUNÇÕES (e não variáveis
  // guardadas na subida) porque o estado é relido/trocado pelo
  // repositório; ler na hora garante enxergar o valor atual.
  const cfg = () => repositorio.estado.config;
  const dados = () => cfg().seguranca2fa || null;

  // ativo() — Recebe: nada. Devolve true só se há 2FA ativado E com
  // segredo gravado. Exemplo: login pergunta ativo() para saber se
  // pede o código. Exigir os dois evita travar o login com um estado
  // pela metade (ativado sem segredo não teria como conferir).
  function ativo() {
    const d = dados();
    return !!(d && d.ativo && d.segredo);
  }

  // estado() — Recebe: nada. Devolve só o que a tela pode ver: se
  // está ativo, desde quando, quantos códigos de recuperação restam
  // e se há ativação pendente. Exemplo: cartão Segurança/2FA.
  // Cuidado: segredo e hashes NUNCA saem daqui depois da ativação.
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

  // conferirSenhaAtual(senha) — uso interno. Recebe a senha digitada
  // e lança 401 nomeando o campo se não conferir com o hash da
  // config; se conferir, devolve nada e o fluxo segue. Exemplo:
  // ativar/desativar chamam isto primeiro. Porquê: sessão logada
  // aberta não basta para mexer no 2FA — quem pegou o celular
  // desbloqueado não desliga a trava sem saber a senha.
  function conferirSenhaAtual(senha) {
    if (!config.painelSenhaHash || !conferirSenha(senha, config.painelSenhaHash)) {
      throw new ErroAplicacao('Senha atual incorreta. Nada foi alterado.',
        401, 'SENHA_INCORRETA', 'senha');
    }
  }

  // iniciarAtivacao(senha) — passo 1 de 2.
  // Recebe: a senha atual. Devolve { segredo, uri, aviso } para
  // cadastrar no aplicativo (uri monta o QR otpauth). Exemplo: tela
  // mostra o segredo, ela cadastra e digita o primeiro código.
  // Porquê pendente: o segredo novo ainda NÃO vale no login; se ela
  // fechar a tela no meio, o login continua como estava e ninguém
  // se tranca fora. Já ativo, recusa: trocar de aplicativo é
  // desativar e ativar de novo, sem atalho que pule a prova.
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

  // confirmarAtivacao(senha, codigo) — passo 2 de 2.
  // Recebe: senha atual + primeiro código do aplicativo. Devolve
  // { ok, codigosRecuperacao, aviso } com os 8 códigos mostrados uma
  // única vez. Exemplo: código certo ativa na hora e o próximo login
  // já pede o segundo fator. O código certo prova que o segredo foi
  // guardado certo ANTES de valer. No banco vão só os HASHES dos
  // códigos de recuperação: vazar o banco não entrega código usável.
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

  // desativar(senha, codigo)
  // Recebe: senha atual + código (do aplicativo ou de recuperação).
  // Devolve { ok, aviso } e apaga segredo/hashes. Exemplo: trocou de
  // celular e quer recadastrar. Exigir os dois fatores para desligar
  // é o espelho da ativação: uma trava só não remove a outra.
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

  // verificarCodigoLogin(codigo)
  // Recebe: o código digitado no login (pode vir vazio). Devolve
  // { ok, usouRecuperacao, codigosRestantes? }. Exemplo: login com
  // 2FA ativo confere aqui depois da senha. Sem 2FA ativo devolve
  // ok sempre — opcional de verdade, não trava quem não ativou.
  // Código de recuperação confere pelo hash e é REMOVIDO na hora
  // (uso único de verdade, salvo antes de responder); o do
  // aplicativo não é consumido, ele muda sozinho a cada 30s.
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

// Só a fábrica é exportada; o estado do 2FA mora no banco, não aqui.
module.exports = { criarServicoSeguranca };
