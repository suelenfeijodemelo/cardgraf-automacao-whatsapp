// CardGraf SG — serviço do painel (camada de aplicação): resumo, fila,
// histórico, comandos da tela inicial, mensagem padrão, teste de fluxo
// e registro de execução do workflow. Limpeza do banco não é serviço
// do painel: sem botão nem rota (decisão da Suelen em 21/12/2026).
// As rotas (api/server.js) só traduzem
// HTTP <-> DTO e chamam aqui; regra e orquestração moram neste serviço
// e no serviço da resposta automática.
'use strict';

const crypto = require('node:crypto');
const { ErroAplicacao } = require('../http/erros');
const { semNono, telefoneValido, formatarTelefone } = require('../domain/telefones');
const { agoraISO, hojeRecife, janelaEfetiva, descreverJanela,
  dentroDaJanela, agendamentoDentroDaJanela,
  proximaExecucao } = require('../domain/datas');
const { MENSAGEM_RESPOSTA_PADRAO, MENSAGEM_PROSPECCAO_PADRAO,
  aplicarNome, garantirOpcaoSair } = require('../domain/textos');
const { configSaidaDTO, execucaoSaidaDTO, respostaSaidaDTO,
  promocaoHistoricoSaidaDTO, janelaEnvioSaidaDTO } =
  require('../dto/dto');

function criarServicoPainel({ config, repositorio, waha, gestao, n8n, resposta, promocoes, envios, alertas }) {
  const estado = () => repositorio.estado;
  const cfg = () => estado().config;
  const agora = () => config.relogioTeste
    ? new Date(config.relogioTeste) : new Date();
  const janelaAtual = () => janelaEfetiva(cfg().janelaEnvio);
  const dentroDaJanelaAgora = () => dentroDaJanela(agora(), janelaAtual());

  // Janela de envio para a tela (aba Início): configuração atual,
  // descrição pronta e se agora está dentro ou fora.
  function dadosJanelaEnvio() {
    return { janelaEnvio: janelaEnvioSaidaDTO(janelaAtual(),
      dentroDaJanelaAgora()),
      agendamentoDentroDaJanela: agendamentoDentroDaJanela(janelaAtual()) };
  }
  function salvarJanelaEnvio(janela) {
    cfg().janelaEnvio = janela;
    cfg().atualizadoEm = agoraISO();
    repositorio.salvar();
    const descricao = descreverJanela(janela);
    return { ok: true, ...dadosJanelaEnvio(),
      aviso: `Janela de envio salva: ${descricao} (America/Recife). ` +
        'Prospecção, promoções e o agendamento das 9h passam a ' +
        'respeitar essa janela.' +
        (agendamentoDentroDaJanela(janela) ? ''
          : ' Atenção: 9h está fora dessa janela, então o ' +
            'agendamento das 9h não vai enviar enquanto ela estiver assim.') };
  }

  // O que o workflow consulta antes de qualquer envio. Interruptor de
  // envios reais desligado força simulação, mesmo em teste1/quinze.
  async function configInterna() {
    const c = cfg();
    const decisao = envios ? await envios.decisaoEnvio() : null;
    return {
      modo: c.modo,
      enviosReaisAtivos: !!c.enviosReaisAtivos,
      simulacao: c.modo === 'simulacao' || !c.enviosReaisAtivos,
      limite: c.modo === 'teste1' ? 1 : 15,
      pausado: c.pausado,
      agendamentoAtivo: c.agendamentoAtivo,
      mensagemPadrao: c.mensagemPadrao || '',
      // Anexo da mensagem (imagem/PDF) para o workflow enviar junto,
      // com o texto como legenda. Só nesta rota interna com token.
      anexoMensagem: anexoMensagemAtual(),
      // Fase 1/2: o painel decide, o workflow executa reservando em
      // POST /api/interno/fila/reservar antes de cada envio real.
      limiteGlobal: decisao ? decisao.uso : null,
      campanhaPausadaPorSair: decisao?.campanhaPausadaPorSair || false,
      campanhaPausaMotivo: decisao?.campanhaPausaMotivo || null,
      // Janela de envio configurada: o workflow confere dia/hora de
      // Recife contra ela antes de qualquer envio real. Sem painel,
      // o workflow usa o padrão seg–sáb 8h–18h em simulação.
      janelaEnvio: janelaEnvioSaidaDTO(janelaAtual()),
      dentroDaJanela: decisao?.dentroDaJanela ?? dentroDaJanelaAgora(),
      dentroDoHorario: decisao?.dentroDoHorario ?? dentroDaJanelaAgora(),
    };
  }

  function anexoMensagemAtual() {
    const id = cfg().anexoMensagemId;
    const anexo = id ? estado().anexos[id] : null;
    return anexo ? { nome: anexo.nome, tipoMime: anexo.tipoMime,
      tipo: anexo.tipo, tamanho: anexo.tamanho, base64: anexo.base64 } : null;
  }

  // Resultado de uma execução do workflow (DTO já convertido): guarda
  // no histórico e registra quem recebeu de verdade para a resposta
  // automática. telefoneDigitos é interno do DTO e não vai ao histórico.
  async function registrarExecucao(dto) {
    const execucao = {
      id: crypto.randomBytes(6).toString('hex'),
      registradaEm: agoraISO(),
      origem: dto.origem, ok: dto.ok, simulacao: dto.simulacao,
      limite: dto.limite, enviadas: dto.enviadas,
      motivo: dto.motivo, aviso: dto.aviso,
      resultados: dto.resultados.map(({ telefoneDigitos, ...r }) => r),
      selecionadas: dto.selecionadas,
    };
    resposta.registrarContatosDaExecucao(
      { ...execucao, resultados: dto.resultados });
    // Reconcilia com a fila idempotente/limite global (idempotente
    // para o workflow novo; cria item para o workflow antigo).
    if (envios && !dto.simulacao) {
      for (const r of dto.resultados) {
        await envios.reconciliarResultado({
          origem: 'prospeccao', referenciaId: r.id,
          referenciaNome: r.nome,
          telefone: r.telefoneDigitos, resultado: r.resultado,
        }).catch(() => {});
      }
    }
    estado().execucoes.unshift(execucao);
    estado().execucoes = estado().execucoes.slice(0, 200);
    repositorio.salvar();
    return execucao;
  }

  async function resumo() {
    const statusWaha = await waha.status();
    const hoje = hojeRecife();
    const enviadasHoje = estado().execucoes
      .filter(e => !e.simulacao && hojeRecife(new Date(e.registradaEm)) === hoje)
      .reduce((soma, e) => soma + e.resultados
        .filter(r => r.resultado === 'enviado_e_marcado').length, 0);
    const ultima = estado().execucoes[0] || null;
    const destino = resposta.numeroEncaminhamentoEfetivo();
    return {
      waha: statusWaha,
      config: configSaidaDTO(cfg()),
      janelaEnvio: janelaEnvioSaidaDTO(janelaAtual(), dentroDaJanelaAgora()),
      dentroDaJanela: dentroDaJanelaAgora(),
      dentroDoHorario: dentroDaJanelaAgora(),
      agendamentoDentroDaJanela: agendamentoDentroDaJanela(janelaAtual()),
      proximaExecucao: cfg().agendamentoAtivo
        ? proximaExecucao(agora(), janelaAtual()) : null,
      enviadasHoje,
      ultimaExecucao: ultima && {
        registradaEm: ultima.registradaEm, origem: ultima.origem,
        ok: ultima.ok, simulacao: ultima.simulacao,
        enviadas: ultima.enviadas, motivo: ultima.motivo,
        puladas: ultima.resultados.filter(r => r.resultado === 'pulado').length,
        erros: ultima.resultados
          .filter(r => !['pulado', 'enviado_e_marcado'].includes(r.resultado)).length,
      },
      respostaAutomatica: {
        ativa: !!cfg().respostaAutomaticaAtiva,
        numeroEncaminhamento: destino ? formatarTelefone(destino) : null,
        aguardandoDetalhes: Object.values(estado().contatos)
          .filter(c => c.estado === 'aguardando_detalhes').length,
        encaminhados: Object.values(estado().contatos)
          .filter(c => c.estado === 'encaminhado').length,
        encaminhamentosPendentes: resposta.encaminhamentosPendentes().length,
      },
      promocoes: promocoes ? await promocoes.limiteHoje() : null,
      limiteGlobal: envios ? await envios.usoHoje() : null,
      funil: envios ? await envios.funil() : null,
      alertasEmail: alertas ? alertas.estado() : null,
      pendenciaCritica: estado().execucoes.some(e =>
        e.resultados.some(r => r.resultado === 'ENVIADO_MAS_NAO_MARCADO')),
    };
  }

  // Fila da automação: quem entraria agora e quem é ignorado, com o
  // motivo (mesmos critérios do workflow — regras 1–3).
  async function filaDaAutomacao(lojas) {
    const fila = [];
    const ignoradas = [];
    for (const loja of lojas) {
      const tel = telefoneValido(loja.telefone);
      if (!tel) {
        ignoradas.push({ id: loja.id, nome: loja.nome,
          motivo: 'sem telefone utilizável' });
        continue;
      }
      if (!cfg().mensagemPadrao && !String(loja.mensagem || '').trim()) {
        ignoradas.push({ id: loja.id, nome: loja.nome,
          motivo: 'sem mensagem cadastrada' });
        continue;
      }
      if (envios && await envios.estaEmOptout(tel)) {
        ignoradas.push({ id: loja.id, nome: loja.nome,
          motivo: 'respondeu SAIR (opt-out central)' });
        continue;
      }
      if (String(loja.observacoes || '').includes('Sem WhatsApp confirmado')) {
        ignoradas.push({ id: loja.id, nome: loja.nome,
          motivo: 'já conferida: sem WhatsApp' });
        continue;
      }
      fila.push({ id: loja.id, nome: loja.nome, telefone: formatarTelefone(tel) });
    }
    return { fila, ignoradas };
  }

  async function fila() {
    const lojas = await gestao.listarLojas(
      { tipo: 'WhatsApp', status: 'Não contatado' });
    const { fila: proximas, ignoradas } = await filaDaAutomacao(lojas);
    return { totalNaFila: proximas.length, proximas: proximas.slice(0, 15),
      ignoradas: ignoradas.slice(0, 20) };
  }

  // Histórico pela lista branca do DTO de saída: campo interno do
  // estado (chatId/@lid, telefoneDigitos) nunca chega à tela.
  async function historico() {
    return { execucoes: estado().execucoes.slice(0, 50).map(execucaoSaidaDTO),
      respostas: estado().respostas.slice(0, 50).map(respostaSaidaDTO),
      promocoes: estado().promocoesHistorico.slice(0, 100)
        .map(promocaoHistoricoSaidaDTO),
      encaminhamentosPendentes: resposta.encaminhamentosPendentes(),
      filaEnvios: envios ? await envios.listarFilaSaida(100) : null,
      optouts: envios ? await envios.listarOptoutsSaida() : null,
      funil: envios ? await envios.funil() : null };
  }

  function dadosRespostaAutomatica() {
    const destino = resposta.numeroEncaminhamentoEfetivo();
    return {
      ativa: !!cfg().respostaAutomaticaAtiva,
      texto: cfg().mensagemRespostaAutomatica || '',
      textoPadrao: MENSAGEM_RESPOSTA_PADRAO,
      numeroEncaminhamento: cfg().numeroEncaminhamento || '',
      numeroEncaminhamentoEfetivo: destino ? formatarTelefone(destino) : null,
      menuNumeradoAtivo: !!cfg().menuNumeradoAtivo,
      menuNumeradoTexto: cfg().menuNumeradoTexto || '',
      pausaSairPercentual: cfg().pausaSairPercentual ?? 20,
      pausaSairMinimoEnvios: cfg().pausaSairMinimoEnvios ?? 10,
      campanhaPausadaPorSair: !!cfg().campanhaPausadaPorSair,
      campanhaPausaMotivo: cfg().campanhaPausaMotivo || null,
    };
  }
  function salvarRespostaAutomatica(dto) {
    cfg().mensagemRespostaAutomatica = dto.texto;
    cfg().numeroEncaminhamento = dto.numeroEncaminhamento;
    cfg().atualizadoEm = agoraISO();
    repositorio.salvar();
    return { ok: true, aviso: 'Resposta automática salva.' };
  }

  async function dadosMensagem() {
    let exemplo = null;
    try {
      const lojas = await gestao.listarLojas(
        { tipo: 'WhatsApp', status: 'Não contatado' });
      const comMensagem = lojas.find(l => String(l.mensagem || '').trim());
      if (comMensagem) {
        exemplo = { nome: comMensagem.nome, mensagem: comMensagem.mensagem };
      }
    } catch { /* prévia continua com o texto salvo */ }
    const anexo = anexoMensagemAtual();
    return { mensagemPadrao: cfg().mensagemPadrao, exemploCadastrado: exemplo,
      anexo: anexo ? { nome: anexo.nome, tipoMime: anexo.tipoMime,
        tipo: anexo.tipo, tamanho: anexo.tamanho } : null };
  }
  function salvarMensagem(dto) {
    cfg().mensagemPadrao = dto.texto;
    cfg().atualizadoEm = agoraISO();
    repositorio.salvar();
    return { ok: true, aviso: dto.texto
      ? 'Mensagem padrão salva. Ela passa a valer para os próximos envios (use {nome} para o nome da loja). Rode simulação e teste com 1 antes de liberar os 15.'
      : 'Mensagem padrão removida. Voltam a valer as mensagens cadastradas por loja.' };
  }

  // Anexo (imagem/PDF) que vai junto da mensagem de prospecção, com o
  // texto como legenda — no workflow e no teste de fluxo. Guardado no
  // banco (tabela anexos), fora do repositório.
  function salvarAnexoMensagem(dto) {
    cfg().anexoMensagemId = promocoes.guardarAnexo(dto.anexo);
    cfg().atualizadoEm = agoraISO();
    promocoes.limparAnexosOrfaos();
    repositorio.salvar();
    return { ok: true, aviso: `Anexo "${dto.anexo.nome}" salvo. Ele vai ` +
      'junto da mensagem de prospecção (texto como legenda), no teste ' +
      'de fluxo e nos envios do workflow. Teste com 1 antes de liberar.' };
  }
  function removerAnexoMensagem() {
    cfg().anexoMensagemId = null;
    cfg().atualizadoEm = agoraISO();
    promocoes.limparAnexosOrfaos();
    repositorio.salvar();
    return { ok: true, aviso: 'Anexo removido. A mensagem volta a ir só com texto.' };
  }

  // Grava a mensagem padrão no cadastro de todas as lojas, com backup
  // automático das antigas no volume de dados antes de trocar.
  async function aplicarMensagemTodas() {
    const texto = cfg().mensagemPadrao;
    if (!texto) {
      throw new ErroAplicacao(
        'Salve uma mensagem padrão antes de aplicar em todas.', 400);
    }
    const lojas = await gestao.listarLojas({});
    const backup = repositorio.salvarBackupMensagens(lojas, hojeRecife());
    let atualizadas = 0;
    const falhas = [];
    for (const loja of lojas) {
      const status = await gestao.atualizarLoja(loja.id,
        { mensagem: aplicarNome(texto, loja.nome) });
      if (status === 200) atualizadas++;
      else falhas.push(loja.id);
      await new Promise(r => setTimeout(r, 50));
    }
    return { ok: falhas.length === 0, atualizadas, total: lojas.length,
      falhas, aviso: `Backup das mensagens antigas salvo na VPS (${backup}).` };
  }

  // Teste explícito do fluxo completo (ex.: celular de casa). Atrás do
  // login, confirmação de um toque na tela. Não conta no limite de 15,
  // não marca loja na gestão e funciona fora do horário comercial —
  // só para este teste.
  async function testarFluxo(dto) {
    const telefone = dto.telefone;
    if (semNono(telefone) === semNono(config.numeroEsperado)) {
      throw new ErroAplicacao('Esse é o número conectado na automação. ' +
        'Informe outro celular para o teste.', 400);
    }
    if (!cfg().respostaAutomaticaAtiva) {
      throw new ErroAplicacao('Ligue o interruptor da resposta automática ' +
        'antes de testar, senão a resposta do celular de teste será ignorada.', 409);
    }
    const statusWaha = await waha.status();
    if (!statusWaha.alcancavel || statusWaha.status !== 'WORKING') {
      throw new ErroAplicacao('Sessão do WhatsApp não está conectada ' +
        `(status: ${statusWaha.status || 'sem contato'}). ` +
        'Reconecte pelo QR Code antes do teste.', 409);
    }
    if (!statusWaha.numeroEsperadoConfigurado || !statusWaha.numeroConfere) {
      throw new ErroAplicacao('O WhatsApp conectado não confere com o ' +
        'número esperado. Nada foi enviado.', 409);
    }
    const conferencia = await waha.conferirWhatsApp(telefone);
    if (conferencia && !conferencia.existe) {
      throw new ErroAplicacao(`O número ${formatarTelefone(telefone)} não ` +
        'tem WhatsApp confirmado (testei com e sem o nono dígito).', 400);
    }
    const texto = garantirOpcaoSair(aplicarNome(
      cfg().mensagemPadrao || MENSAGEM_PROSPECCAO_PADRAO, 'você'));
    await waha.enviarMensagem(telefone, texto, conferencia?.chatId,
      anexoMensagemAtual());
    resposta.registrarContatoTeste(telefone, conferencia?.chatId);
    return { ok: true,
      aviso: `Teste enviado para ${formatarTelefone(telefone)}. Agora responda dessa conversa: ` +
        'você recebe o "aguarde um momento" com as 3 perguntas e, ao mandar os detalhes, ' +
        'o encaminhamento com protocolo vai para o número da CardGraf. ' +
        'Não contou no limite de 15 nem marcou loja nenhuma.' };
  }

  async function executarAgora() {
    const envioReal = cfg().modo !== 'simulacao' && !!cfg().enviosReaisAtivos;
    if (envioReal && cfg().campanhaPausadaPorSair) {
      throw new ErroAplicacao('Campanha pausada automaticamente por ' +
        'reação negativa (SAIR). Retome manualmente antes de executar.',
        409, 'CAMPANHA_PAUSADA');
    }
    if (cfg().pausado && envioReal) {
      throw new ErroAplicacao(
        'Automação pausada. Retome antes de executar envio real.', 409);
    }
    if (envioReal && !dentroDaJanelaAgora()) {
      throw new ErroAplicacao('Fora da janela de envio (' +
        `${descreverJanela(janelaAtual())}, America/Recife): ` +
        'envio real bloqueado agora. Simulação continua liberada.',
        409, 'FORA_DA_JANELA');
    }
    await n8n.executarAgora();
    return { ok: true, aviso: !envioReal
      ? 'Simulação disparada. O resultado aparece no histórico em instantes.'
      : 'Execução disparada. Acompanhe pelo histórico; envios reais têm pausa de 60–120s entre lojas.' };
  }

  // Comandos simples da tela inicial (interruptores e modo). Envio real
  // é automático, sem digitar ENVIAR (decisão da Suelen em 20/12/2026).
  function aplicarComando(dto) {
    const c = cfg();
    if (dto.acao === 'pausar') c.pausado = true;
    else if (dto.acao === 'retomar') c.pausado = false;
    else if (dto.acao === 'envios-reais') c.enviosReaisAtivos = dto.ativo;
    else if (dto.acao === 'agendamento') {
      // Grava quando ligou para o alerta de "não rodou" respeitar o
      // período de graça até o primeiro disparo + margem (falso
      // positivo real na estreia, 21/12/2026 04:40). Repetir o
      // comando já ligado não reinicia a graça; desligar limpa.
      if (dto.ativo && !c.agendamentoAtivo) {
        c.agendamentoAtivadoEm = agoraISO(agora());
      } else if (!dto.ativo) {
        c.agendamentoAtivadoEm = null;
      }
      c.agendamentoAtivo = dto.ativo;
    }
    else if (dto.acao === 'resposta-automatica') {
      c.respostaAutomaticaAtiva = dto.ativo;
    } else if (dto.acao === 'modo') {
      c.modo = dto.modo;
      if (dto.modo !== 'simulacao') c.pausado = false;
    } else return null;
    c.atualizadoEm = agoraISO();
    repositorio.salvar();
    return { ok: true, config: configSaidaDTO(c) };
  }

  return {
    dadosJanelaEnvio, salvarJanelaEnvio, janelaAtual,
    configInterna, registrarExecucao, resumo, fila, historico,
    dadosRespostaAutomatica, salvarRespostaAutomatica,
    dadosMensagem, salvarMensagem, salvarAnexoMensagem,
    removerAnexoMensagem, anexoMensagemAtual, aplicarMensagemTodas,
    testarFluxo, executarAgora, aplicarComando,
  };
}

module.exports = { criarServicoPainel };
