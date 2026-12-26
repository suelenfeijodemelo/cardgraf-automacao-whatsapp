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
// --- Guia de estudo (Lote 2, services) ---
// Para que serve: listas de promoção — criar/editar/excluir e enviar
// a campanha com as MESMAS travas da prospecção, sem afrouxar nenhuma.
// Quem chama: rotas/promocoes.js (logada) e servico-painel.js (limite
// no resumo; guardar/limpar anexo da mensagem, dono da tabela).
// O que ele chama: cliente-waha.js (conferir/enviar), servico-envios.js
// (reserva no limite global e fila idempotente), repositório (listas,
// histórico, anexos, contatos) e domain/* (telefone, janela, textos).
// Diferente da prospecção, quem envia aqui é o próprio painel, em
// lote com pausa — por isso a pausa mora neste serviço (dormir).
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

// criarServicoPromocoes({ config, repositorio, waha, resposta,
// envios }, { dormir, aleatorio })
// Recebe: as peças prontas e, opcional, como dormir/sortear a pausa
// entre envios. Devolve as funções de lista/campanha/anexo do fim.
// Exemplo: server.js monta com o padrão (setTimeout e Math.random);
// o teste injeta dormir instantâneo para não esperar 60-120s por
// número — injeção aqui é o que torna a campanha testável.
function criarServicoPromocoes({ config, repositorio, waha, resposta, envios },
    { dormir = (ms) => new Promise(r => setTimeout(r, ms)),
      aleatorio = Math.random } = {}) {
  const estado = () => repositorio.estado;
  const cfg = () => estado().config;
  const agora = () => config.relogioTeste
    ? new Date(config.relogioTeste) : new Date();

  // limiteHoje() — Recebe: nada. Devolve o uso global de hoje pelo
  // servico-envios (contador único). O caminho sem envios é só para
  // teste isolado antigo; em produção o serviço central sempre existe
  // e é ele quem manda — promoção não tem limite próprio separado.
  // Limite GLOBAL do dia (prospecção + promoções), do contador único.
  // Sem o serviço central (teste isolado antigo), cai no contador do
  // histórico de promoções — em produção o serviço sempre existe.
  async function limiteHoje() {
    if (envios) return envios.usoHoje();
    return resumoLimiteDiario(estado().promocoesHistorico, hojeRecife(agora()));
  }

  const janelaAtual = () => janelaEfetiva(cfg().janelaEnvio);

  // dadosPromocoes() — Recebe: nada. Devolve listas (com dados do
  // anexo, sem conteúdo), janela, limite do dia, histórico recente e
  // total de opt-outs. Exemplo: abrir a aba Promoções.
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

  // guardarAnexo(anexo) — Recebe o anexo validado (ou null). Devolve
  // o id gravado no estado/banco. Exemplo: criar lista com imagem e
  // salvar anexo da mensagem de prospecção usam o mesmo guarda.
  // Id aleatório: nome de arquivo repetido não sobrescreve o outro.
  function guardarAnexo(anexo) {
    if (!anexo) return null;
    const id = 'anexo-' + crypto.randomBytes(8).toString('hex');
    estado().anexos[id] = { id, ...anexo, criadoEm: agoraISO() };
    return id;
  }
  // limparAnexosOrfaos() — Recebe: nada, devolve nada. Apaga anexo
  // que nenhuma lista nem a mensagem de prospecção referencia mais.
  // Exemplo: editar lista trocando o anexo chama isto. Sem a limpeza,
  // base64 velho ficaria no banco para sempre ocupando espaço.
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

  // avisoNumeros(dto) — uso interno. Recebe o DTO da lista e devolve
  // o resumo 'x válido(s) · y duplicado(s) · inválidos: ...' que a
  // tela mostra ao salvar. Exemplo: colar números repetidos avisa o
  // que foi ignorado em vez de sumir em silêncio. A deduplicação em
  // si (ignorando nono dígito) acontece no DTO, antes daqui.
  function avisoNumeros(dto) {
    const partes = [`${dto.numeros.length} número(s) válido(s)`];
    if (dto.duplicados) partes.push(`${dto.duplicados} duplicado(s) ignorado(s)`);
    if (dto.invalidos.length) {
      partes.push(`inválidos ignorados: ${dto.invalidos.join(', ')}`);
    }
    return partes.join(' · ') + '.';
  }

  // criarLista(dto) — Recebe nome/mensagem/números/anexo validados,
  // grava a lista, salva e devolve { ok, lista, aviso }. Exemplo:
  // nova lista na aba Promoções. Criar não envia nada: enviar é
  // executarLista, com todas as travas conferidas na hora.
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

  // buscarLista(id) — uso interno. Recebe o id e devolve a lista ou
  // lança 404 nomeado. Exemplo: editar/excluir/executar começam aqui,
  // para id errado falhar igual em todo lugar.
  function buscarLista(id) {
    const lista = estado().listasPromocao.find(l => l.id === id);
    if (!lista) throw new ErroAplicacao('Lista de promoção não encontrada.', 404);
    return lista;
  }

  // editarLista(id, dto) — Recebe id e DTO validado, troca nome/
  // mensagem/números, trata o anexo (novo substitui; removerAnexo
  // limpa; nenhum dos dois mantém), limpa órfãos, salva e devolve
  // { ok, lista, aviso }. Exemplo: corrigir a mensagem da lista.
  // Histórico de envios não é tocado: editar a lista não reescreve
  // o que já saiu.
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

  // excluirLista(id) — Recebe o id, remove a lista, limpa anexo
  // órfão, salva e devolve { ok, aviso }. O histórico continua:
  // excluir a lista não apaga a prova do que foi enviado.
  function excluirLista(id) {
    const lista = buscarLista(id);
    estado().listasPromocao =
      estado().listasPromocao.filter(l => l.id !== id);
    limparAnexosOrfaos();
    repositorio.salvar();
    return { ok: true, aviso: `Lista "${lista.nome}" excluída. ` +
      'O histórico de envios dela continua no painel.' };
  }

  // registrarHistorico(lista, telefone, resultado, motivo) — uso
  // interno. Grava o desfecho de cada número (enviado, pulado, erro)
  // com data de Recife, guardando as últimas 1000 linhas. Exemplo:
  // cada volta do lote registra antes de seguir. É esse histórico
  // que a aba mostra e que alimenta a contagem do funil.
  function registrarHistorico(lista, telefone, resultado, motivo) {
    estado().promocoesHistorico.unshift({
      registradaEm: agoraISO(), listaId: lista.id, listaNome: lista.nome,
      telefone, resultado, motivo: motivo || null,
      dataRecife: hojeRecife(agora()),
    });
    estado().promocoesHistorico = estado().promocoesHistorico.slice(0, 1000);
  }

  // executarLista(id) — a campanha em si.
  // Recebe: id da lista. Devolve { ok, enviados, resultados, limite,
  // aviso } com o desfecho número a número (telefone formatado).
  // Exemplo: botão Enviar da lista, logada e com confirmação na tela.
  // Travas ANTES do lote (qualquer uma barra tudo, com motivo):
  // interruptor ligado, sem pausa manual, dentro da janela, sem
  // pausa automática por SAIR, limite global com restante e sessão
  // WORKING no número esperado. Conferir tudo antes evita começar
  // um lote que já nasceu condenado.
  // Dentro do lote, número a número: quem pediu SAIR e quem não tem
  // WhatsApp (com/sem nono dígito) é pulado sem consumir limite; a
  // reserva no servico-envios vem ANTES de enviar (duplicado do dia,
  // opt-out e limite pulam sem consumir; limite/janela fechando no
  // meio param o lote em vez de registrar pulo para todos); erro de
  // envio libera a reserva, registra e PARA o lote — erro sério pode
  // ser bloqueio do número, insistir piora. Sucesso anda a fila
  // aceito -> marcado, registra histórico, entra na resposta
  // automática (sem reabrir conversa encaminhada nem de quem saiu),
  // salva e só então dorme a pausa sorteada de 60-120s, se ainda
  // houver número e limite. A frase SAIR é garantida no texto uma
  // única vez, antes do lote (garantirOpcaoSair).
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

// Só a fábrica é exportada; limite puro mora em domain/promocoes.
module.exports = { criarServicoPromocoes };
