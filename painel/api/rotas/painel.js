// Controller de painel (resumo, janela, fila, histórico, alertas, funil e ações) (Etapa 3, 25/12/2026): rotas finas que
// traduzem HTTP <-> DTO e chamam os serviços existentes. Nenhuma
// regra de negócio mora aqui; rota, método e comportamento são os
// mesmos de quando tudo vivia em server.js. Retorna true quando
// tratou a rota; undefined deixa o próximo controller tentar.
'use strict';

async function tratar(ctx, req, res, url, rota, metodo, ip) {
  const { config, repositorio, painel, resposta, envios, alertas, saude, dto, json, erroJson, lerCorpo, auditar } = ctx;
  if (metodo === 'GET' && rota === '/api/saude') {
    return json(res, 200, await saude.verificar());
  }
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
  if (metodo === 'GET' && rota === '/api/alertas') {
    return json(res, 200, { ...alertas.estado(),
      historico: await repositorio.listarAlertas().catch(() => []) });
  }
  if (metodo === 'POST' && rota === '/api/alertas/testar') {
    const r = await alertas.testar();
    await auditar(req, 'alerta_teste', r.enviado ? 'sucesso' : 'falha',
      r.aviso);
    return json(res, r.enviado ? 200 : 409, { ok: r.enviado, ...r });
  }
  if (metodo === 'GET' && rota === '/api/fila-envios') {
    return json(res, 200, await envios.listarFilaSaida(100));
  }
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
  if (metodo === 'POST' && rota === '/api/campanha/retomar') {
    const r = envios.retomarCampanha();
    await auditar(req, 'campanha_retomar', 'sucesso',
      'retomada manual após pausa automática por SAIR');
    return json(res, 200, r);
  }

  if (metodo === 'POST' && rota.startsWith('/api/acoes/')) {
    const comando = dto.comandoDTO(
      rota.slice('/api/acoes/'.length), await lerCorpo(req));
    if (!comando) return erroJson(res, 404, 'Ação não encontrada.', 'ROTA_NAO_ENCONTRADA');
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
