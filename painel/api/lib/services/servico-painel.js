// CardGraf SG — serviço do painel (camada de aplicação): resumo, fila,
// histórico, comandos da tela inicial, mensagem padrão, teste de fluxo
// e registro de execução do workflow. Limpeza do banco não é serviço
// do painel: sem botão nem rota (decisão da Suelen em 21/12/2026).
// As rotas (api/server.js) só traduzem
// HTTP <-> DTO e chamam aqui; regra e orquestração moram neste serviço
// e no serviço da resposta automática.
// --- Guia de estudo (Lote 2, services) ---
// Para que serve: a aplicação por trás da tela — resumo, fila,
// histórico, comandos, mensagem padrão/anexo, teste de fluxo e o
// registro do que o workflow executou. É o serviço mais 'de tela'.
// Quem chama: rotas/painel.js e rotas/mensagem.js (logada) e
// rotas/interno.js (workflow com token: configInterna e
// registrarExecucao). As rotas só traduzem HTTP <-> DTO.
// O que ele chama: repositório (estado/config), clientes waha/
// gestao/n8n e os serviços resposta, promocoes, envios e alertas.
// Regra de envio real NÃO mora aqui: limite/janela/opt-out são do
// servico-envios.js; aqui ele pergunta e mostra/executa o comando.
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

// criarServicoPainel({ config, repositorio, waha, gestao, n8n,
// resposta, promocoes, envios, alertas }) — Recebe todas as peças
// prontas (é o serviço que mais conversa com os outros) e devolve
// as funções da tela/workflow listadas no fim. Exemplo: server.js
// monta por último, depois de resposta/promoções/envios/alertas.
// estado()/cfg()/agora()/janelaAtual(): leituras na hora, com o
// relógio de teste respeitado, iguais às dos outros serviços.
function criarServicoPainel({ config, repositorio, waha, gestao, n8n, resposta, promocoes, envios, alertas }) {
  const estado = () => repositorio.estado;
  const cfg = () => estado().config;
  const agora = () => config.relogioTeste
    ? new Date(config.relogioTeste) : new Date();
  const janelaAtual = () => janelaEfetiva(cfg().janelaEnvio);
  const dentroDaJanelaAgora = () => dentroDaJanela(agora(), janelaAtual());

  // dadosJanelaEnvio() — Recebe: nada. Devolve a janela atual já no
  // formato da tela, se agora está dentro e se o agendamento das 9h
  // cai dentro dela. Exemplo: cartão Janela de envio ao abrir.
  // Janela de envio para a tela (aba Início): configuração atual,
  // descrição pronta e se agora está dentro ou fora.
  function dadosJanelaEnvio() {
    return { janelaEnvio: janelaEnvioSaidaDTO(janelaAtual(),
      dentroDaJanelaAgora()),
      agendamentoDentroDaJanela: agendamentoDentroDaJanela(janelaAtual()) };
  }
  // salvarJanelaEnvio(janela)
  // Recebe: janela já validada pelo DTO (dias e horas). Devolve
  // { ok, janelaEnvio, aviso } e o aviso já alerta se 9h ficou fora
  // da janela — senão o agendamento simplesmente não enviaria e
  // pareceria defeito. Exemplo: salvar ter/qua 18h-21h avisa isso.
  // Não precisa de migration: a janela mora na config do banco.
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

  // configInterna() — Recebe: nada. Devolve tudo que o workflow
  // precisa saber antes de enviar: modo, simulação forçada ou não,
  // limite da execução, pausa, mensagem/anexo, limite global, pausa
  // por SAIR e janela. Exemplo: n8n consulta com token no começo.
  // Trava central: interruptor de envios reais desligado força
  // simulação mesmo em teste1/quinze — modo nenhum fura o interruptor.
  // O anexo vai em base64 SÓ aqui (rota interna com token); para a
  // tela vão só nome/tipo/tamanho, nunca o conteúdo.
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

  // anexoMensagemAtual() — Recebe: nada. Devolve o anexo da mensagem
  // de prospecção (com base64) ou null. Uso interno: configInterna
  // entrega ao workflow e testarFluxo envia junto. A rota da tela
  // filtra os campos antes de mostrar (ver rotas/mensagem.js).
  function anexoMensagemAtual() {
    const id = cfg().anexoMensagemId;
    const anexo = id ? estado().anexos[id] : null;
    return anexo ? { nome: anexo.nome, tipoMime: anexo.tipoMime,
      tipo: anexo.tipo, tamanho: anexo.tamanho, base64: anexo.base64 } : null;
  }

  // registrarExecucao(dto)
  // Recebe: o resultado da execução já convertido pelo DTO. Devolve
  // a execução gravada. Exemplo: workflow termina e posta o resumo;
  // ele aparece no Histórico. Três efeitos, nesta ordem: quem
  // recebeu de verdade entra na resposta automática; cada resultado
  // reconcilia com a fila/limite global (só fora de simulação); e o
  // histórico guarda no máximo 200 execuções. telefoneDigitos é
  // campo interno do DTO e é retirado antes de gravar/mostrar.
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

  // resumo() — Recebe: nada. Devolve o retrato da aba Início: status
  // do WAHA, config, janela, enviadas hoje, última execução, resposta
  // automática, promoções, limite global, funil, alertas e pendência
  // crítica. Exemplo: abrir o painel logada. É leitura agregada:
  // pergunta aos outros serviços em vez de recalcular regra aqui.
  // pendenciaCritica acende quando há enviada-mas-não-marcada, o
  // risco de duplicar prospecção se ninguém marcar na mão.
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

  // filaDaAutomacao(lojas) — uso interno de fila().
  // Recebe: lojas 'Não contatado' da gestão. Devolve { fila,
  // ignoradas } com o motivo de cada ignorada. Exemplo: loja sem
  // telefone utilizável, sem mensagem, que pediu SAIR ou já conferida
  // sem WhatsApp fica fora — mesmos critérios do workflow, para a
  // tela não prometer uma fila que a execução não cumpriria.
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

  // fila() — Recebe: nada. Busca na gestão as lojas WhatsApp 'Não
  // contatado' e devolve { totalNaFila, proximas (até 15), ignoradas
  // (até 20) }. Exemplo: cartão Fila. Os cortes são só de exibição;
  // o total continua sendo o da fila inteira.
  async function fila() {
    const lojas = await gestao.listarLojas(
      { tipo: 'WhatsApp', status: 'Não contatado' });
    const { fila: proximas, ignoradas } = await filaDaAutomacao(lojas);
    return { totalNaFila: proximas.length, proximas: proximas.slice(0, 15),
      ignoradas: ignoradas.slice(0, 20) };
  }

  // historico() — Recebe: nada. Devolve execuções, respostas,
  // promoções, encaminhamentos pendentes, fila de envios, opt-outs e
  // funil, tudo pelos DTOs de saída (lista branca: campo interno
  // como chatId/@lid nunca chega à tela). Exemplo: aba Histórico.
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

  // dadosRespostaAutomatica() — Recebe: nada. Devolve o que a aba
  // Mensagem mostra da resposta automática: ligada ou não, texto,
  // texto padrão, número de encaminhamento (configurado e efetivo),
  // menu numerado e limites da pausa por SAIR. Exemplo: abrir a aba.
  // Mostrar o efetivo importa: sem número salvo vale o do .env, e a
  // tela precisa dizer para onde o aviso realmente vai.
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
  // salvarRespostaAutomatica(dto) — Recebe texto e número já
  // validados pelo DTO, grava, salva e devolve { ok, aviso }.
  // Exemplo: salvar na aba Mensagem. Menu/pausa são salvos pelo
  // servico-envios (salvarConfiguracaoCampanha), dono da campanha.
  function salvarRespostaAutomatica(dto) {
    cfg().mensagemRespostaAutomatica = dto.texto;
    cfg().numeroEncaminhamento = dto.numeroEncaminhamento;
    cfg().atualizadoEm = agoraISO();
    repositorio.salvar();
    return { ok: true, aviso: 'Resposta automática salva.' };
  }

  // dadosMensagem() — Recebe: nada. Devolve a mensagem padrão salva,
  // um exemplo cadastrado numa loja (prévia) e os dados do anexo sem
  // o conteúdo. Exemplo: aba Mensagem. Se a gestão não responder, a
  // prévia some mas a tela abre com o texto salvo (catch vazio de
  // propósito: exemplo é ajuda, não pode travar a edição).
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
  // salvarMensagem(dto) — Recebe o texto validado, grava e devolve
  // { ok, aviso }. Texto vazio remove a padrão e voltam as mensagens
  // por loja; o aviso lembra o ritual simulação -> teste com 1 -> 15
  // porque mensagem nova é justamente quando o ritual protege.
  function salvarMensagem(dto) {
    cfg().mensagemPadrao = dto.texto;
    cfg().atualizadoEm = agoraISO();
    repositorio.salvar();
    return { ok: true, aviso: dto.texto
      ? 'Mensagem padrão salva. Ela passa a valer para os próximos envios (use {nome} para o nome da loja). Rode simulação e teste com 1 antes de liberar os 15.'
      : 'Mensagem padrão removida. Voltam a valer as mensagens cadastradas por loja.' };
  }

  // salvarAnexoMensagem(dto) / removerAnexoMensagem()
  // Recebem o anexo validado (ou nada, ao remover), gravam/limpam o
  // vínculo na config e devolvem { ok, aviso }. O arquivo em si é
  // guardado pelo servico-promocoes (guardarAnexo/limparAnexosOrfaos,
  // dono da tabela de anexos) para não haver duas limpezas brigando:
  // anexo que nenhuma lista nem a mensagem usa sai do banco.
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

  // aplicarMensagemTodas() — Recebe: nada (usa a mensagem padrão
  // salva). Devolve { ok, atualizadas, total, falhas, aviso }.
  // Exemplo: botão de aplicar em todas, atrás de confirmação digitada
  // na rota. Antes de trocar, salva backup das mensagens antigas —
  // ação em massa sem volta precisa de rede. A pausa de 50ms entre
  // lojas é educação com a API da gestão, não trava de envio. Falha
  // numa loja não para as outras; os ids que falharam voltam na lista.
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

  // testarFluxo(dto)
  // Recebe: telefone de teste validado. Devolve { ok, aviso } com o
  // passo a passo do que responder. Exemplo: mandar para o celular de
  // casa e percorrer aguarde -> detalhes -> protocolo -> encaminhamento.
  // Travas antes de enviar (cada uma com motivo nomeado): não pode
  // ser o próprio número da sessão; resposta automática precisa estar
  // ligada (senão o retorno seria ignorado e o teste mentiria);
  // sessão WORKING no número esperado; e o número precisa ter
  // WhatsApp (conferido com/sem nono dígito, usando o chatId que o
  // WAHA devolver). Não conta no limite, não marca loja e funciona
  // fora da janela — é teste manual logado, não envio de campanha.
  // O contato de teste é registrado para a resposta seguir o fluxo real.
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

  // executarAgora() — Recebe: nada. Devolve { ok, aviso } depois de
  // disparar o workflow no n8n. Exemplo: botão Executar agora.
  // Envio real confere pausa por SAIR, pausa manual e janela ANTES
  // de disparar (erro nomeado, nada dispara); simulação é liberada
  // mesmo fora da janela/pausada, porque simular é o jeito seguro de
  // conferir. Quem envia de fato continua sendo o workflow,
  // reservando no servico-envios a cada loja.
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

  // aplicarComando(dto)
  // Recebe: comando validado (pausar/retomar, envios-reais,
  // agendamento, resposta-automatica ou modo). Devolve { ok, config }
  // ou null se a ação não é daqui (a rota trata os outros comandos).
  // Exemplo: ligar o interruptor de envios reais. Trocar para modo
  // de envio despausa junto, para não ficar 'quinze mas pausado' sem
  // perceber. O carimbo de quando o agendamento ligou alimenta o
  // período de graça do alerta de 'não rodou' (servico-saude).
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

// Só a fábrica é exportada; os textos padrão moram em domain/textos.
module.exports = { criarServicoPainel };
