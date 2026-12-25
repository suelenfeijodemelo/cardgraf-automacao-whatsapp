// CardGraf SG — navegação e login (painel/web/js/navegacao.js).
// Carrega por último: liga as abas, o formulário de login e faz a
// primeira carga do resumo (que decide login ou app).
'use strict';

// ------------------------------------------------------------ navegação/login
document.querySelectorAll('.abas button').forEach(botao => {
  botao.onclick = () => {
    document.querySelectorAll('.abas button').forEach(b => b.classList.toggle('ativa', b === botao));
    ['inicio', 'fila', 'historico', 'mensagem', 'promocoes'].forEach(nome =>
      $('#aba-' + nome).classList.toggle('oculto', nome !== botao.dataset.aba));
    if (botao.dataset.aba === 'fila') carregarFila();
    if (botao.dataset.aba === 'historico') carregarHistorico();
    if (botao.dataset.aba === 'mensagem') carregarMensagem();
    if (botao.dataset.aba === 'promocoes') carregarPromocoes();
    if (botao.dataset.aba === 'inicio') carregarResumo().catch(() => {});
  };
});
$('#form-login').onsubmit = async (ev) => {
  ev.preventDefault();
  const erro = $('#login-erro');
  erro.classList.add('oculto');
  try {
    await post('/api/login', { usuario: $('#login-usuario').value,
      senha: $('#login-senha').value, codigo: $('#login-codigo').value.trim() });
    $('#login-codigo').value = '';
    mostrarApp();
    await carregarResumo();
  } catch (e) {
    if (e.codigo === '2FA_NECESSARIO' || e.codigo === '2FA_CODIGO_INVALIDO') {
      $('#login-codigo-rotulo').classList.remove('oculto');
      $('#login-codigo').focus();
    }
    erro.textContent = e.message;
    erro.classList.remove('oculto');
  }
};
$('#botao-sair').onclick = async () => {
  await post('/api/logout').catch(() => {});
  mostrarLogin();
};

carregarResumo().then(mostrarApp).catch(mostrarLogin);
setInterval(() => {
  if (!$('#app').classList.contains('oculto') && !$('#aba-inicio').classList.contains('oculto')) {
    carregarResumo().catch(() => {});
  }
}, 30000);
