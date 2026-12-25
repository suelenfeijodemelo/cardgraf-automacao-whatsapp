// CardGraf SG — serviço central de envios (fases 1 a 3, 21/12/2026).
//
// O PAINEL decide as regras (limite global 15/dia, opt-out central,
// pausa por SAIR, horário, interruptor); o n8n e as promoções só
// executam depois de reservar aqui. Fluxo de um envio real:
//   reservar()  -> confere opt-out/pausa, reserva 1 do limite global
//                  (atômico no PostgreSQL) e cria o item da fila
//                  idempotente em 'pendente'
//   transicionar('enviando') -> antes de chamar o WAHA
//   transicionar('aceito')   -> WAHA aceitou (reserva vira consumo)
//   transicionar('marcado')  -> gestão marcada / histórico registrado
//   transicionar('falhou')   -> WAHA recusou: reserva LIBERADA
//   transicionar('incerto')  -> aceito mas não marcado, ou reinício
//                  no meio: reserva mantida, nunca reenvia sozinho
// Simulação e teste de fluxo NÃO reservam nem consomem o limite.
'use strict';

const crypto = require('node:crypto');
const { ErroAplicacao } = require('../http/erros');
const { semNono, formatarTelefone } = require('../domain/telefones');
const { agoraISO, hojeRecife, janelaEfetiva, descreverJanela,
  dentroDaJanela } = require('../domain/datas');
const { LIMITE_GLOBAL_DIA, transicaoValida, chaveIdempotencia,
  resumoUsoDiario, devePausarPorSair, taxasFunil } = require('../domain/fila-envios');
const { filaSaidaDTO, optoutSaidaDTO } = require('../dto/dto');

function criarServicoEnvios({ config, repositorio }) {
  const estado = () => repositorio.estado;
  const cfg = () => estado().config;
  const agora = () => config.relogioTeste
    ? new Date(config.relogioTeste) : new Date();

  // Janela de envio configurada no painel (padrão seg–sáb 8h–18h).
  const janelaAtual = () => janelaEfetiva(cfg().janelaEnvio);
  const dentroDaJanelaAgora = () => dentroDaJanela(agora(), janelaAtual());

  async function usoHoje() {
    const hoje = hojeRecife(agora());
    return resumoUsoDiario(await repositorio.usoLimiteDiario(hoje), hoje);
  }

  // Opt-out central: tabela única + estado em memória (quem pediu
  // SAIR antes da migration 004 também está na tabela via retrato).
  async function estaEmOptout(telefone) {
    const chave = semNono(telefone);
    if (!chave) return false;
    if ((estado().optouts || []).includes(chave)) return true;
    if (estado().contatos[chave]?.estado === 'saiu') return true;
    const registro = await repositorio.consultarOptout(chave)
      .catch(() => null);
    return !!registro;
  }

  async function registrarOptout(telefone, origem, motivo) {
    const chave = semNono(telefone);
    if (!chave) return null;
    if (!estado().optouts.includes(chave)) estado().optouts.push(chave);
    await repositorio.registrarOptoutCentral(
      chave, telefone, origem || 'resposta_automatica',
      motivo || 'respondeu SAIR');
    return chave;
  }

  // Funil com o que dá para medir hoje + marcação manual de
  // orçamento/pedido. Contatos de teste ficam fora.
  async function funil() {
    const e = estado();
    const enviadasProspeccao = (e.execucoes || [])
      .filter((x) => !x.simulacao)
      .reduce((soma, x) => soma + (x.resultados || []).filter((r) =>
        ['enviado_e_marcado', 'ENVIADO_MAS_NAO_MARCADO']
          .includes(r.resultado)).length, 0);
    const enviadasPromocoes = (e.promocoesHistorico || [])
      .filter((h) => h.resultado === 'enviado').length;
    const contatos = Object.values(e.contatos || {})
      .filter((c) => !c.teste);
    const respostas = contatos.filter((c) =>
      c.primeiraResposta || ['aguardando_detalhes', 'encaminhado']
        .includes(c.estado)).length;
    const protocolosLista = contatos.filter((c) => c.protocolo);
    const resultados = await repositorio.listarProtocolosResultado()
      .catch(() => []);
    const porProtocolo = Object.fromEntries(
      resultados.map((r) => [r.protocolo, r]));
    const orcamentos = resultados.filter((r) => r.orcamentoEm).length;
    const pedidos = resultados.filter((r) => r.pedidoEm).length;
    const dados = {
      enviadas: enviadasProspeccao + enviadasPromocoes,
      enviadasProspeccao, enviadasPromocoes,
      respostas,
      sair: (e.optouts || []).length,
      protocolos: protocolosLista.length,
      orcamentos, pedidos,
    };
    return {
      ...dados,
      taxas: taxasFunil(dados),
      protocolosDetalhe: protocolosLista.map((c) => ({
        protocolo: c.protocolo, nome: c.nome || null,
        telefone: c.telefone ? formatarTelefone(c.telefone) : null,
        orcamentoEm: porProtocolo[c.protocolo]?.orcamentoEm || null,
        pedidoEm: porProtocolo[c.protocolo]?.pedidoEm || null,
      })),
      observacao: 'Enviadas/respostas/SAIR/protocolos são medidos ' +
        'automaticamente; orçamento e pedido são marcação manual no ' +
        'painel (integração com o Sistema de Pedidos é desenho em ' +
        'docs/INTEGRACAO-PEDIDOS.md, sem acoplamento).',
    };
  }

  // Avalia a pausa automática por SAIR; se disparar, pausa a campanha
  // (prospecção + promoções) até retomada manual. Devolve o estado.
  async function avaliarPausaPorSair() {
    if (cfg().campanhaPausadaPorSair) return { pausada: true };
    const f = await funil();
    const disparou = devePausarPorSair({
      enviadas: f.enviadas, sair: f.sair,
      percentual: cfg().pausaSairPercentual,
      minimoEnvios: cfg().pausaSairMinimoEnvios,
    });
    if (!disparou) return { pausada: false };
    const pct = f.enviadas
      ? Math.round((f.sair / f.enviadas) * 1000) / 10 : 0;
    cfg().campanhaPausadaPorSair = true;
    cfg().campanhaPausadaEm = agoraISO();
    cfg().campanhaPausaMotivo =
      `${f.sair} SAIR em ${f.enviadas} enviadas (${pct}%), acima do ` +
      `limite de ${cfg().pausaSairPercentual}%. Campanha pausada ` +
      'automaticamente; retome no painel quando quiser.';
    cfg().atualizadoEm = agoraISO();
    repositorio.salvar();
    if (repositorio.registrarAuditoria) {
      await repositorio.registrarAuditoria({
        ator: 'sistema', acao: 'campanha_pausa_automatica',
        resultado: 'pausada', detalhe: cfg().campanhaPausaMotivo,
      }).catch(() => {});
    }
    return { pausada: true, motivo: cfg().campanhaPausaMotivo };
  }

  function retomarCampanha() {
    cfg().campanhaPausadaPorSair = false;
    cfg().campanhaPausaMotivo = null;
    cfg().campanhaPausadaEm = null;
    cfg().atualizadoEm = agoraISO();
    repositorio.salvar();
    return { ok: true,
      aviso: 'Campanha retomada manualmente. O limite global de ' +
        `${LIMITE_GLOBAL_DIA}/dia e o opt-out continuam valendo.` };
  }

  function salvarConfiguracaoCampanha(dto) {
    cfg().menuNumeradoAtivo = dto.menuAtivo;
    cfg().menuNumeradoTexto = dto.menuTexto;
    cfg().pausaSairPercentual = dto.pausaPercentual;
    cfg().pausaSairMinimoEnvios = dto.pausaMinimoEnvios;
    cfg().atualizadoEm = agoraISO();
    repositorio.salvar();
    return { ok: true, aviso: dto.menuAtivo
      ? 'Menu numerado ligado: a primeira resposta recebe o menu; ' +
        'número escolhido entra como pedido e segue o fluxo.'
      : 'Menu numerado desligado: vale o fluxo atual das 3 perguntas. ' +
        `Pausa automática por SAIR: acima de ${dto.pausaPercentual}% ` +
        `com pelo menos ${dto.pausaMinimoEnvios} envios.` };
  }

  // Reserva um envio real. Devolve { permitido, item, uso, motivo }.
  // Não permitido NÃO é erro de programa: é regra (limite, opt-out,
  // pausa, duplicado) — quem chama pula/para com o motivo nomeado.
  async function reservar(dto) {
    const hoje = hojeRecife(agora());
    if (dto.simulacao) {
      return { permitido: false, simulacao: true,
        motivo: 'simulação não reserva nem consome o limite global',
        uso: await usoHoje() };
    }
    if (cfg().campanhaPausadaPorSair) {
      return { permitido: false, motivo: 'campanha_pausada_sair',
        detalhe: cfg().campanhaPausaMotivo, uso: await usoHoje() };
    }
    // Janela de envio: defesa central — mesmo que workflow/promoção
    // chamem fora da janela configurada, nenhuma reserva real sai.
    if (!dentroDaJanelaAgora()) {
      return { permitido: false, motivo: 'fora_da_janela',
        detalhe: `fora da janela de envio (${descreverJanela(janelaAtual())}, ` +
          'America/Recife): nenhum envio real sai agora',
        uso: await usoHoje() };
    }
    if (await estaEmOptout(dto.telefone)) {
      return { permitido: false, motivo: 'optout',
        detalhe: 'respondeu SAIR antes: nunca mais recebe',
        uso: await usoHoje() };
    }
    const chave = chaveIdempotencia({
      origem: dto.origem, referenciaId: dto.referenciaId,
      telefone: dto.telefone, dataRecife: hoje,
    });
    // Duplicado do dia: já aceito/marcado/enviando/incerto não
    // reenvia; 'falhou' pode tentar de novo (nova reserva).
    const existente = await repositorio.buscarItemFilaPorChave?.(chave)
      .catch(() => null) ||
      (await repositorio.listarFila(500).catch(() => []))
        .find((i) => i.chaveIdempotencia === chave) || null;
    if (existente && existente.estado !== 'falhou') {
      return { permitido: false, motivo: 'duplicado_hoje',
        detalhe: `já existe envio ${existente.estado} para este ` +
          'número nesta origem hoje (idempotência)',
        item: filaSaidaDTO(existente), uso: await usoHoje() };
    }
    const contador = await repositorio.reservarLimiteDiario(hoje, dto.origem);
    if (!contador) {
      return { permitido: false, motivo: 'limite_global',
        detalhe: `limite global de ${LIMITE_GLOBAL_DIA} envios/dia ` +
          '(prospecção + promoções) atingido',
        uso: await usoHoje() };
    }
    try {
      let item;
      if (existente) { // falhou -> pendente, nova tentativa
        item = await repositorio.atualizarItemFila(existente.id, {
          estado: 'pendente', motivo: null, reservaAtiva: true,
          tentativas: (existente.tentativas || 1) + 1,
        });
      } else {
        const criado = await repositorio.criarItemFila({
          id: 'envio-' + crypto.randomBytes(8).toString('hex'),
          chaveIdempotencia: chave, origem: dto.origem,
          referenciaId: dto.referenciaId ?? null,
          referenciaNome: dto.referenciaNome || null,
          telefone: dto.telefone, chaveTelefone: semNono(dto.telefone),
          dataRecife: hoje, estado: 'pendente', reservaAtiva: true,
        });
        item = criado.item;
        if (!criado.criado) { // corrida: outra execução criou antes
          await repositorio.liberarLimiteDiario(hoje, dto.origem);
          return { permitido: false, motivo: 'duplicado_hoje',
            detalhe: 'envio duplicado detectado na fila (idempotência)',
            item: filaSaidaDTO(item), uso: await usoHoje() };
        }
      }
      return { permitido: true, item: filaSaidaDTO(item),
        uso: resumoUsoDiario(contador, hoje) };
    } catch (e) {
      await repositorio.liberarLimiteDiario(hoje, dto.origem)
        .catch(() => {});
      throw e;
    }
  }

  // Transição validada da fila, com efeito no contador:
  // falhou libera a reserva; aceito/marcado/incerto mantêm o consumo.
  async function transicionar(id, para, motivo) {
    const item = await repositorio.buscarItemFila(id);
    if (!item) {
      throw new ErroAplicacao('Item da fila de envios não encontrado.', 404,
        'FILA_ITEM_NAO_ENCONTRADO');
    }
    if (item.estado === para) return filaSaidaDTO(item); // idempotente
    if (!transicaoValida(item.estado, para)) {
      throw new ErroAplicacao(
        `Transição inválida na fila: ${item.estado} -> ${para}. ` +
        'Item incerto só sai por resolução manual no painel.', 409,
        'TRANSICAO_INVALIDA');
    }
    const campos = { estado: para, motivo: motivo || item.motivo || null };
    if (para === 'aceito' || para === 'marcado') {
      campos.reservaAtiva = false;
      if (!item.enviadoEm) campos.enviadoEm = agoraISO();
    }
    if (para === 'marcado') campos.marcadoEm = agoraISO();
    if (para === 'falhou' && item.reservaAtiva) {
      await repositorio.liberarLimiteDiario(item.dataRecife, item.origem);
      campos.reservaAtiva = false;
    }
    const atualizado = await repositorio.atualizarItemFila(id, campos);
    return filaSaidaDTO(atualizado);
  }

  // Resolução manual de incerto (conferência da dona): confirmado que
  // saiu (aceito/marcado, consumo mantido) ou que não saiu (falhou,
  // reserva liberada). Nunca dispara reenvio.
  async function resolverIncerto(id, resolucao) {
    const item = await repositorio.buscarItemFila(id);
    if (!item) {
      throw new ErroAplicacao('Item da fila de envios não encontrado.', 404,
        'FILA_ITEM_NAO_ENCONTRADO');
    }
    if (item.estado !== 'incerto') {
      throw new ErroAplicacao(
        `Só item incerto pode ser resolvido (este está ${item.estado}).`,
        409, 'TRANSICAO_INVALIDA');
    }
    const para = resolucao === 'confirmado_marcado' ? 'marcado'
      : resolucao === 'confirmado_enviado' ? 'aceito' : 'falhou';
    const resolvido = await transicionar(id, para,
      `resolvido manualmente no painel: ${resolucao}`);
    return { ok: true, item: resolvido,
      aviso: para === 'falhou'
        ? 'Marcado como não enviado: a reserva do limite foi liberada ' +
          'e nenhum reenvio foi disparado.'
        : 'Confirmado como enviado: consumo do limite mantido e ' +
          'nenhum reenvio foi disparado.' };
  }

  async function listarFilaSaida(limite = 100) {
    const itens = await repositorio.listarFila(limite).catch(() => []);
    return {
      itens: itens.map(filaSaidaDTO),
      incertos: itens.filter((i) => i.estado === 'incerto')
        .map(filaSaidaDTO),
      uso: await usoHoje(),
    };
  }

  async function listarOptoutsSaida() {
    const registros = await repositorio.listarOptouts(200).catch(() => []);
    const vistos = new Set(registros.map((r) => r.chave));
    // Quem só está no estado antigo também aparece (telefone = chave).
    for (const chave of estado().optouts || []) {
      if (!vistos.has(chave)) {
        registros.push({ chave, telefone: chave, origem: null,
          motivo: 'respondeu SAIR', registradaEm: null });
      }
    }
    return { total: registros.length, optouts: registros.map(optoutSaidaDTO) };
  }

  async function marcarProtocolo(protocolo, campo, ator) {
    const existe = Object.values(estado().contatos || {})
      .some((c) => c.protocolo === protocolo);
    if (!existe) {
      throw new ErroAplicacao(
        `Protocolo ${protocolo} não encontrado nos contatos do painel.`,
        404, 'PROTOCOLO_NAO_ENCONTRADO');
    }
    const r = await repositorio.marcarProtocoloResultado(
      protocolo, campo, ator);
    return { ok: true, protocolo: r,
      aviso: campo === 'pedido'
        ? `Protocolo ${protocolo} marcado como pedido no funil.`
        : `Protocolo ${protocolo} marcado como orçamento no funil.` };
  }

  // Decisão completa para o workflow consultar (config interna):
  // interruptor, horário, pausa, limite restante do dia.
  async function decisaoEnvio() {
    const uso = await usoHoje();
    const janela = janelaAtual();
    const dentro = dentroDaJanela(agora(), janela);
    return {
      uso,
      janelaEnvio: { ...janela, descricao: descreverJanela(janela) },
      dentroDaJanela: dentro,
      dentroDoHorario: dentro,
      campanhaPausadaPorSair: !!cfg().campanhaPausadaPorSair,
      campanhaPausaMotivo: cfg().campanhaPausaMotivo || null,
      podeEnviarReal: !!cfg().enviosReaisAtivos && !cfg().pausado &&
        !cfg().campanhaPausadaPorSair && dentro && uso.restantesHoje > 0,
    };
  }


  // Reconcilia o resultado de uma execução do workflow com a fila.
  // Workflow novo já reservou/transicionou: aqui é idempotente.
  // Workflow antigo (sem reserva) que já enviou: cria o item no
  // estado final e tenta consumir o limite; se o dia já estava cheio,
  // o item fica marcado/incerto com o motivo (nunca finge que não
  // enviou, nunca reenvia).
  async function reconciliarResultado({ origem, referenciaId,
      referenciaNome, telefone, resultado }) {
    if (!telefone || resultado === 'pulado') return null;
    const hoje = hojeRecife(agora());
    const chave = chaveIdempotencia({ origem, referenciaId, telefone,
      dataRecife: hoje });
    let item = await repositorio.buscarItemFilaPorChave(chave)
      .catch(() => null);
    const destino = resultado === 'enviado_e_marcado' ? 'marcado'
      : resultado === 'ENVIADO_MAS_NAO_MARCADO' ? 'incerto'
      : resultado === 'erro_envio' ? 'falhou' : null;
    if (!destino) return item ? filaSaidaDTO(item) : null;
    if (!item) {
      if (destino === 'falhou') return null; // erro sem reserva: nada a liberar
      const contador = await repositorio
        .reservarLimiteDiario(hoje, origem).catch(() => null);
      const criado = await repositorio.criarItemFila({
        id: 'envio-' + crypto.randomBytes(8).toString('hex'),
        chaveIdempotencia: chave, origem,
        referenciaId: referenciaId ?? null,
        referenciaNome: referenciaNome || null,
        telefone, chaveTelefone: semNono(telefone), dataRecife: hoje,
        estado: 'pendente', reservaAtiva: !!contador,
        motivo: contador ? null
          : 'envio registrado sem reserva (workflow antigo ou limite já cheio)',
      });
      item = criado.item;
    }
    // Caminha pelas transições válidas até o destino.
    const caminho = {
      pendente: { marcado: ['enviando', 'aceito', 'marcado'],
        incerto: ['incerto'], falhou: ['falhou'] },
      enviando: { marcado: ['aceito', 'marcado'], incerto: ['incerto'],
        falhou: ['falhou'] },
      aceito: { marcado: ['marcado'], incerto: ['incerto'], falhou: [] },
      marcado: { marcado: [], incerto: [], falhou: [] },
      incerto: { marcado: [], incerto: [], falhou: [] },
      falhou: { marcado: [], incerto: [], falhou: [] },
    };
    let atual = item;
    for (const passo of caminho[item.estado]?.[destino] || []) {
      atual = await transicionar(atual.id, passo,
        destino === 'incerto'
          ? 'enviado mas não marcado na gestão: confira e marque manualmente'
          : null);
      atual = await repositorio.buscarItemFila(atual.id);
    }
    return filaSaidaDTO(atual);
  }

  return {
    janelaAtual, dentroDaJanelaAgora,
    usoHoje, reconciliarResultado, estaEmOptout, registrarOptout, funil, avaliarPausaPorSair,
    retomarCampanha, salvarConfiguracaoCampanha, reservar, transicionar,
    resolverIncerto, listarFilaSaida, listarOptoutsSaida, marcarProtocolo,
    decisaoEnvio,
  };
}

module.exports = { criarServicoEnvios };
