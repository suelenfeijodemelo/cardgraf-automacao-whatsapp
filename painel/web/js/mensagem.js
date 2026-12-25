// CardGraf SG — aba Mensagem (painel/web/js/mensagem.js).
// Mensagem padrão, resposta automática e anexo imagem/PDF.
'use strict';

// ------------------------------------------------------------ mensagem
function atualizarPrevia() {
  let texto = $('#mensagem-texto').value.trim().replaceAll('{nome}', 'Loja Exemplo');
  if (!texto) texto = '(sem mensagem padrão — vale a cadastrada por loja)';
  else if (!/responda sair|não quiser receber/i.test(texto)) {
    texto += '\n\nSe não quiser receber mensagens da CardGraf SG, responda SAIR.';
  }
  $('#mensagem-previa').textContent = texto;
}
$('#mensagem-texto').addEventListener('input', atualizarPrevia);

async function carregarMensagem() {
  try {
    const r = await api('/api/mensagem');
    $('#mensagem-texto').value = r.mensagemPadrao || '';
    $('#mensagem-exemplo').textContent = r.exemploCadastrado
      ? `Exemplo hoje no cadastro (${r.exemploCadastrado.nome}): “${r.exemploCadastrado.mensagem.slice(0, 140)}…”`
      : '';
    atualizarPrevia();
    mostrarAnexoAtual(r.anexo);
    const ra = await api('/api/resposta-automatica');
    $('#resposta-texto').value = ra.texto || '';
    $('#resposta-texto').placeholder = ra.textoPadrao;
    $('#resposta-numero').value = ra.numeroEncaminhamento || '';
    $('#resposta-numero-efetivo').textContent = ra.numeroEncaminhamentoEfetivo
      ? `Encaminhando hoje para: ${ra.numeroEncaminhamentoEfetivo}.`
      : 'Sem número de encaminhamento: as respostas ficam só no painel.';
    $('#menu-ativo').checked = !!ra.menuNumeradoAtivo;
    $('#menu-texto').value = ra.menuNumeradoTexto || '';
    $('#pausa-percentual').value = ra.pausaSairPercentual ?? 20;
    $('#pausa-minimo').value = ra.pausaSairMinimoEnvios ?? 10;
  } catch (e) { aviso($('#mensagem-aviso'), e.message); }
}
$('#botao-salvar-mensagem').onclick = async () => {
  try {
    const r = await post('/api/mensagem', { texto: $('#mensagem-texto').value });
    aviso($('#mensagem-aviso'), r.aviso);
  } catch (e) { aviso($('#mensagem-aviso'), e.message); }
};
$('#botao-aplicar-todas').onclick = async () => {
  const palavra = await confirmar({
    titulo: 'Gravar em todas as lojas?',
    texto: 'A mensagem padrão salva substitui a mensagem cadastrada de TODAS as lojas no sistema de gestão. Um backup das antigas fica guardado na VPS.',
    palavra: 'TROCAR',
  });
  if (!palavra) return;
  aviso($('#mensagem-aviso'), 'Trocando… pode levar um minuto.');
  try {
    const r = await post('/api/mensagem/aplicar-todas', { confirmacao: palavra });
    aviso($('#mensagem-aviso'),
      `${r.atualizadas} de ${r.total} loja(s) atualizadas.` +
      (r.falhas.length ? ` Falharam os ids: ${r.falhas.join(', ')}.` : '') + ' ' + r.aviso);
  } catch (e) { aviso($('#mensagem-aviso'), e.message); }
};

$('#botao-salvar-resposta').onclick = async () => {
  try {
    const r = await post('/api/resposta-automatica', {
      texto: $('#resposta-texto').value, numeroEncaminhamento: $('#resposta-numero').value });
    aviso($('#resposta-aviso'), r.aviso);
    carregarMensagem();
  } catch (e) { aviso($('#resposta-aviso'), e.message); }
};
// ------------------------------------------------------------ anexo
// Lê o arquivo escolhido e manda em base64 para a API, que valida por
// conteúdo (imagem JPG/PNG/WebP ou PDF, até 5 MB) antes de guardar.
function lerArquivoBase64(input) {
  const arquivo = input.files && input.files[0];
  if (!arquivo) return Promise.resolve(null);
  if (arquivo.size > 5 * 1024 * 1024) {
    return Promise.reject(new Error(
      `Arquivo grande demais: ${(arquivo.size / 1024 / 1024).toFixed(1)} MB. O limite é 5 MB.`));
  }
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve({
      nome: arquivo.name, tipoMime: arquivo.type,
      base64: String(leitor.result).split(',')[1] || '',
    });
    leitor.onerror = () => reject(new Error('Não consegui ler o arquivo escolhido.'));
    leitor.readAsDataURL(arquivo);
  });
}
function mostrarAnexoAtual(anexo) {
  const caixa = $('#anexo-previa-caixa');
  if (!anexo) {
    $('#anexo-atual').textContent = 'Nenhum anexo salvo.';
    caixa.classList.add('oculto');
    return;
  }
  $('#anexo-atual').textContent =
    `Anexo atual: ${anexo.nome} (${anexo.tipo === 'imagem' ? 'imagem' : 'PDF'}, ` +
    `${Math.max(1, Math.round(anexo.tamanho / 1024))} KB). ` +
    'Ele vai junto da mensagem, com o texto como legenda.';
  if (anexo.tipo === 'imagem') {
    $('#anexo-previa').src = '/api/mensagem/anexo/conteudo?t=' + Date.now();
    caixa.classList.remove('oculto');
  } else caixa.classList.add('oculto');
}
$('#botao-salvar-anexo').onclick = async () => {
  try {
    const anexo = await lerArquivoBase64($('#anexo-arquivo'));
    if (!anexo) { aviso($('#anexo-aviso'), 'Escolha uma imagem ou PDF primeiro.'); return; }
    const r = await post('/api/mensagem/anexo', { anexo });
    aviso($('#anexo-aviso'), r.aviso);
    $('#anexo-arquivo').value = '';
    await carregarMensagem();
  } catch (e) { aviso($('#anexo-aviso'), e.message); }
};
$('#botao-remover-anexo').onclick = async () => {
  const ok = await confirmar({ titulo: 'Remover o anexo?',
    texto: 'A mensagem de prospecção volta a ir só com texto.' });
  if (!ok) return;
  try {
    const r = await post('/api/mensagem/anexo/remover', {});
    aviso($('#anexo-aviso'), r.aviso);
    await carregarMensagem();
  } catch (e) { aviso($('#anexo-aviso'), e.message); }
};
