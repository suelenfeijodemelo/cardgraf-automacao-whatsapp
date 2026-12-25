// CardGraf SG — base comum da tela (painel/web/js/comum.js).
// Estado compartilhado, chamadas à API, login/app, avisos, datas e
// confirmação. Carrega primeiro; os módulos por aba usam daqui.
// Só mostra e pede: quem decide e confere é a API em painel/api/.
'use strict';

const $ = (s) => document.querySelector(s);
let config = null;
let janelaAtual = null; // {diasSemana, horaInicio, horaFim, descricao, dentroDaJanela}
let janelaEditada = false; // não sobrescrever o formulário a cada atualização
let qrObjectUrl = null;

async function api(caminho, opcoes = {}) {
  const r = await fetch(caminho, {
    headers: { 'Content-Type': 'application/json', 'x-painel': '1' },
    ...opcoes,
  });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) {
    const erro = new Error(corpo.erro || `Erro HTTP ${r.status}`);
    erro.codigo = corpo.codigo || null;
    erro.campo = corpo.campo || null;
    // Só sessão expirada volta para o login; outro 401/403 fica na
    // tela com a mensagem.
    if (r.status === 401 && caminho !== '/api/login' &&
        (!corpo.codigo || corpo.codigo === 'NAO_AUTENTICADO')) mostrarLogin();
    throw erro;
  }
  return corpo;
}
const post = (caminho, corpo = {}) => api(caminho, { method: 'POST', body: JSON.stringify(corpo) });

function mostrarLogin() {
  $('#app').classList.add('oculto');
  $('#tela-login').classList.remove('oculto');
}
function mostrarApp() {
  $('#tela-login').classList.add('oculto');
  $('#app').classList.remove('oculto');
}
function aviso(el, texto) {
  el.textContent = texto;
  el.classList.remove('oculto');
}
function formatarData(iso) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Recife', day: '2-digit', month: '2-digit',
    hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso));
}
const NOMES_MODO = { simulacao: 'Simulação', teste1: 'Teste com 1', quinze: 'Liberado (15)' };

// ------------------------------------------------------------ confirmação
function confirmar({ titulo, texto, palavra = null }) {
  return new Promise((resolve) => {
    $('#modal-titulo').textContent = titulo;
    $('#modal-texto').textContent = texto;
    const rotulo = $('#modal-campo-rotulo');
    const campo = $('#modal-campo');
    campo.value = '';
    if (palavra) {
      $('#modal-palavra').textContent = palavra;
      rotulo.classList.remove('oculto');
      setTimeout(() => campo.focus(), 50);
    } else rotulo.classList.add('oculto');
    $('#modal').classList.remove('oculto');
    const fechar = (valor) => {
      $('#modal').classList.add('oculto');
      $('#modal-confirmar').onclick = null;
      $('#modal-cancelar').onclick = null;
      resolve(valor);
    };
    $('#modal-cancelar').onclick = () => fechar(null);
    $('#modal-confirmar').onclick = () => {
      if (palavra && campo.value.trim() !== palavra) {
        campo.focus();
        campo.select();
        return;
      }
      fechar(palavra || true);
    };
  });
}
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
