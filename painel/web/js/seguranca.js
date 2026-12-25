// CardGraf SG — Segurança/2FA (painel/web/js/seguranca.js).
// Cartão na aba Início; o segredo só aparece na ativação, nunca é
// guardado no navegador.
'use strict';

// ------------------------------------------------------------ segurança/2FA
async function carregarSeguranca() {
  const r = await api('/api/seguranca');
  $('#seguranca-status').textContent = r.doisFatoresAtivo
    ? `2FA ativado · ${r.codigosRecuperacaoRestantes} código(s) de recuperação restante(s)`
    : '2FA desativado (login só com senha)';
  $('#botao-2fa-iniciar').classList.toggle('oculto', r.doisFatoresAtivo);
  $('#botao-2fa-desativar').classList.toggle('oculto', !r.doisFatoresAtivo);
  if (!r.ativacaoPendente) {
    $('#seguranca-pendente').classList.add('oculto');
    $('#botao-2fa-confirmar').classList.add('oculto');
  }
}
function dadosSeguranca() {
  return { senha: $('#seguranca-senha').value,
    codigo: $('#seguranca-codigo').value.trim() };
}
$('#botao-2fa-iniciar').onclick = async () => {
  try {
    const r = await post('/api/seguranca/2fa/iniciar', dadosSeguranca());
    $('#seguranca-segredo').textContent = r.segredo;
    $('#seguranca-uri').textContent = r.uri;
    $('#seguranca-pendente').classList.remove('oculto');
    $('#botao-2fa-confirmar').classList.remove('oculto');
    aviso($('#seguranca-aviso'), r.aviso);
    $('#seguranca-codigo').focus();
  } catch (e) { aviso($('#seguranca-aviso'), e.message); }
};
$('#botao-2fa-confirmar').onclick = async () => {
  try {
    const r = await post('/api/seguranca/2fa/confirmar', dadosSeguranca());
    $('#seguranca-codigos').textContent = (r.codigosRecuperacao || []).join('  ');
    $('#seguranca-recuperacao').classList.remove('oculto');
    $('#seguranca-senha').value = '';
    $('#seguranca-codigo').value = '';
    aviso($('#seguranca-aviso'), r.aviso);
    await carregarSeguranca();
  } catch (e) { aviso($('#seguranca-aviso'), e.message); }
};
$('#botao-2fa-desativar').onclick = async () => {
  const ok = await confirmar({ titulo: 'Desativar o 2FA?',
    texto: 'O login volta a pedir só usuário e senha. Os códigos de recuperação deixam de valer.' });
  if (!ok) return;
  try {
    const r = await post('/api/seguranca/2fa/desativar', dadosSeguranca());
    $('#seguranca-senha').value = '';
    $('#seguranca-codigo').value = '';
    $('#seguranca-recuperacao').classList.add('oculto');
    aviso($('#seguranca-aviso'), r.aviso);
    await carregarSeguranca();
  } catch (e) { aviso($('#seguranca-aviso'), e.message); }
};
