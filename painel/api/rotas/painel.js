// Controller de painel (resumo, janela, fila, histórico, alertas, funil e ações) (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
// Para que serve: as rotas logadas do dia a dia do painel —
// saúde, auditoria, resumo, janela de envio, fila das lojas,
// histórico, resposta automática, alertas, fila de envios (com
// resolução de item incerto), opt-outs, funil de protocolos,
// configuração/retomada de campanha e os comandos /api/acoes/*
// (interruptores, modo, testar fluxo, executar agora, reenviar
// encaminhamento). Quem chama: o server.js, só depois do portão
// de sessão + cabeçalho x-painel nos POST (trava CSRF); a tela
// (painel/web/js/) é quem pede cada rota. O que ele chama: os
// serviços painel/envios/alertas/saude/resposta, o repositório
// (auditoria) e os DTOs, todos vindos prontos no ctx. Aqui só se
// traduz HTTP <-> serviço e se audita a ação; a regra mora nos
// serviços (lib/services/).
'use strict';

// tratar(ctx, req, res, url, rota, metodo, ip)
// Recebe: o ctx (serviços e ajudantes do server.js), o pedido e a
// resposta HTTP, a URL já lida, a rota, o método e o IP.
// Devolve: true quando respondeu alguma rota daqui (via
// json/erroJson); undefined quando a rota é de outro controller
// logado (sessão, mensagem, promoções), para o próximo tentar.
// Exemplo: GET /api/resumo responde o resumo que a aba Início
// mostra; POST /api/acoes/executar dispara a execução agora e
// devolve o aviso do serviço para a tela mostrar.
async function tratar(ctx, req, res, url, rota, metodo, ip) {
  const { config, repositorio, painel, resposta, envios, alertas, saude, dto, json, erroJson, lerCorpo, auditar } = ctx;
  // Saúde detalhada é logada (mostra estado da operação); a
  // pública e sem dado é o /healthz do server.js, para o Docker.
  if (metodo === 'GET' && rota === '/api/saude') {
    return json(res, 200, await saude.verificar());
  }
  // Auditoria sai pelo DTO de saída (lista branca de campos) e
  // limitada aos 100 eventos mais recentes: a tela não precisa
  // do histórico inteiro e a resposta fica leve.
  if (metodo === 'GET' && rota === '/api/auditoria') {
    const eventos = await repositorio.listarAuditoria(100);
    return json(res, 200, { eventos: eventos.map(dto.auditoriaSaidaDTO) });
  }
  if (metodo === 'GET' && rota === '/api/resumo') {
    return json(res, 200, await painel.resumo());
  }
  // Janela de envio configurável (dias + horas, America/Recife).
  if (metodo === 'GET' && rota === '/api/janela-envio') {
    return json(res, 200, painel.dadosJanelaEnvio());
  }
  // Salvar a janela é auditado com a descrição nova (dias/horas):
  // é a regra que decide quando envio real pode sair, então fica
  // registrado o que mudou, não só que mudou.
  if (metodo === 'POST' && rota === '/api/janela-envio') {
    const janela = dto.janelaEnvioDTO(await lerCorpo(req));
    const r = painel.salvarJanelaEnvio(janela);
    await auditar(req, 'janela_envio_salvar', 'sucesso',
      r.janelaEnvio.descricao);
    return json(res, 200, r);
  }
  if (metodo === 'GET' && rota === '/api/fila') {
    return json(res, 200, await painel.fila());
  }
  // O histórico junta execuções (serviço) com os 50 eventos de
  // auditoria mais recentes numa resposta só, para a aba montar
  // a tela sem dois pedidos.
  if (metodo === 'GET' && rota === '/api/historico') {
    const historico = await painel.historico();
    historico.auditoria = (await repositorio.listarAuditoria(50))
      .map(dto.auditoriaSaidaDTO);
    return json(res, 200, historico);
  }
  if (metodo === 'GET' && rota === '/api/resposta-automatica') {
    return json(res, 200, painel.dadosRespostaAutomatica());
  }
  if (metodo === 'POST' && rota === '/api/resposta-automatica') {
    const r = painel.salvarRespostaAutomatica(
      dto.respostaAutomaticaDTO(await lerCorpo(req)));
    await auditar(req, 'resposta_automatica_salvar', 'sucesso');
    return json(res, 200, r);
  }
  // Fase 1/2/3 logadas: alertas, fila, opt-outs, funil, campanha.
  // Se o histórico de alertas falhar, a tela ainda mostra o
  // estado atual (catch devolve lista vazia): alerta é aviso,
  // não pode derrubar a aba inteira.
  if (metodo === 'GET' && rota === '/api/alertas') {
    return json(res, 200, { ...alertas.estado(),
      historico: await repositorio.listarAlertas().catch(() => []) });
  }
  // Teste de alerta que não enviou responde 409 (conflito com o
  // estado/configuração), não 200 fingindo sucesso: a tela mostra
  // o aviso do porquê e a auditoria guarda o mesmo aviso.
  if (metodo === 'POST' && rota === '/api/alertas/testar') {
    const r = await alertas.testar();
    await auditar(req, 'alerta_teste', r.enviado ? 'sucesso' : 'falha',
      r.aviso);
    return json(res, r.enviado ? 200 : 409, { ok: r.enviado, ...r });
  }
  if (metodo === 'GET' && rota === '/api/fila-envios') {
    return json(res, 200, await envios.listarFilaSaida(100));
  }
  // Item "incerto" é envio que pode ter saído sem confirmação:
  // só a dona resolve, conferindo de verdade — repetir sozinho
  // poderia mandar a mensagem duas vezes para a loja. O id vem
  // na URL e a resolução no corpo, validada pelo DTO.
  const resolverMatch = /^\/api\/fila-envios\/([a-z0-9-]+)\/resolver$/
    .exec(rota);
  if (metodo === 'POST' && resolverMatch) {
    const dados = dto.resolverIncertoDTO(await lerCorpo(req));
    const r = await envios.resolverIncerto(resolverMatch[1], dados.resolucao);
    await auditar(req, 'fila_resolver_incerto', 'sucesso',
      `${resolverMatch[1]}: ${dados.resolucao}`);
    return json(res, 200, r);
  }
  if (metodo === 'GET' && rota === '/api/optouts') {
    return json(res, 200, await envios.listarOptoutsSaida());
  }
  if (metodo === 'GET' && rota === '/api/funil') {
    return json(res, 200, await envios.funil());
  }
  // Marcar protocolo no funil registra quem marcou (usuária do
  // painel vinda da configuração, nunca do corpo do pedido):
  // o corpo não pode fingir ser outra pessoa na auditoria.
  const funilMatch = /^\/api\/funil\/([A-Za-z0-9-]+)\/marcar$/.exec(rota);
  if (metodo === 'POST' && funilMatch) {
    const dados = dto.marcarProtocoloDTO(await lerCorpo(req));
    const r = await envios.marcarProtocolo(
      funilMatch[1], dados.campo, config.painelUsuario);
    await auditar(req, 'funil_marcar', 'sucesso',
      `${funilMatch[1]} como ${dados.campo}`);
    return json(res, 200, r);
  }
  if (metodo === 'POST' && rota === '/api/configuracao-campanha') {
    const r = envios.salvarConfiguracaoCampanha(
      dto.configuracaoCampanhaDTO(await lerCorpo(req)));
    await auditar(req, 'configuracao_campanha', 'sucesso', r.aviso);
    return json(res, 200, r);
  }
  // Retomar é manual de propósito: a campanha pausa sozinha
  // quando chega SAIR demais, e só volta quando a dona olha e
  // manda retomar — nunca por tempo decorrido.
  if (metodo === 'POST' && rota === '/api/campanha/retomar') {
    const r = envios.retomarCampanha();
    await auditar(req, 'campanha_retomar', 'sucesso',
      'retomada manual após pausa automática por SAIR');
    return json(res, 200, r);
  }

  // Comandos da tela: o nome da ação vem no fim da URL e o
  // comandoDTO valida ação + corpo juntos; ação desconhecida
  // devolve null e aqui vira 404, sem tocar em serviço nenhum.
  if (metodo === 'POST' && rota.startsWith('/api/acoes/')) {
    const comando = dto.comandoDTO(
      rota.slice('/api/acoes/'.length), await lerCorpo(req));
    if (!comando) return erroJson(res, 404, 'Ação não encontrada.', 'ROTA_NAO_ENCONTRADA');
    // Testar fluxo e executar agora auditam sucesso E falha e
    // relançam o erro: quem monta a resposta de erro no envelope
    // { erro, codigo } é o server.js, num lugar só.
    if (comando.acao === 'testar-fluxo') {
      try {
        const r = await painel.testarFluxo(comando);
        await auditar(req, 'teste_fluxo', 'sucesso', 'teste de fluxo enviado');
        return json(res, 200, r);
      } catch (e) {
        await auditar(req, 'teste_fluxo', 'falha', e.message);
        throw e;
      }
    }
    if (comando.acao === 'executar') {
      try {
        const r = await painel.executarAgora();
        await auditar(req, 'executar_agora', 'sucesso', r.aviso);
        return json(res, 200, r);
      } catch (e) {
        await auditar(req, 'executar_agora', 'falha', e.message);
        throw e;
      }
    }
    // Reenviar encaminhamento trata o erro aqui, sem relançar,
    // porque a mensagem precisa dizer o cuidado principal: o
    // aviso continua guardado no painel para nova tentativa —
    // nada se perde quando o reenvio falha.
    if (comando.acao === 'reenviar-encaminhamento') {
      try {
        const contato = await resposta.reenviarEncaminhamento(comando.protocolo);
        await auditar(req, 'reenviar_encaminhamento', 'sucesso',
          `protocolo ${contato.protocolo}`);
        return json(res, 200, { ok: true, protocolo: contato.protocolo,
          aviso: `Encaminhamento do protocolo ${contato.protocolo} ` +
            'reenviado para o número da CardGraf.' });
      } catch (e) {
        return erroJson(res, e.status || 502, e.message +
          ' O aviso continua guardado no painel para nova tentativa.',
          e.codigo || 'SERVICO_EXTERNO_INDISPONIVEL', e.campo || null);
      }
    }
    // O que sobra são os interruptores e o modo (envios reais,
    // agendamento, resposta automática, modo de execução): o
    // serviço aplica e a auditoria guarda o detalhe legível
    // (qual interruptor, ligado ou desligado).
    const r = painel.aplicarComando(comando);
    if (r) {
      const detalhe = comando.acao === 'modo' ? `modo ${comando.modo}`
        : ('ativo' in comando
          ? `${comando.acao} ${comando.ativo ? 'ligado' : 'desligado'}`
          : comando.acao);
      await auditar(req, 'comando_painel', 'sucesso', detalhe);
    }
    return json(res, 200, r);
  }
}

module.exports = { tratar };
