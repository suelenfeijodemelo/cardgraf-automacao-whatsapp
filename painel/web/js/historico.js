// CardGraf SG — aba Histórico (painel/web/js/historico.js).
// Respostas, fila de envios, opt-outs, funil, auditoria e execuções.
'use strict';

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
