// CardGraf SG — serviço da resposta automática (camada de aplicação).
//
// Orquestra a conversa com a loja que respondeu: quem DECIDE a próxima
// ação é lib/domain/conversa.js (regra pura); este serviço executa o efeito —
// enviar pelo WAHA, salvar no repositório, marcar na gestão — na ordem
// segura: registra e salva antes de enviar, aviso de encaminhamento
// guardado até o WhatsApp aceitar (reenvio pelo Histórico se falhar).
//
// Pedido da Suelen em 20/12/2026: primeira resposta recebe "aguarde um
// momento" com as perguntas (pedido, de onde é, arte pronta — sem
// mencionar cálculo de entrega); detalhes geram protocolo sequencial e
// são encaminhados com o WhatsApp do cliente ao número da CardGraf.
// --- Guia de estudo (Lote 2, services) ---
// Para que serve: conduzir a conversa de quem respondeu — aguarde com
// as perguntas (ou menu), protocolo e encaminhamento ao número da
// CardGraf — e registrar SAIR no opt-out central.
// Quem chama: rotas/webhook.js (mensagem do WAHA, com token),
// servico-painel.js (registrar contatos da execução, pendências,
// reenvio, contato de teste, número efetivo) e o resumo/histórico.
// O que ele chama: domain/conversa.js (DECIDE a próxima ação, regra
// pura), domain/telefones.js (@lid/nono dígito/máscara),
// domain/textos.js, cliente-waha.js (enviar/resolver @lid),
// cliente-gestao.js (marcar a loja), servico-envios.js (opt-out e
// pausa por SAIR), servico-alertas.js (aviso de pendência) e o
// repositório. Decisão separada de efeito: aqui executa e salva.
'use strict';

const { ErroAplicacao } = require('../http/erros');
const { logInfo, logErro } = require('../http/log');
const { semNono, telefoneValido, formatarTelefone,
  mascararIdentificador, telefoneDeIdentificador,
  telefoneDosCamposAlternativos } = require('../domain/telefones');
const { agoraISO, hojeRecife } = require('../domain/datas');
const { MENSAGEM_RESPOSTA_PADRAO, MENSAGEM_MENU_PADRAO, ROTULOS_MENU,
  MENSAGEM_DETALHES_APOS_MENU, aplicarNome,
  montarAvisoEncaminhamento } = require('../domain/textos');
const { motivoParaIgnorarRemetente, decidirProximaAcao, ehSair,
  interpretarOpcaoMenu, formatarProtocolo } = require('../domain/conversa');

// criarServicoRespostaAutomatica({ config, repositorio, waha,
// gestao, envios, alertas }) — Recebe as peças prontas e devolve as
// funções listadas no fim. Exemplo: server.js monta depois de envios
// e alertas, antes de promoções e painel, que recebem este pronto.
function criarServicoRespostaAutomatica(
    { config, repositorio, waha, gestao, envios, alertas }) {
  const estado = () => repositorio.estado;

  // numeroEncaminhamentoEfetivo() — Recebe: nada. Devolve o número
  // para onde o aviso vai: o salvo no painel, senão o do .env, senão
  // null. Exemplo: tela mostra o efetivo e o encaminhamento usa o
  // mesmo — uma fonte só, sem tela dizer uma coisa e envio outra.
  function numeroEncaminhamentoEfetivo() {
    return telefoneValido(estado().config.numeroEncaminhamento) ||
      telefoneValido(config.encaminhamentoNumero);
  }

  // registrarResposta(tipo, contato, detalhe) — uso interno. Grava
  // a linha do Histórico (tipo, nome, telefone formatado, protocolo,
  // detalhe cortado em 1000), guardando as últimas 200. Exemplo:
  // primeira resposta, SAIR, encaminhado e falha deixam rastro aqui.
  // É registro da operação para a dona conferir, não a conversa crua.
  function registrarResposta(tipo, contato, detalhe) {
    estado().respostas.unshift({
      registradaEm: agoraISO(), tipo,
      nome: contato?.nome || null,
      telefone: contato?.telefone ? formatarTelefone(contato.telefone) : null,
      protocolo: contato?.protocolo || null,
      detalhe: detalhe ? String(detalhe).slice(0, 1000) : null,
    });
    estado().respostas = estado().respostas.slice(0, 200);
  }

  // registrarContatosDaExecucao(execucao)
  // Recebe: a execução registrada pelo workflow. Devolve nada; quem
  // foi enviado_e_marcado vira contato aguardando_resposta.
  // Exemplo: registrarExecucao chama a cada lote. Simulação não
  // registra ninguém (não houve envio) e contato já existente não é
  // sobrescrito — conversa em andamento não volta ao começo.
  // Quem recebeu prospecção de verdade entra na máquina de estados.
  function registrarContatosDaExecucao(execucao) {
    if (execucao.simulacao) return;
    for (const r of execucao.resultados) {
      if (r.resultado !== 'enviado_e_marcado') continue;
      const telefone = r.telefoneDigitos || telefoneValido(r.telefone);
      const chave = semNono(telefone);
      if (telefone && !estado().contatos[chave]) {
        estado().contatos[chave] = {
          telefone, lojaId: r.id ?? null,
          nome: r.nome || null, estado: 'aguardando_resposta', protocolo: null,
          primeiraResposta: null, detalhes: null, prospeccaoEm: agoraISO(),
          atualizadoEm: agoraISO(),
        };
      }
    }
  }

  // buscarLojaProspectada(chave) — uso interno. Recebe a chave sem
  // nono dígito e devolve a loja marcada 'Mensagem enviada' na
  // gestão, ou null. Exemplo: prospecção saiu pelo notebook, sem
  // execução aqui, e a loja responde: ela ainda entra no fluxo.
  // Gestão fora do ar devolve null (catch): sem prova de prospecção,
  // não responde — melhor calar que responder a quem não recebeu.
  // Fallback: loja marcada "Mensagem enviada" no sistema de gestão
  // (ex.: prospecção enviada pelo notebook) também entra, mesmo sem
  // execução registrada aqui.
  async function buscarLojaProspectada(chave) {
    try {
      const lojas = await gestao.listarLojas(
        { tipo: 'WhatsApp', status: 'Mensagem enviada' });
      return lojas.find(l => semNono(telefoneValido(l.telefone)) === chave) || null;
    } catch { return null; }
  }

  // marcarLojaGestao(contato, status, observacao) — uso interno.
  // Recebe o contato e o novo status/observação e marca na gestão,
  // preservando a observação antiga e carimbando a data. Devolve
  // nada. Exemplo: respondeu, saiu, encaminhado com protocolo.
  // Melhor-esforço de propósito (catch vazio): a conversa com a loja
  // não pode travar porque a gestão piscou; o painel guarda o estado.
  async function marcarLojaGestao(contato, status, observacao) {
    if (!contato.lojaId) return;
    try {
      const lojas = await gestao.listarLojas({});
      const loja = lojas.find(l => String(l.id) === String(contato.lojaId));
      const obs = [String(loja?.observacoes || '').trim(),
        `${observacao} em ${hojeRecife()} (resposta automática WAHA/painel).`]
        .filter(Boolean).join('\n');
      await gestao.atualizarLoja(contato.lojaId, { status, observacoes: obs });
    } catch { /* marcação é melhor-esforço: a conversa não pode travar por ela */ }
  }

  // ignorarMensagem(motivo, de) — uso interno. Registra no log o
  // motivo com o remetente MASCARADO (sem conteúdo) e devolve
  // { ignorado: motivo } para o webhook. Exemplo: grupo, status,
  // mensagem própria. Silêncio foi o que escondeu o erro do @lid:
  // ignorar pode, sumir sem rastro não.
  // Toda mensagem ignorada deixa rastro no log (motivo + remetente
  // mascarado), sem gravar o conteúdo — silêncio foi o que escondeu o
  // erro do @lid em 20/12/2026.
  function ignorarMensagem(motivo, de) {
    logInfo('resposta-automatica', `mensagem ignorada: ${motivo}` +
      (de ? ` (remetente ${mascararIdentificador(de)})` : ''));
    return { ignorado: motivo };
  }

  // processarMensagemRecebida(mensagem) — o coração do serviço.
  // Recebe: a mensagem já convertida pelo DTO do webhook (remetente,
  // texto, id, se é própria). Devolve { ok, acao, ... } ou
  // { ignorado: motivo }. Exemplo: loja responde e recebe o aguarde;
  // manda os detalhes e ganha protocolo com encaminhamento.
  // Ordem segura: anti-loop (própria/grupo/status/canal) e mensagem
  // repetida saem antes de tudo; o telefone real é resolvido do
  // @c.us, dos campos alternativos ou da Lids API (@lid é identidade
  // oculta, não é telefone — erro real de 20/12/2026); SAIR é tratado
  // ANTES da trava de resposta desligada, porque sair vale sempre;
  // só então confere se a resposta está ligada e se a pessoa recebeu
  // prospecção (contato conhecido ou loja marcada na gestão).
  // Quem decide a ação é decidirProximaAcao (domain); aqui cada ação
  // salva o estado ANTES de enviar pelo WAHA, para um reinício no
  // meio não responder duas vezes nem perder o protocolo. Responder
  // vai para o mesmo identificador de onde veio (@lid ou @c.us).
  // Recebe a mensagem já convertida pelo DTO do webhook.
  async function processarMensagemRecebida(mensagem) {
    const de = mensagem.de;
    // Anti-loop: próprio número, grupos, status e canais nunca entram.
    if (mensagem.propria) return ignorarMensagem('mensagem própria', de);
    const motivoRemetente = motivoParaIgnorarRemetente(de);
    if (motivoRemetente) return ignorarMensagem(motivoRemetente, de);
    const ehLid = de.endsWith('@lid');
    const idMensagem = mensagem.id;
    if (idMensagem && estado().mensagensProcessadas.includes(idMensagem)) {
      return ignorarMensagem('mensagem já processada', de);
    }
    // Resolve o telefone real: direto do @c.us, dos campos alternativos
    // do payload ou da Lids API do WAHA. Se não resolver, ainda tenta
    // casar pelo @lid/chatId guardado quando a prospecção/teste saiu.
    let telefone = ehLid
      ? (telefoneDosCamposAlternativos(mensagem.bruto) ||
         await waha.resolverLidParaTelefone(de))
      : telefoneDeIdentificador(de);
    const chave = telefone ? semNono(telefone) : '';
    if (chave && chave === semNono(config.numeroEsperado)) {
      return ignorarMensagem('número da automação', de);
    }

    let contato = chave ? estado().contatos[chave] : null;
    if (!contato && ehLid) {
      contato = Object.values(estado().contatos)
        .find(c => c.lid === de || c.chatId === de) || null;
      if (contato && !telefone) telefone = contato.telefone || '';
    }
    // SAIR vale sempre, mesmo com a resposta automática desligada e
    // mesmo de quem só recebeu promoção: entra no opt-out e nunca mais
    // recebe prospecção nem promoção.
    if (ehSair(mensagem.texto)) {
      const chaveSair = chave ||
        (contato ? semNono(contato.telefone) : '');
      if (!chaveSair) {
        return ignorarMensagem('SAIR de remetente sem telefone resolvido', de);
      }
      // Opt-out CENTRAL único (fase 1): tabela única valendo para
      // prospecção E promoções, venha o SAIR de qualquer conversa.
      if (envios) {
        await envios.registrarOptout(
          contato?.telefone || telefone, 'resposta_automatica',
          'respondeu SAIR');
      } else if (!estado().optouts.includes(chaveSair)) {
        estado().optouts.push(chaveSair);
      }
      if (contato) {
        contato.estado = 'saiu';
        contato.atualizadoEm = agoraISO();
        registrarResposta('saiu', contato, mensagem.texto);
      }
      if (idMensagem) {
        estado().mensagensProcessadas.push(idMensagem);
        estado().mensagensProcessadas =
          estado().mensagensProcessadas.slice(-500);
      }
      repositorio.salvar();
      // Pausa automática se a reação negativa passar do limite.
      if (envios) await envios.avaliarPausaPorSair().catch(() => {});
      if (contato) {
        await marcarLojaGestao(contato, 'Sem interesse', 'Respondeu SAIR');
      }
      return { ok: true, acao: 'saiu' };
    }
    if (!estado().config.respostaAutomaticaAtiva) {
      return ignorarMensagem('resposta automática desligada', de);
    }
    if (!contato) {
      if (!telefone) {
        // Sem telefone e sem contato conhecido pelo @lid: não dá para
        // saber se recebeu prospecção. Não marca como processada, para
        // uma próxima mensagem ainda poder entrar.
        return ignorarMensagem('remetente @lid sem telefone resolvido', de);
      }
      const loja = await buscarLojaProspectada(chave);
      if (!loja) {
        if (idMensagem) {
          estado().mensagensProcessadas.push(idMensagem);
          estado().mensagensProcessadas =
            estado().mensagensProcessadas.slice(-500);
          repositorio.salvar();
        }
        return ignorarMensagem('contato não recebeu prospecção', de);
      }
      contato = estado().contatos[chave] = {
        telefone, lojaId: loja.id, nome: loja.nome,
        estado: 'aguardando_resposta', protocolo: null,
        primeiraResposta: null, detalhes: null,
        prospeccaoEm: null, atualizadoEm: agoraISO(),
      };
    }
    if (ehLid) contato.lid = de;
    // Responder para o mesmo identificador de onde a mensagem veio
    // (@lid ou @c.us), como recomenda a documentação do WAHA.
    contato.chatIdResposta = de;
    if (idMensagem) {
      estado().mensagensProcessadas.push(idMensagem);
      estado().mensagensProcessadas = estado().mensagensProcessadas.slice(-500);
    }
    const texto = mensagem.texto;
    contato.atualizadoEm = agoraISO();

    const acao = decidirProximaAcao(contato.estado, texto, {
      menuAtivo: !!estado().config.menuNumeradoAtivo,
      menuEtapa: contato.menuEtapa || null,
    });
    if (acao === 'sair') {
      if (envios) await envios.registrarOptout(
        contato.telefone || telefone, 'resposta_automatica',
        'respondeu SAIR').catch(() => {});
      contato.estado = 'saiu';
      registrarResposta('saiu', contato, texto);
      repositorio.salvar();
      await marcarLojaGestao(contato, 'Sem interesse', 'Respondeu SAIR');
      return { ok: true, acao: 'saiu' };
    }

    // Ação 'menu': primeira resposta com menu numerado ligado recebe
    // as opções e fica aguardando a escolha (menuEtapa). Salva antes
    // de enviar e marca 'Respondeu' na gestão, igual ao fluxo normal.
    if (acao === 'menu') {
      contato.primeiraResposta = texto.slice(0, 1000);
      contato.estado = 'aguardando_detalhes';
      contato.menuEtapa = 'aguardando_opcao';
      const textoMenu = aplicarNome(
        estado().config.menuNumeradoTexto || MENSAGEM_MENU_PADRAO,
        contato.nome);
      registrarResposta('menu_enviado', contato, texto);
      repositorio.salvar();
      await waha.enviarTexto(telefone, textoMenu, contato.chatIdResposta);
      await marcarLojaGestao(contato, 'Respondeu', 'Respondeu à prospecção');
      return { ok: true, acao: 'aguardando_opcao_menu' };
    }

    // Ação 'menu_opcao': o número escolhido vira o 'pedido' registrado
    // (com o rótulo, para o encaminhamento fazer sentido) e a conversa
    // pede os detalhes — daí em diante é o mesmo caminho do fluxo comum.
    if (acao === 'menu_opcao') {
      const opcao = interpretarOpcaoMenu(texto);
      contato.primeiraResposta =
        `Opção ${opcao} do menu: ${ROTULOS_MENU[opcao]}`;
      contato.menuEtapa = 'aguardando_detalhes';
      registrarResposta('menu_opcao', contato, contato.primeiraResposta);
      repositorio.salvar();
      await waha.enviarTexto(telefone, MENSAGEM_DETALHES_APOS_MENU,
        contato.chatIdResposta);
      return { ok: true, acao: 'aguardando_detalhes', opcaoMenu: opcao };
    }

    // Ação 'primeira_resposta': guarda a resposta (cortada em 1000),
    // muda para aguardando_detalhes, salva e só então manda o aguarde
    // com as perguntas. Se o envio falhar, o estado já está salvo e a
    // próxima mensagem da loja continua do lugar certo.
    if (acao === 'primeira_resposta') {
      contato.primeiraResposta = texto.slice(0, 1000);
      contato.estado = 'aguardando_detalhes';
      const textoResposta = aplicarNome(
        estado().config.mensagemRespostaAutomatica || MENSAGEM_RESPOSTA_PADRAO,
        contato.nome);
      registrarResposta('primeira_resposta', contato, texto);
      repositorio.salvar();
      await waha.enviarTexto(telefone, textoResposta, contato.chatIdResposta);
      await marcarLojaGestao(contato, 'Respondeu', 'Respondeu à prospecção');
      return { ok: true, acao: 'aguardando_detalhes' };
    }

    // Ação 'encaminhar': detalhes geram protocolo sequencial (uma vez
    // só por contato) e o aviso é MONTADO E GUARDADO antes de tentar
    // enviar. Se o WAHA recusar, o aviso fica pendente para reenvio
    // pelo Histórico e sai alerta por e-mail — nada se perde (erro
    // real de 20/12/2026). Destino igual ao próprio número da sessão
    // não encaminha para si mesmo: fica só no painel, registrado.
    if (acao === 'encaminhar') {
      contato.detalhes = texto.slice(0, 2000);
      if (!contato.protocolo) {
        contato.protocolo = formatarProtocolo(estado().proximoProtocolo++);
      }
      contato.estado = 'encaminhado';
      contato.menuEtapa = null;
      const destino = numeroEncaminhamentoEfetivo();
      // Quando a sessão passar a ser o próprio número da CardGraf,
      // encaminhar para si mesmo não faz sentido: fica só no painel
      // (ou configure número alternativo para voltar a avisar).
      const destinoEhProprio =
        destino && semNono(destino) === semNono(config.numeroEsperado);
      const aviso = montarAvisoEncaminhamento(contato, telefone);
      // O aviso fica guardado até o WhatsApp aceitar o envio: se o
      // encaminhamento falhar (erro real de 20/12/2026 23:59, HTTP
      // 500), nada se perde — Histórico registra e oferece reenvio.
      contato.avisoEncaminhamento = aviso;
      contato.encaminhamentoPendente = true;
      contato.erroEncaminhamento = null;
      registrarResposta('encaminhado', contato,
        (!destino || destinoEhProprio)
          ? `Sem encaminhamento por WhatsApp (${destinoEhProprio ? 'destino é o próprio número da sessão' : 'número de encaminhamento não configurado'}); ver no painel. ${aviso}`
          : aviso);
      repositorio.salvar();
      let encaminhadoPorWhatsApp = false;
      let erroEncaminhamento = null;
      if (destino && !destinoEhProprio) {
        try {
          await waha.enviarTexto(destino, aviso);
          contato.encaminhamentoPendente = false;
          encaminhadoPorWhatsApp = true;
          repositorio.salvar();
        } catch (e) {
          erroEncaminhamento = e.message;
          contato.erroEncaminhamento = e.message;
          registrarResposta('encaminhamento_falhou', contato,
            `Falha ao encaminhar para o número da CardGraf: ${e.message} ` +
            `O aviso do protocolo ${contato.protocolo} ficou guardado — ` +
            'use "Reenviar encaminhamento" na aba Histórico.');
          repositorio.salvar();
          logErro('resposta-automatica',
            `encaminhamento do protocolo ${contato.protocolo} falhou e ` +
            `ficou pendente para reenvio: ${e.message}`);
          if (alertas) await alertas.notificar('encaminhamento_pendente',
            `O encaminhamento do protocolo ${contato.protocolo} falhou ` +
            'e ficou guardado no painel para reenvio (aba Histórico).')
            .catch(() => {});
        }
      }
      await marcarLojaGestao(contato, 'Respondeu',
        `Encaminhado ao atendimento, protocolo ${contato.protocolo}`);
      return { ok: true, acao: 'encaminhado', protocolo: contato.protocolo,
        encaminhadoPorWhatsApp,
        encaminhamentoPendente: !!contato.encaminhamentoPendente,
        ...(erroEncaminhamento ? { erroEncaminhamento } : {}) };
    }

    // encaminhado/saiu: quem atende agora é humano.
    repositorio.salvar();
    return ignorarMensagem(`contato já está em ${contato.estado}`, de);
  }

  // encaminhamentosPendentes() — Recebe: nada. Devolve os avisos
  // guardados esperando reenvio (protocolo, nome, telefone, erro),
  // sem o texto do aviso. Exemplo: Histórico, resumo e saúde usam
  // para mostrar/cobrar a pendência sem expor a conversa.
  // Avisos ainda não aceitos pelo WhatsApp (falha ou destino não
  // configurado na hora), guardados para reenvio pelo painel.
  function encaminhamentosPendentes() {
    return Object.values(estado().contatos)
      .filter(c => c.encaminhamentoPendente && c.avisoEncaminhamento)
      .map(c => ({
        protocolo: c.protocolo, nome: c.nome || null,
        telefone: c.telefone ? formatarTelefone(c.telefone) : null,
        erro: c.erroEncaminhamento || null, atualizadoEm: c.atualizadoEm,
      }));
  }

  // reenviarEncaminhamento(protocolo)
  // Recebe: o protocolo pendente. Devolve o contato já reenviado ou
  // lança erro nomeado (sem pendência, sem destino, destino é a
  // própria sessão). Exemplo: botão Reenviar no Histórico, depois de
  // resolver o chatId. Se falhar de novo, o erro novo é gravado e o
  // aviso continua guardado — tentar de novo nunca apaga a pendência.
  async function reenviarEncaminhamento(protocolo) {
    const contato = Object.values(estado().contatos)
      .find(c => c.protocolo === protocolo && c.encaminhamentoPendente &&
        c.avisoEncaminhamento);
    if (!contato) {
      throw new ErroAplicacao(
        'Nenhum encaminhamento pendente com esse protocolo.', 409);
    }
    const destino = numeroEncaminhamentoEfetivo();
    if (!destino) {
      throw new ErroAplicacao('Configure o número de encaminhamento na ' +
        'aba Mensagem antes de reenviar.', 409);
    }
    if (semNono(destino) === semNono(config.numeroEsperado)) {
      throw new ErroAplicacao('O número de encaminhamento é o próprio ' +
        'número da sessão. Configure um número alternativo na aba ' +
        'Mensagem antes de reenviar.', 409);
    }
    try {
      await waha.enviarTexto(destino, contato.avisoEncaminhamento);
    } catch (e) {
      contato.erroEncaminhamento = e.message;
      contato.atualizadoEm = agoraISO();
      registrarResposta('encaminhamento_falhou', contato,
        `Reenvio do protocolo ${contato.protocolo} falhou de novo: ` +
        `${e.message} O aviso continua guardado para nova tentativa.`);
      repositorio.salvar();
      throw e;
    }
    contato.encaminhamentoPendente = false;
    contato.erroEncaminhamento = null;
    contato.atualizadoEm = agoraISO();
    registrarResposta('encaminhamento_reenviado', contato,
      `Aviso do protocolo ${contato.protocolo} reenviado para o número da CardGraf.`);
    repositorio.salvar();
    return contato;
  }

  // registrarContatoTeste(telefone, chatId)
  // Recebe: telefone do teste e o chatId resolvido. Devolve o contato
  // criado como aguardando_resposta, marcado teste:true. Exemplo:
  // testarFluxo registra para a resposta do celular percorrer o fluxo
  // real; o teste:true tira esse contato das contas do funil. O
  // chatId/@lid guardado é o que permite casar a resposta que voltar
  // como @lid sem telefone resolvido.
  // Registra o contato do "Testar fluxo" como aguardando resposta, para
  // o retorno dele percorrer exatamente o fluxo real.
  function registrarContatoTeste(telefone, chatId) {
    const contato = estado().contatos[semNono(telefone)] = {
      telefone, lojaId: null, nome: 'Teste do painel', teste: true,
      chatId: chatId || null,
      lid: String(chatId || '').endsWith('@lid') ? chatId : null,
      estado: 'aguardando_resposta', protocolo: null,
      primeiraResposta: null, detalhes: null,
      prospeccaoEm: agoraISO(), atualizadoEm: agoraISO(),
    };
    registrarResposta('teste_iniciado', contato,
      'Mensagem de prospecção de teste enviada pelo painel. Aguardando a resposta desse celular.');
    repositorio.salvar();
    return contato;
  }

  return {
    numeroEncaminhamentoEfetivo, registrarResposta,
    registrarContatosDaExecucao, processarMensagemRecebida,
    encaminhamentosPendentes, reenviarEncaminhamento, registrarContatoTeste,
  };
}

// Só a fábrica é exportada; a máquina de estados mora no domain.
module.exports = { criarServicoRespostaAutomatica };
