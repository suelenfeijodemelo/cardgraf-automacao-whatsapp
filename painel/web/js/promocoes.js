// CardGraf SG — aba Promoções (painel/web/js/promocoes.js).
'use strict';

// ------------------------------------------------------------ promoções
let listasPromocao = [];
const ROTULOS_PROMOCAO = {
  enviado: ['enviada', 'ok'], pulado_sair: ['pediu SAIR', 'pulado'],
  pulado_sem_whatsapp: ['sem WhatsApp', 'pulado'],
  erro_envio: ['erro de envio', 'erro'], limite_diario: ['limite global do dia', 'erro'],
  pulado_duplicado: ['já recebeu hoje', 'pulado'], pulado: ['pulada', 'pulado'],
};
async function carregarPromocoes() {
  try {
    const r = await api('/api/promocoes');
    listasPromocao = r.listas || [];
    if (r.janelaEnvio) {
      janelaAtual = r.janelaEnvio;
      $('#promocoes-janela').textContent = r.janelaEnvio.descricao +
        (r.janelaEnvio.dentroDaJanela ? ' — agora dentro' : ' — agora FORA');
    }
    const lim = r.limite || {};
    $('#promocoes-limite').textContent =
      `${lim.enviadosHoje ?? 0} de ${lim.limite ?? 15} envios hoje (global) · ` +
      `${lim.restantesHoje ?? 15} restante(s) · prospecção ` +
      `${lim.prospeccaoHoje ?? 0} + promoções ${lim.promocoesHoje ?? 0}`;
    $('#promocoes-listas').innerHTML = listasPromocao.length
      ? listasPromocao.map(l =>
          `<div class="cartao"><h3>${escapeHtml(l.nome)}</h3>` +
          `<p class="detalhe">${l.totalNumeros} número(s)` +
          (l.anexo ? ` · anexo: ${escapeHtml(l.anexo.nome)}` : ' · sem anexo') + '</p>' +
          `<p class="detalhe">${escapeHtml(l.mensagem.slice(0, 160))}</p>` +
          '<div class="botoes">' +
          `<button class="botao principal" data-executar-lista="${l.id}">Enviar promoção</button>` +
          `<button class="botao" data-editar-lista="${l.id}">Editar</button>` +
          `<button class="botao perigo" data-excluir-lista="${l.id}">Excluir</button>` +
          '</div></div>').join('')
      : '<p class="detalhe">Nenhuma lista ainda. Crie a primeira abaixo.</p>';
    $('#promocoes-historico').innerHTML = (r.historico || []).length
      ? '<ul class="lista">' + r.historico.map(h => {
          const [rotulo, classe] = ROTULOS_PROMOCAO[h.resultado] || [h.resultado, 'erro'];
          return `<li>${formatarData(h.registradaEm)} · ${escapeHtml(h.listaNome || '')} · ` +
            `${escapeHtml(h.telefone || '')}<span class="etiqueta ${classe}">${rotulo}</span>` +
            (h.motivo ? `<span class="tel">${escapeHtml(h.motivo.slice(0, 160))}</span>` : '') + '</li>';
        }).join('') + '</ul>'
      : '<p class="detalhe">Nenhum envio de promoção registrado ainda.</p>';
    document.querySelectorAll('[data-executar-lista]').forEach(b => {
      b.onclick = () => executarLista(b.dataset.executarLista, b);
    });
    document.querySelectorAll('[data-editar-lista]').forEach(b => {
      b.onclick = () => editarLista(b.dataset.editarLista);
    });
    document.querySelectorAll('[data-excluir-lista]').forEach(b => {
      b.onclick = () => excluirLista(b.dataset.excluirLista);
    });
  } catch (e) { aviso($('#promocoes-aviso'), e.message); }
}
async function executarLista(id, botao) {
  const lista = listasPromocao.find(l => l.id === id);
  const ok = await confirmar({ titulo: 'Enviar esta promoção?',
    texto: `A mensagem "${lista ? lista.nome : ''}" vai para até 15 números hoje ` +
      `(limite global: prospecção + promoções), dentro da janela ${janelaAtual ? janelaAtual.descricao : 'seg–sáb, 8h–18h'}, com pausa de 60–120s ` +
      'entre envios. Só envie para quem autorizou receber promoções: denúncia ' +
      'de spam pode bloquear o número.' });
  if (!ok) return;
  botao.disabled = true;
  aviso($('#promocoes-aviso'),
    'Enviando… com a pausa entre envios, pode levar vários minutos. Não feche esta tela.');
  try {
    const r = await post(`/api/promocoes/${id}/executar`, {});
    aviso($('#promocoes-aviso'), r.aviso);
  } catch (e) { aviso($('#promocoes-aviso'), e.message); }
  botao.disabled = false;
  await carregarPromocoes();
  carregarResumo().catch(() => {});
}
function limparFormularioLista() {
  $('#lista-id').value = '';
  $('#lista-nome').value = '';
  $('#lista-mensagem').value = '';
  $('#lista-numeros').value = '';
  $('#lista-csv').value = '';
  $('#lista-anexo').value = '';
  $('#lista-remover-anexo').checked = false;
  $('#lista-anexo-atual').textContent = '';
  $('#lista-form-titulo').textContent = 'Nova lista de promoção';
}
function editarLista(id) {
  const lista = listasPromocao.find(l => l.id === id);
  if (!lista) return;
  $('#lista-id').value = lista.id;
  $('#lista-nome').value = lista.nome;
  $('#lista-mensagem').value = lista.mensagem;
  $('#lista-numeros').value = lista.numeros.join('\n');
  $('#lista-anexo-atual').textContent = lista.anexo
    ? `Anexo atual da campanha: ${lista.anexo.nome}. Escolha outro arquivo para trocar.`
    : 'Sem anexo nesta campanha.';
  $('#lista-form-titulo').textContent = 'Editar lista de promoção';
  $('#lista-nome').focus();
}
async function excluirLista(id) {
  const lista = listasPromocao.find(l => l.id === id);
  const ok = await confirmar({ titulo: 'Excluir esta lista?',
    texto: `A lista "${lista ? lista.nome : ''}" e os números dela saem do painel. ` +
      'O histórico de envios continua registrado.' });
  if (!ok) return;
  try {
    const r = await post(`/api/promocoes/${id}/excluir`, {});
    aviso($('#promocoes-aviso'), r.aviso);
    limparFormularioLista();
    await carregarPromocoes();
  } catch (e) { aviso($('#promocoes-aviso'), e.message); }
}
$('#lista-csv').onchange = async () => {
  const arquivo = $('#lista-csv').files && $('#lista-csv').files[0];
  if (!arquivo) return;
  const textoCsv = await arquivo.text();
  const atual = $('#lista-numeros').value.trim();
  $('#lista-numeros').value = (atual ? atual + '\n' : '') + textoCsv;
  aviso($('#lista-aviso'),
    'CSV carregado no campo de números. Confira e salve a lista.');
};
$('#botao-salvar-lista').onclick = async () => {
  try {
    const anexo = await lerArquivoBase64($('#lista-anexo'));
    const corpo = {
      nome: $('#lista-nome').value,
      mensagem: $('#lista-mensagem').value,
      numeros: $('#lista-numeros').value,
      anexo, removerAnexo: $('#lista-remover-anexo').checked,
    };
    const id = $('#lista-id').value;
    const r = id ? await post(`/api/promocoes/${id}`, corpo)
      : await post('/api/promocoes', corpo);
    aviso($('#lista-aviso'), r.aviso);
    limparFormularioLista();
    await carregarPromocoes();
  } catch (e) { aviso($('#lista-aviso'), e.message); }
};
$('#botao-cancelar-lista').onclick = limparFormularioLista;
$('#botao-atualizar-promocoes').onclick = carregarPromocoes;
