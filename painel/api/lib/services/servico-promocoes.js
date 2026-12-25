// CardGraf SG — serviço das listas de promoção (camada de aplicação).
//
// Pedido da Suelen em 21/12/2026: criar listas com números para enviar
// promoções, com limite de até 15 envios diários. As travas são as
// mesmas da prospecção, sem afrouxar nenhuma:
// - só com o interruptor de envios reais ligado e sem pausa;
// - só dentro da janela de envio configurada no painel
//   (padrão seg–sáb, 8h–18h, America/Recife);
// - sessão WAHA WORKING no número esperado;
// - pausa de 60–120s entre envios (INTERVALO_* do .env);
// - check-exists com/sem nono dígito antes de enviar;
// - frase SAIR sempre; quem respondeu SAIR nunca mais recebe;
// - limite GLOBAL de 15 envios/dia somando prospecção + TODAS as
//   listas (contador único no PostgreSQL, reserva atômica via
//   lib/services/servico-envios.js; pulado/erro não consome, reserva liberada);
// - fila idempotente: mesma lista+número no mesmo dia não reenvia;
// - para no primeiro erro sério de envio (pode ser bloqueio).
//
// Decisão registrada: quem recebe promoção entra na máquina de estados
// da resposta automática (aguardando_resposta), igual à prospecção —
// se responder, recebe o "aguarde um momento" com as 3 perguntas e o
// encaminhamento com protocolo, desde que o interruptor da resposta
// automática esteja ligado. SAIR vale sempre, mesmo com ela desligada.
'use strict';

const crypto = require('node:crypto');
const { ErroAplicacao } = require('../http/erros');
const { semNono, formatarTelefone } = require('../domain/telefones');
const { agoraISO, hojeRecife, janelaEfetiva, descreverJanela,
  dentroDaJanela } = require('../domain/datas');
const { aplicarNome, garantirOpcaoSair } = require('../domain/textos');
const { resumoLimiteDiario, LIMITE_PROMOCOES_DIA } = require('../domain/promocoes');
const { listaPromocaoSaidaDTO, promocaoHistoricoSaidaDTO,
  janelaEnvioSaidaDTO } = require('../dto/dto');

function criarServicoPromocoes({ config, repositorio, waha, resposta, envios },
    { dormir = (ms) => new Promise(r => setTimeout(r, ms)),
      aleatorio = Math.random } = {}) {
  const estado = () => repositorio.estado;
  const cfg = () => estado().config;
  const agora = () => config.relogioTeste
    ? new Date(config.relogioTeste) : new Date();

  // Limite GLOBAL do dia (prospecção + promoções), do contador único.
  // Sem o serviço central (teste isolado antigo), cai no contador do
  // histórico de promoções — em produção o serviço sempre existe.
  async function limiteHoje() {
    if (envios) return envios.usoHoje();
    return resumoLimiteDiario(estado().promocoesHistorico, hojeRecife(agora()));
  }

  const janelaAtual = () => janelaEfetiva(cfg().janelaEnvio);

  async function dadosPromocoes() {
    return {
      listas: estado().listasPromocao.map(l =>
        listaPromocaoSaidaDTO(l, l.anexoId ? estado().anexos[l.anexoId] : null)),
      janelaEnvio: janelaEnvioSaidaDTO(janelaAtual(),
        dentroDaJanela(agora(), janelaAtual())),
      limite: await limiteHoje(),
      historico: estado().promocoesHistorico.slice(0, 100)
        .map(promocaoHistoricoSaidaDTO),
      totalOptouts: estado().optouts.length,
    };
  }

  function guardarAnexo(anexo) {
    if (!anexo) return null;
    const id = 'anexo-' + crypto.randomBytes(8).toString('hex');
    estado().anexos[id] = { id, ...anexo, criadoEm: agoraISO() };
    return id;
  }
  // Anexo que nenhuma lista nem a mensagem usa sai do banco.
  function limparAnexosOrfaos() {
    const emUso = new Set([
      cfg().anexoMensagemId,
      ...estado().listasPromocao.map(l => l.anexoId),
    ].filter(Boolean));
    for (const id of Object.keys(estado().anexos)) {
      if (!emUso.has(id)) delete estado().anexos[id];
    }
  }

  function avisoNumeros(dto) {
    const partes = [`${dto.numeros.length} número(s) válido(s)`];
    if (dto.duplicados) partes.push(`${dto.duplicados} duplicado(s) ignorado(s)`);
    if (dto.invalidos.length) {
      partes.push(`inválidos ignorados: ${dto.invalidos.join(', ')}`);
    }
    return partes.join(' · ') + '.';
  }

  function criarLista(dto) {
    const lista = {
      id: 'lista-' + crypto.randomBytes(8).toString('hex'),
      nome: dto.nome, mensagem: dto.mensagem, numeros: dto.numeros,
      anexoId: guardarAnexo(dto.anexo),
      criadaEm: agoraISO(), atualizadaEm: agoraISO(),
    };
    estado().listasPromocao.push(lista);
    repositorio.salvar();
    return { ok: true, lista: listaPromocaoSaidaDTO(lista,
        lista.anexoId ? estado().anexos[lista.anexoId] : null),
      aviso: `Lista "${lista.nome}" criada. ${avisoNumeros(dto)}` };
  }

  function buscarLista(id) {
    const lista = estado().listasPromocao.find(l => l.id === id);
    if (!lista) throw new ErroAplicacao('Lista de promoção não encontrada.', 404);
    return lista;
  }

  function editarLista(id, dto) {
    const lista = buscarLista(id);
    lista.nome = dto.nome;
    lista.mensagem = dto.mensagem;
    lista.numeros = dto.numeros;
    if (dto.anexo) lista.anexoId = guardarAnexo(dto.anexo);
    else if (dto.removerAnexo) lista.anexoId = null;
    lista.atualizadaEm = agoraISO();
    limparAnexosOrfaos();
    repositorio.salvar();
    return { ok: true, lista: listaPromocaoSaidaDTO(lista,
        lista.anexoId ? estado().anexos[lista.anexoId] : null),
      aviso: `Lista "${lista.nome}" salva. ${avisoNumeros(dto)}` };
  }

  function excluirLista(id) {
    const lista = buscarLista(id);
    estado().listasPromocao =
      estado().listasPromocao.filter(l => l.id !== id);
    limparAnexosOrfaos();
    repositorio.salvar();
    return { ok: true, aviso: `Lista "${lista.nome}" excluída. ` +
      'O histórico de envios dela continua no painel.' };
  }

  function registrarHistorico(lista, telefone, resultado, motivo) {
    estado().promocoesHistorico.unshift({
      registradaEm: agoraISO(), listaId: lista.id, listaNome: lista.nome,
      telefone, resultado, motivo: motivo || null,
      dataRecife: hojeRecife(agora()),
    });
    estado().promocoesHistorico = estado().promocoesHistorico.slice(0, 1000);
  }

  // Executa a campanha respeitando todas as travas. Devolve o resumo
  // do que saiu, do que foi pulado e do limite do dia depois do envio.
  async function executarLista(id) {
    const lista = buscarLista(id);
    if (!cfg().enviosReaisAtivos) {
      throw new ErroAplicacao('Envios reais desligados: promoção não ' +
        'enviada. Ligue o interruptor de envios reais na aba Início ' +
        'quando for enviar de verdade.', 409);
    }
    if (cfg().pausado) {
      throw new ErroAplicacao('Automação pausada: promoção não enviada. ' +
        'Retome na aba Início antes de enviar.', 409);
    }
    if (!dentroDaJanela(agora(), janelaAtual())) {
      throw new ErroAplicacao('Fora da janela de envio (' +
        `${descreverJanela(janelaAtual())}, America/Recife): ` +
        'promoção não enviada. Ajuste a janela na aba Início se ' +
        'quiser enviar em outro horário.', 409, 'FORA_DA_JANELA');
    }
    if (cfg().campanhaPausadaPorSair) {
      throw new ErroAplicacao('Campanha pausada automaticamente por ' +
        `reação negativa (SAIR): ${cfg().campanhaPausaMotivo || ''} ` +
        'Retome manualmente na aba Início.', 409, 'CAMPANHA_PAUSADA');
    }
    const limite = await limiteHoje();
    if (limite.restantesHoje <= 0) {
      throw new ErroAplicacao(`Limite diário global atingido: ` +
        `${limite.enviadosHoje} de ${LIMITE_PROMOCOES_DIA} envios hoje ` +
        '(prospecção + promoções). Amanhã o contador zera (data de Recife).',
        409, 'LIMITE_GLOBAL');
    }
    const statusWaha = await waha.status();
    if (!statusWaha.alcancavel || statusWaha.status !== 'WORKING' ||
        !statusWaha.numeroConfere) {
      throw new ErroAplicacao('Sessão do WhatsApp não está conectada no ' +
        'número esperado. Nada foi enviado.', 409);
    }
    const anexo = lista.anexoId ? estado().anexos[lista.anexoId] : null;
    const texto = garantirOpcaoSair(aplicarNome(lista.mensagem, ''));
    const resultados = [];
    let enviados = 0;
    for (const telefone of lista.numeros) {
      if (enviados >= limite.restantesHoje) {
        resultados.push({ telefone, resultado: 'limite_diario',
          motivo: 'limite de 15 envios de promoção do dia atingido' });
        break;
      }
      const chave = semNono(telefone);
      if ((envios ? await envios.estaEmOptout(telefone)
          : estado().optouts.includes(chave)) ||
          estado().contatos[chave]?.estado === 'saiu') {
        registrarHistorico(lista, telefone, 'pulado_sair',
          'respondeu SAIR antes: nunca mais recebe');
        resultados.push({ telefone, resultado: 'pulado_sair' });
        continue;
      }
      const conferencia = await waha.conferirWhatsApp(telefone);
      if (conferencia && !conferencia.existe) {
        registrarHistorico(lista, telefone, 'pulado_sem_whatsapp',
          'sem WhatsApp confirmado (com e sem nono dígito)');
        resultados.push({ telefone, resultado: 'pulado_sem_whatsapp' });
        continue;
      }
      // Reserva no limite global + item idempotente da fila ANTES de
      // enviar. Duplicado do dia/limite/opt-out: pula sem consumir.
      let itemFila = null;
      if (envios) {
        const reserva = await envios.reservar({
          origem: 'promocao', referenciaId: lista.id,
          referenciaNome: lista.nome, telefone,
        });
        if (!reserva.permitido) {
          const resultado = reserva.motivo === 'limite_global'
            ? 'limite_diario'
            : reserva.motivo === 'fora_da_janela' ? 'fora_da_janela'
            : reserva.motivo === 'optout' ? 'pulado_sair'
            : reserva.motivo === 'duplicado_hoje' ? 'pulado_duplicado'
            : 'pulado';
          registrarHistorico(lista, telefone, resultado,
            reserva.detalhe || reserva.motivo);
          resultados.push({ telefone, resultado,
            motivo: reserva.detalhe || reserva.motivo });
          // Limite do dia ou janela que fechou no meio do lote: para
          // aqui em vez de registrar pulo para cada número restante.
          if (resultado === 'limite_diario' ||
              resultado === 'fora_da_janela') break;
          continue;
        }
        itemFila = reserva.item;
        await envios.transicionar(itemFila.id, 'enviando');
      }
      try {
        await waha.enviarMensagem(telefone, texto, conferencia?.chatId, anexo);
      } catch (e) {
        // Erro sério (inclui anexo recusado): registra, para o lote,
        // libera a reserva e NÃO consome o limite do dia.
        if (envios && itemFila) {
          await envios.transicionar(itemFila.id, 'falhou', e.message)
            .catch(() => {});
        }
        registrarHistorico(lista, telefone, 'erro_envio', e.message);
        resultados.push({ telefone, resultado: 'erro_envio', motivo: e.message });
        repositorio.salvar();
        break;
      }
      if (envios && itemFila) {
        await envios.transicionar(itemFila.id, 'aceito');
        await envios.transicionar(itemFila.id, 'marcado',
          'histórico de promoção registrado');
      }
      enviados++;
      registrarHistorico(lista, telefone, 'enviado',
        anexo ? `com anexo "${anexo.nome}"` : null);
      // Entra na resposta automática igual à prospecção (decisão acima),
      // sem reabrir conversa já encaminhada nem de quem pediu SAIR.
      const existente = estado().contatos[chave];
      if (!existente || existente.estado === 'aguardando_resposta') {
        estado().contatos[chave] = {
          ...(existente || {}), telefone, lojaId: existente?.lojaId ?? null,
          nome: existente?.nome || `Promoção: ${lista.nome}`,
          estado: 'aguardando_resposta',
          protocolo: existente?.protocolo || null,
          primeiraResposta: existente?.primeiraResposta || null,
          detalhes: existente?.detalhes || null,
          chatId: conferencia?.chatId || existente?.chatId || null,
          prospeccaoEm: agoraISO(), atualizadoEm: agoraISO(),
        };
      }
      repositorio.salvar();
      resultados.push({ telefone, resultado: 'enviado' });
      const faltamNumeros = lista.numeros.indexOf(telefone) < lista.numeros.length - 1;
      if (faltamNumeros && enviados < limite.restantesHoje) {
        const min = Number(config.intervaloMinSegundos ?? 60);
        const max = Math.max(min, Number(config.intervaloMaxSegundos ?? 120));
        await dormir(Math.round((min + aleatorio() * (max - min)) * 1000));
      }
    }
    repositorio.salvar();
    const depois = await limiteHoje();
    return { ok: true, enviados, resultados: resultados.map(r => ({
        telefone: formatarTelefone(r.telefone), resultado: r.resultado,
        motivo: r.motivo || null })),
      limite: depois,
      aviso: `Promoção "${lista.nome}": ${enviados} envio(s) agora. ` +
        `Hoje (global): ${depois.enviadosHoje} de ${LIMITE_PROMOCOES_DIA} ` +
        `(${depois.restantesHoje} restante(s); prospecção ` +
        `${depois.prospeccaoHoje ?? 0} + promoções ${depois.promocoesHoje ?? depois.enviadosHoje}).` };
  }

  return { dadosPromocoes, criarLista, editarLista, excluirLista,
    executarLista, limiteHoje, guardarAnexo, limparAnexosOrfaos };
}

module.exports = { criarServicoPromocoes };
