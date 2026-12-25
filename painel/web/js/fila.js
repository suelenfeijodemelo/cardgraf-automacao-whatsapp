// CardGraf SG — aba Fila (painel/web/js/fila.js).
'use strict';

// ------------------------------------------------------------ fila
async function carregarFila() {
  $('#fila-resumo').textContent = 'Carregando…';
  try {
    const r = await api('/api/fila');
    $('#fila-resumo').textContent =
      `${r.totalNaFila} loja(s) na fila. Estas são as próximas ${r.proximas.length}:`;
    $('#fila-lista').innerHTML = r.proximas.map(l =>
      `<li>${escapeHtml(l.nome)}<span class="tel">${escapeHtml(l.telefone)}</span></li>`).join('')
      || '<li>Nenhuma loja aguardando contato.</li>';
    $('#fila-ignoradas').innerHTML = r.ignoradas.length
      ? `<h3>Fora da fila por enquanto</h3><ul class="lista">` + r.ignoradas.map(l =>
          `<li>${escapeHtml(l.nome)}<span class="tel">${escapeHtml(l.motivo)}</span></li>`).join('') + '</ul>'
      : '';
  } catch (e) { $('#fila-resumo').textContent = e.message; }
}
$('#botao-atualizar-fila').onclick = carregarFila;
