// CardGraf SG — aba Início (painel/web/js/inicio.js).
// Resumo, interruptores, comandos, teste de fluxo, saúde, alertas,
// campanha, janela de envio e sessão do WhatsApp com QR.
'use strict';

// ------------------------------------------------------------ início
async function carregarResumo() {
  const r = await api('/api/resumo');
  config = r.config;
  const wa = r.waha;
  const alerta = $('#alerta');
  const problemas = [];
  if (!wa.alcancavel) problemas.push('Não consegui falar com o WAHA. Confira se ele está rodando na VPS.');
  else if (wa.status !== 'WORKING') problemas.push(`Sessão do WhatsApp não está conectada (status: ${wa.status || '?'}). Nada será enviado até reconectar pelo QR Code.`);
  else if (!wa.numeroEsperadoConfigurado) problemas.push('NUMERO_ESPERADO não configurado: por segurança, nada será enviado.');
  else if (!wa.numeroConfere) problemas.push('O WhatsApp conectado é diferente do número esperado. Nada será enviado.');
  if (r.pendenciaCritica) problemas.push('Há loja com mensagem enviada mas não marcada no sistema. Marque manualmente para não duplicar.');
  if (problemas.length) { alerta.textContent = problemas.join(' '); alerta.classList.remove('oculto'); }
  else alerta.classList.add('oculto');

  $('#wa-status').textContent = !wa.alcancavel ? 'WAHA fora do ar'
    : wa.status === 'WORKING' ? 'Conectado'
    : wa.status === 'SCAN_QR_CODE' ? 'Aguardando leitura do QR Code'
    : (wa.status || 'Sem contato');
  $('#wa-detalhe').textContent = wa.numeroConectado
    ? `Número conectado: ${wa.numeroConectado}` + (wa.numeroConfere ? ' (confere com o esperado)' : ' (NÃO confere com o número esperado)')
    : 'Nenhum número conectado no momento.' +
      (wa.numeroEsperado ? ` Número esperado: ${wa.numeroEsperado}.` : '');
  if (wa.status === 'SCAN_QR_CODE') carregarQrCode().catch(() => {});
  else esconderQrCode();

  janelaAtual = r.janelaEnvio || (config && config.janelaEnvio) || null;
  if (janelaAtual) {
    $('#janela-atual').textContent = janelaAtual.descricao;
    $('#janela-detalhe').textContent = (r.dentroDaJanela
      ? 'Agora está DENTRO da janela: envio real pode sair (com os interruptores ligados).'
      : 'Agora está FORA da janela: envio real bloqueado até o próximo dia/horário da janela.') +
      (r.agendamentoDentroDaJanela === false
        ? ' ⚠️ 9h está fora desta janela: o agendamento das 9h não vai enviar.'
        : '');
    $('#comandos-janela').textContent =
      'Envio real só acontece com o interruptor de envios reais ligado, ' +
      `dentro da janela de envio (${janelaAtual.descricao}, Recife), ` +
      'até o limite do modo, com pausa de 60–120s entre lojas. ' +
      'Simulação nunca envia nem marca.';
    if (!janelaEditada) preencherFormularioJanela(janelaAtual);
  }

  $('#modo-atual').textContent = (config.pausado ? 'Pausado · ' : '') + NOMES_MODO[config.modo];
  $('#modo-detalhe').textContent = config.modo === 'simulacao'
    ? 'Lista a fila, sem enviar nem marcar.'
    : (!config.enviosReaisAtivos
      ? 'Envios reais desligados: roda em simulação, sem enviar nem marcar.'
      : (r.dentroDaJanela ? `Envios reais ligados, dentro da janela (${janelaAtual ? janelaAtual.descricao : 'seg–sáb, 8h–18h'}).`
        : `Envios reais ligados, mas fora da janela (${janelaAtual ? janelaAtual.descricao : 'seg–sáb, 8h–18h'}): bloqueados até o próximo dia/horário da janela.`));
  const interruptor = $('#botao-envios-reais');
  interruptor.setAttribute('aria-checked', config.enviosReaisAtivos ? 'true' : 'false');
  interruptor.setAttribute('aria-label',
    config.enviosReaisAtivos ? 'Desativar envios reais' : 'Ativar envios reais');
  $('#cartao-envios-reais').classList.toggle('ligado', !!config.enviosReaisAtivos);
  $('#envios-reais-atual').textContent = config.enviosReaisAtivos ? 'Ligados' : 'Desligados';
  $('#envios-reais-detalhe').textContent = config.enviosReaisAtivos
    ? `Automático no modo ${NOMES_MODO[config.modo]}: envia às 9h nos dias da janela (agendamento) e no “Executar agora”, sem confirmação digitada.`
    : 'Com o interruptor desligado, tudo roda em simulação: lista a fila, sem enviar nem marcar.';
  const lim = r.limiteGlobal || {};
  $('#enviadas-hoje').textContent =
    `${lim.totalHoje ?? r.enviadasHoje} de ${lim.limite ?? 15}`;
  $('#limite-global-detalhe').textContent =
    `prospecção ${lim.prospeccaoHoje ?? r.enviadasHoje} + promoções ` +
    `${lim.promocoesHoje ?? 0} · ${lim.restantesHoje ?? '—'} restante(s) hoje`;
  const funil = r.funil || {};
  const taxas = funil.taxas || {};
  const pct = (v) => (v === null || v === undefined ? '—' : `${v}%`);
  $('#funil-resumo').textContent =
    `${funil.enviadas ?? 0} enviadas → ${funil.respostas ?? 0} respostas → ` +
    `${funil.protocolos ?? 0} protocolos`;
  $('#funil-detalhe').innerHTML =
    `<p>SAIR: ${funil.sair ?? 0} (${pct(taxas.sairPct)} das enviadas) · ` +
    `resposta ${pct(taxas.respostaPct)} · protocolo ${pct(taxas.protocoloPct)} ` +
    `das respostas</p><p>Orçamentos: ${funil.orcamentos ?? 0} ` +
    `(${pct(taxas.orcamentoPct)} dos protocolos) · Pedidos: ` +
    `${funil.pedidos ?? 0} (${pct(taxas.pedidoPct)} dos orçamentos)</p>`;
  const alertasEmail = r.alertasEmail || {};
  $('#alertas-status').textContent = alertasEmail.configurado
    ? 'Ligados (Brevo)' : 'Não configurados';
  $('#alertas-detalhe').textContent = alertasEmail.detalhe || '';
  $('#cartao-campanha-pausada').classList.toggle(
    'oculto', !config.campanhaPausadaPorSair);
  $('#campanha-pausa-motivo').textContent = config.campanhaPausaMotivo || '';
  $('#agendamento-atual').textContent = config.agendamentoAtivo ? 'Ligado' : 'Desligado';
  $('#agendamento-detalhe').textContent = !config.agendamentoAtivo
    ? 'Ligue para rodar sozinho às 9h, nos dias da janela de envio.'
    : r.agendamentoDentroDaJanela === false
      ? '⚠️ Ligado, mas 9h está fora da janela de envio: não vai enviar. Ajuste a janela para incluir as 9h.'
      : `Às 9h, nos dias da janela (${janelaAtual ? janelaAtual.descricao : 'seg–sáb, 8h–18h'}). Próxima: ${formatarData(r.proximaExecucao)}.`;
  const u = r.ultimaExecucao;
  $('#ultima-execucao').textContent = u ? formatarData(u.registradaEm) : 'Nenhuma ainda';
  $('#ultima-detalhe').textContent = u
    ? `${u.simulacao ? 'Simulação' : 'Envio real'} (${u.origem}): ${u.enviadas} enviada(s), ${u.puladas} pulada(s), ${u.erros} erro(s).` +
      (u.motivo ? ` ${u.motivo}` : '')
    : 'Execute uma simulação para conferir a fila.';

  const ra = r.respostaAutomatica || {};
  const intRa = $('#botao-resposta-automatica');
  intRa.setAttribute('aria-checked', ra.ativa ? 'true' : 'false');
  intRa.setAttribute('aria-label', ra.ativa ? 'Desativar resposta automática' : 'Ativar resposta automática');
  $('#cartao-resposta-automatica').classList.toggle('ligado', !!ra.ativa);
  $('#resposta-automatica-atual').textContent = ra.ativa ? 'Ligada' : 'Desligada';
  $('#resposta-automatica-numeros').textContent =
    `Encaminha para: ${ra.numeroEncaminhamento || 'não configurado (fica só no painel)'} · ` +
    `${ra.aguardandoDetalhes || 0} aguardando detalhes · ${ra.encaminhados || 0} encaminhado(s)` +
    (ra.encaminhamentosPendentes ? ` · ⚠️ ${ra.encaminhamentosPendentes} encaminhamento(s) pendente(s) para reenvio no Histórico.` : '.');
  $('#botao-pausar').textContent = config.pausado ? 'Retomar' : 'Pausar';
  $('#botao-agendamento').textContent = config.agendamentoAtivo ? 'Desligar agendamento' : 'Ligar agendamento';
  document.querySelectorAll('#botoes-modo button').forEach(b =>
    b.classList.toggle('selecionado', b.dataset.modo === config.modo));
  carregarSaude().catch(() => {});
  carregarSeguranca().catch(() => {});
}

async function acao(caminho, corpo, textoSucesso) {
  try {
    const r = await post(caminho, corpo);
    aviso($('#acao-aviso'), textoSucesso || r.aviso || 'Feito.');
    await carregarResumo();
  } catch (e) { aviso($('#acao-aviso'), e.message); }
}

$('#botao-pausar').onclick = async () => {
  if (!config.pausado) {
    const ok = await confirmar({ titulo: 'Pausar a automação?',
      texto: 'Nenhum envio real sai enquanto estiver pausada, nem pelo agendamento. A simulação continua liberada.' });
    if (!ok) return;
    acao('/api/acoes/pausar', {}, 'Automação pausada.');
  } else acao('/api/acoes/retomar', {}, 'Automação retomada no modo ' + NOMES_MODO[config.modo] + '.');
};
$('#botao-agendamento').onclick = async () => {
  if (!config.agendamentoAtivo && config.modo === 'simulacao') {
    const ok = await confirmar({ titulo: 'Ligar o agendamento em simulação?',
      texto: 'Às 9h, nos dias da janela de envio, ela roda em simulação (não envia). Para enviar de verdade, altere o modo depois do ritual de teste.' });
    if (!ok) return;
  }
  acao('/api/acoes/agendamento', { ativo: !config.agendamentoAtivo },
    config.agendamentoAtivo ? 'Agendamento desligado.' : 'Agendamento ligado: às 9h, nos dias da janela de envio.');
};
$('#botao-envios-reais').onclick = async () => {
  if (config.enviosReaisAtivos) {
    acao('/api/acoes/envios-reais', { ativo: false },
      'Envios reais desligados. Tudo volta para simulação.');
    return;
  }
  const ok = await confirmar({ titulo: 'Ativar envios reais?',
    texto: `No modo ${NOMES_MODO[config.modo]}, as execuções passam a enviar de verdade ` +
      `(até ${config.modo === 'teste1' ? 1 : 15} loja(s) por vez, dentro da janela ${janelaAtual ? janelaAtual.descricao : 'seg–sáb, 8h–18h'}), ` +
      'automaticamente, sem confirmação digitada. Você desliga neste mesmo interruptor quando quiser.' +
      (config.modo === 'simulacao' ? ' Atenção: o modo atual é simulação — altere para teste com 1 ou liberar 15 para enviar.' : '') });
  if (ok) acao('/api/acoes/envios-reais', { ativo: true }, 'Envios reais ligados.');
};
$('#botao-resposta-automatica').onclick = async () => {
  const ativa = config.respostaAutomaticaAtiva;
  if (ativa) {
    acao('/api/acoes/resposta-automatica', { ativo: false }, 'Resposta automática desligada.');
    return;
  }
  const ok = await confirmar({ titulo: 'Ativar a resposta automática?',
    texto: 'Quem responder à prospecção recebe na hora o pedido de detalhes ' +
      '(pedido, de onde é e se já tem a arte pronta) e a resposta é encaminhada ' +
      'com protocolo para o número da CardGraf. Você desliga neste mesmo interruptor.' });
  if (ok) acao('/api/acoes/resposta-automatica', { ativo: true }, 'Resposta automática ligada.');
};
$('#botao-executar').onclick = async () => {
  if (config.modo === 'simulacao' || !config.enviosReaisAtivos) {
    acao('/api/acoes/executar', {});
    return;
  }
  const ok = await confirmar({ titulo: 'Executar envio real agora?',
    texto: `Modo ${NOMES_MODO[config.modo]}: envia para até ${config.modo === 'teste1' ? 1 : 15} loja(s) da fila, respeitando a janela de envio.` });
  if (ok) acao('/api/acoes/executar', {});
};
function formatarNumeroDigitado(bruto) {
  let d = String(bruto || '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  if (d.length === 13) return `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12) return `(${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  return bruto;
}
$('#botao-testar-fluxo').onclick = async () => {
  const numero = $('#teste-numero').value.trim();
  if (!numero) { aviso($('#teste-aviso'), 'Informe o número do celular de teste (DDD + número).'); return; }
  const ok = await confirmar({ titulo: 'Enviar teste para este número?',
    texto: `🧪 TESTE: a mensagem de prospecção vai para ${formatarNumeroDigitado(numero)}. ` +
      'Responda dessa conversa para ver o "aguarde um momento" com as 3 perguntas; ' +
      'ao mandar os detalhes, o encaminhamento com protocolo vai para o número da CardGraf. ' +
      'Não conta no limite de 15 nem marca loja nenhuma.' });
  if (!ok) return;
  try {
    const r = await post('/api/acoes/testar-fluxo', { telefone: numero });
    aviso($('#teste-aviso'), r.aviso);
  } catch (e) { aviso($('#teste-aviso'), e.message); }
};
document.querySelectorAll('#botoes-modo button').forEach(botao => {
  botao.onclick = async () => {
    const modo = botao.dataset.modo;
    if (modo === config.modo) return;
    if (modo === 'simulacao') {
      acao('/api/acoes/modo', { modo }, 'Modo simulação: nada será enviado.');
      return;
    }
    const ok = await confirmar({
      titulo: modo === 'teste1' ? 'Ligar teste com 1 envio real?' : 'Liberar até 15 envios reais?',
      texto: (modo === 'teste1'
        ? 'Com os envios reais ligados, a próxima execução envia de verdade para 1 loja da fila e marca no sistema.'
        : 'Com os envios reais ligados, as execuções enviam de verdade para até 15 lojas por vez, automaticamente. Só libere depois do teste com 1 dar certo.') +
        (config.enviosReaisAtivos ? '' : ' Os envios reais estão desligados: por enquanto roda em simulação.'),
    });
    if (ok) acao('/api/acoes/modo', { modo }, 'Modo ' + NOMES_MODO[modo] + ' ligado.');
  };
});
// ------------------------------------------------------------ saúde
let ultimaSaudeEm = 0;
async function carregarSaude(forcar = false) {
  if (!forcar && Date.now() - ultimaSaudeEm < 60000) return;
  ultimaSaudeEm = Date.now();
  const r = await api('/api/saude');
  const nomes = { banco: 'Banco', waha: 'WAHA/WhatsApp', n8n: 'n8n', gestao: 'Gestão', backup: 'Backup', alertasEmail: 'Alertas por e-mail' };
  $('#saude-resumo').textContent = r.ok
    ? 'Tudo respondendo' : '⚠️ Atenção: há problema crítico';
  $('#saude-detalhe').innerHTML =
    Object.entries(r.servicos).map(([chave, servico]) => {
      if (!servico) return '';
      const icone = chave === 'backup'
        ? (servico.resultado === 'sucesso' ? '✅' : servico.resultado === 'falha' ? '❌' : servico.resultado === 'sucesso_com_aviso' ? '⚠️' : 'ℹ️')
        : chave === 'alertasEmail'
          ? (servico.configurado ? '✅' : 'ℹ️')
          : (servico.alcancavel ? '✅' : '❌');
      return `<p>${icone} ${nomes[chave] || chave}: ` +
        `${escapeHtml(servico.detalhe || '')}</p>`;
    }).join('') +
    (r.alertas || []).map(a =>
      `<p class="alerta">${a.nivel === 'critico' ? '🚨' : '⚠️'} ${escapeHtml(a.mensagem)}</p>`).join('');
}
$('#botao-saude').onclick = () => carregarSaude(true).catch(e =>
  aviso($('#saude-detalhe'), e.message));
// ------------------------------------------------- fases 1/2/3 (tela)
$('#botao-testar-alerta').onclick = async () => {
  try {
    const r = await post('/api/alertas/testar', {});
    aviso($('#alertas-aviso'), r.aviso || 'Alerta de teste enviado.');
  } catch (e) { aviso($('#alertas-aviso'), e.message); }
};
$('#botao-retomar-campanha').onclick = async () => {
  const ok = await confirmar({ titulo: 'Retomar a campanha?',
    texto: 'A pausa automática por SAIR será desligada e os envios voltam a poder sair (respeitando limite global, horário e interruptores).' });
  if (!ok) return;
  try {
    const r = await post('/api/campanha/retomar', {});
    aviso($('#campanha-aviso'), r.aviso);
    await carregarResumo();
  } catch (e) { aviso($('#campanha-aviso'), e.message); }
};
$('#botao-salvar-campanha').onclick = async () => {
  try {
    const r = await post('/api/configuracao-campanha', {
      menuAtivo: $('#menu-ativo').checked,
      menuTexto: $('#menu-texto').value,
      pausaPercentual: Number($('#pausa-percentual').value),
      pausaMinimoEnvios: Number($('#pausa-minimo').value),
    });
    aviso($('#campanha-config-aviso'), r.aviso);
    await carregarResumo();
  } catch (e) { aviso($('#campanha-config-aviso'), e.message); }
};

// ------------------------------------------- janela de envio (Início)
function preencherFormularioJanela(janela) {
  document.querySelectorAll('.janela-dia').forEach(campo => {
    campo.checked = janela.diasSemana.includes(Number(campo.value));
  });
  $('#janela-hora-inicio').value = String(janela.horaInicio);
  $('#janela-hora-fim').value = String(janela.horaFim);
}
(function montarHorasJanela() {
  const rotulo = (h) => `${String(h).padStart(2, '0')}:00`;
  $('#janela-hora-inicio').innerHTML = Array.from({ length: 24 }, (_, h) =>
    `<option value="${h}">${rotulo(h)}</option>`).join('');
  $('#janela-hora-fim').innerHTML = Array.from({ length: 24 }, (_, i) => i + 1)
    .map(h => `<option value="${h}">${h === 24 ? '24:00 (meia-noite)' : rotulo(h)}</option>`)
    .join('');
  $('#janela-hora-inicio').value = '8';
  $('#janela-hora-fim').value = '18';
  document.querySelectorAll('.janela-dia, #janela-hora-inicio, #janela-hora-fim')
    .forEach(campo => campo.addEventListener('change', () => {
      janelaEditada = true;
    }));
})();
$('#botao-salvar-janela').onclick = async () => {
  const diasSemana = [...document.querySelectorAll('.janela-dia:checked')]
    .map(campo => Number(campo.value));
  if (!diasSemana.length) {
    aviso($('#janela-aviso'), 'Escolha pelo menos um dia da semana.');
    return;
  }
  const horaInicio = Number($('#janela-hora-inicio').value);
  const horaFim = Number($('#janela-hora-fim').value);
  if (horaInicio >= horaFim) {
    aviso($('#janela-aviso'),
      'A hora de fim precisa ser maior que a hora de início.');
    return;
  }
  try {
    const r = await post('/api/janela-envio',
      { diasSemana, horaInicio, horaFim });
    janelaEditada = false;
    aviso($('#janela-aviso'), r.aviso);
    await carregarResumo();
  } catch (e) { aviso($('#janela-aviso'), e.message); }
};

// ------------------------------------- sessão do WhatsApp (Início)
// QR buscado via fetch logado (a rota exige login + cabeçalho do
// painel): nunca <img src> direto, nunca guardado no navegador.
async function carregarQrCode() {
  const r = await fetch('/api/sessao-whatsapp/qr', {
    headers: { 'x-painel': '1' }, cache: 'no-store',
  });
  if (!r.ok) {
    const corpo = await r.json().catch(() => ({}));
    throw new Error(corpo.erro || `Erro HTTP ${r.status} ao buscar o QR Code.`);
  }
  const blob = await r.blob();
  if (qrObjectUrl) URL.revokeObjectURL(qrObjectUrl);
  qrObjectUrl = URL.createObjectURL(blob);
  $('#wa-qr').src = qrObjectUrl;
  $('#wa-qr-caixa').classList.remove('oculto');
}
function esconderQrCode() {
  $('#wa-qr-caixa').classList.add('oculto');
  $('#wa-qr').removeAttribute('src');
  if (qrObjectUrl) { URL.revokeObjectURL(qrObjectUrl); qrObjectUrl = null; }
}
$('#botao-wa-qr-atualizar').onclick = async () => {
  try { await carregarQrCode(); }
  catch (e) { aviso($('#wa-aviso'), e.message); }
};
async function acaoSessaoWhatsapp(acao) {
  if (acao === 'parar') {
    const ok = await confirmar({ titulo: 'Parar a sessão do WhatsApp?',
      texto: 'A automação fica desconectada: nada é enviado nem ' +
        'respondido até iniciar a sessão de novo (pode pedir leitura ' +
        'de QR Code). O histórico e as configurações não são apagados.' });
    if (!ok) return;
  }
  try {
    const r = await post(`/api/sessao-whatsapp/${acao}`, {});
    aviso($('#wa-aviso'), r.aviso);
    // Status muda em segundos (STARTING -> SCAN_QR_CODE/WORKING):
    // confere de novo logo em seguida para o QR aparecer sem esperar.
    await carregarResumo();
    setTimeout(() => carregarResumo().catch(() => {}), 3000);
  } catch (e) { aviso($('#wa-aviso'), e.message); }
}
$('#botao-wa-iniciar').onclick = () => acaoSessaoWhatsapp('iniciar');
$('#botao-wa-parar').onclick = () => acaoSessaoWhatsapp('parar');
$('#botao-wa-reiniciar').onclick = () => acaoSessaoWhatsapp('reiniciar');
$('#botao-wa-reconectar').onclick = () => acaoSessaoWhatsapp('reconectar');
