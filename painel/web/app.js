// CardGraf SG — comportamento da tela do painel (painel/web/app.js).
// Só mostra e pede: nenhuma regra de negócio nem segredo no navegador;
// quem decide e confere (login e travas) é a API em painel/api/. Erro
// da API vem no envelope { erro, codigo, campo? }: a tela mostra
// `erro` e usa `codigo` para reconhecer sessão expirada.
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

// ------------------------------------------------------------ histórico
const ROTULOS = {
  enviado_e_marcado: ['enviada e marcada', 'ok'],
  pulado: ['pulada', 'pulado'],
  erro_envio: ['erro de envio', 'erro'],
  ENVIADO_MAS_NAO_MARCADO: ['ENVIADA, NÃO MARCADA', 'erro'],
};
async function carregarHistorico() {
  const caixa = $('#historico-lista');
  caixa.innerHTML = '<p class="detalhe">Carregando…</p>';
  try {
    const r = await api('/api/historico');
    const ROTULOS_RESPOSTA = { primeira_resposta: 'respondeu', encaminhado: 'encaminhado', saiu: 'pediu para sair', teste_iniciado: '🧪 teste iniciado', encaminhamento_falhou: '⚠️ encaminhamento falhou', encaminhamento_reenviado: 'encaminhamento reenviado' };
    const pendentes = r.encaminhamentosPendentes || [];
    $('#respostas-lista').innerHTML =
      (pendentes.length
        ? '<ul class="lista">' + pendentes.map(p =>
            `<li>⚠️ Encaminhamento pendente · protocolo ${escapeHtml(p.protocolo || '')}` +
            (p.nome ? ` · ${escapeHtml(p.nome)}` : '') +
            (p.erro ? `<span class="tel">${escapeHtml(p.erro)}</span>` : '') +
            `<button class="botao" data-reenviar="${escapeHtml(p.protocolo || '')}">Reenviar encaminhamento</button></li>`).join('') + '</ul>'
        : '') +
      ((r.respostas || []).length
        ? '<ul class="lista">' + r.respostas.map(x =>
            `<li>${formatarData(x.registradaEm)} · ${escapeHtml(x.nome || x.telefone || '')}` +
            (x.protocolo ? ` · protocolo ${escapeHtml(x.protocolo)}` : '') +
            `<span class="etiqueta ${x.tipo === 'encaminhado' || x.tipo === 'encaminhamento_reenviado' ? 'ok' : x.tipo === 'encaminhamento_falhou' ? 'erro' : 'pulado'}">${ROTULOS_RESPOSTA[x.tipo] || x.tipo}</span>` +
            (x.detalhe ? `<span class="tel">${escapeHtml(x.detalhe.slice(0, 200))}</span>` : '') + '</li>').join('') + '</ul>'
        : '<p class="detalhe">Nenhuma resposta registrada ainda.</p>');
    document.querySelectorAll('[data-reenviar]').forEach(botao => {
      botao.onclick = async () => {
        botao.disabled = true;
        try {
          const resp = await post('/api/acoes/reenviar-encaminhamento',
            { protocolo: botao.dataset.reenviar });
          aviso($('#historico-aviso'), resp.aviso || 'Encaminhamento reenviado.');
        } catch (e) { aviso($('#historico-aviso'), e.message); }
        await carregarHistorico();
        await carregarResumo();
      };
    });
    const filaEnvios = (r.filaEnvios || {}).itens || [];
    $('#fila-envios-lista').innerHTML = filaEnvios.length
      ? '<ul class="lista">' + filaEnvios.map(i =>
          `<li>${formatarData(i.atualizadoEm)} · ${escapeHtml(i.origem)} · ` +
          `${escapeHtml(i.referenciaNome || i.telefone || '')}` +
          `<span class="etiqueta ${i.estado === 'marcado' || i.estado === 'aceito' ? 'ok' : i.estado === 'incerto' || i.estado === 'falhou' ? 'erro' : 'pulado'}">${escapeHtml(i.estado)}</span>` +
          (i.motivo ? `<span class="tel">${escapeHtml(i.motivo.slice(0, 180))}</span>` : '') +
          (i.estado === 'incerto'
            ? `<span class="botoes"><button class="botao" data-resolver="${i.id}" data-resolucao="confirmado_marcado">Confirmo: saiu e marquei</button>` +
              `<button class="botao" data-resolver="${i.id}" data-resolucao="confirmado_enviado">Confirmo: saiu</button>` +
              `<button class="botao perigo" data-resolver="${i.id}" data-resolucao="nao_enviado">Não saiu</button></span>`
            : '') + '</li>').join('') + '</ul>'
      : '<p class="detalhe">Nenhum envio na fila ainda.</p>';
    document.querySelectorAll('[data-resolver]').forEach(botao => {
      botao.onclick = async () => {
        const ok = await confirmar({ titulo: 'Resolver envio incerto?',
          texto: 'Você conferiu no WhatsApp/gestão? Resolver não reenvia nada: só registra o que aconteceu e ajusta o limite do dia.' });
        if (!ok) return;
        try {
          const resp = await post(
            `/api/fila-envios/${botao.dataset.resolver}/resolver`,
            { resolucao: botao.dataset.resolucao });
          aviso($('#historico-aviso'), resp.aviso);
        } catch (e) { aviso($('#historico-aviso'), e.message); }
        await carregarHistorico(); await carregarResumo();
      };
    });
    const optouts = (r.optouts || {}).optouts || [];
    $('#optouts-lista').innerHTML = optouts.length
      ? '<ul class="lista">' + optouts.map(o =>
          `<li>${escapeHtml(o.telefone || '')}` +
          (o.origem ? `<span class="tel">${escapeHtml(o.origem)}${o.registradaEm ? ' · ' + formatarData(o.registradaEm) : ''}</span>` : '') +
          '</li>').join('') + '</ul>'
      : '<p class="detalhe">Ninguém pediu SAIR ainda.</p>';
    const protocolos = (r.funil || {}).protocolosDetalhe || [];
    $('#funil-protocolos').innerHTML = protocolos.length
      ? '<ul class="lista">' + protocolos.map(pr =>
          `<li>${escapeHtml(pr.protocolo)} · ${escapeHtml(pr.nome || pr.telefone || '')}` +
          `<span class="tel">orçamento: ${pr.orcamentoEm ? formatarData(pr.orcamentoEm) : '—'} · pedido: ${pr.pedidoEm ? formatarData(pr.pedidoEm) : '—'}</span>` +
          `<span class="botoes"><button class="botao" data-marcar="${escapeHtml(pr.protocolo)}" data-campo="orcamento">Marcar orçamento</button>` +
          `<button class="botao principal" data-marcar="${escapeHtml(pr.protocolo)}" data-campo="pedido">Marcar pedido</button></span></li>`).join('') + '</ul>'
      : '<p class="detalhe">Nenhum protocolo ainda.</p>';
    document.querySelectorAll('[data-marcar]').forEach(botao => {
      botao.onclick = async () => {
        try {
          const resp = await post(
            `/api/funil/${botao.dataset.marcar}/marcar`,
            { campo: botao.dataset.campo });
          aviso($('#historico-aviso'), resp.aviso);
        } catch (e) { aviso($('#historico-aviso'), e.message); }
        await carregarHistorico(); await carregarResumo();
      };
    });
    $('#auditoria-lista').innerHTML = (r.auditoria || []).length
      ? '<ul class="lista">' + r.auditoria.map(a =>
          `<li>${formatarData(a.registradaEm)} · ${escapeHtml(a.acao)}` +
          `<span class="etiqueta ${a.resultado === 'sucesso' ? 'ok' : 'erro'}">${escapeHtml(a.resultado)}</span>` +
          (a.detalhe ? `<span class="tel">${escapeHtml(a.detalhe.slice(0, 200))}</span>` : '') +
          '</li>').join('') + '</ul>'
      : '<p class="detalhe">Nenhum evento de auditoria ainda.</p>';
    if (!r.execucoes.length) {
      caixa.innerHTML = '<p class="detalhe">Nenhuma execução registrada ainda.</p>';
      return;
    }
    caixa.innerHTML = r.execucoes.map(e => {
      const puladas = e.resultados.filter(x => x.resultado === 'pulado').length;
      const erros = e.resultados.filter(x => !['pulado', 'enviado_e_marcado'].includes(x.resultado)).length;
      const itens = e.simulacao && e.selecionadas.length
        ? e.selecionadas.map(l => `<li>${escapeHtml(l.nome)}</li>`).join('')
        : e.resultados.map(x => {
            const [rotulo, classe] = ROTULOS[x.resultado] || [x.resultado, 'erro'];
            return `<li>${escapeHtml(x.nome)}<span class="etiqueta ${classe}">${rotulo}</span>` +
              (x.motivo ? `<span class="tel">${escapeHtml(x.motivo)}</span>` : '') + '</li>';
          }).join('');
      return `<details class="execucao"><summary>${formatarData(e.registradaEm)} · ` +
        `${e.simulacao ? 'simulação' : 'envio real'} (${escapeHtml(e.origem)}) · ` +
        `${e.enviadas} enviada(s), ${puladas} pulada(s), ${erros} erro(s)</summary>` +
        (e.motivo ? `<p class="detalhe">${escapeHtml(e.motivo)}</p>` : '') +
        (itens ? `<ul>${itens}</ul>` : '') + '</details>';
    }).join('');
  } catch (e) { caixa.innerHTML = `<p class="erro">${escapeHtml(e.message)}</p>`; }
}
$('#botao-atualizar-historico').onclick = carregarHistorico;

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

// ------------------------------------------------------------ navegação/login
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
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
