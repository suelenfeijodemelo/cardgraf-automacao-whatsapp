// CardGraf SG — repositório de dados do painel no PostgreSQL (decisão
// da Suelen em 21/12/2026: banco de dados de verdade, não arquivo).
//
// O painel continua trabalhando com o mesmo objeto `estado` em memória
// (config, contatos, respostas, execuções, sessões...), mas quem guarda
// é o banco, em tabelas de verdade (ver painel/api/migrations/):
// - carregarEstado(): monta o objeto a partir das tabelas na subida.
// - salvarEstado(estado): grava o retrato inteiro numa transação só —
//   ou entra tudo, ou não entra nada. As tabelas são consultáveis por
//   SQL (histórico, protocolos, contatos), não um JSON escondido.
// - importarEstadoJson(estado): migração única e idempotente do
//   estado.json antigo da VPS para o banco, sem perder histórico.
// - limparOperacionais(): manutenção interna sem botão nem rota;
//   apaga só os dados operacionais, preservando configuração,
//   sessões, importações e a estrutura/migrations.
'use strict';

const { aplicarMigrations } = require('./migrations');

const CHAVE_IMPORTACAO_JSON = 'estado-json-v1';

function isoOuNull(valor) {
  if (!valor) return null;
  const data = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data.toISOString();
}

class RepositorioPostgres {
  constructor(pool, { log = console } = {}) {
    this.pool = pool;
    this.log = log;
    // Fila de gravações: salvarEstado pode ser chamado várias vezes
    // seguidas; as gravações rodam em ordem, uma de cada vez.
    this.fila = Promise.resolve();
  }

  async preparar() {
    await aplicarMigrations(this.pool, { log: this.log });
  }

  // Devolve o objeto estado montado das tabelas, ou null se o banco
  // ainda está vazio (primeira subida, sem importação).
  async carregarEstado() {
    const config = await this.pool.query('SELECT chave, valor FROM configuracao');
    const contatos = await this.pool.query('SELECT * FROM contatos');
    const respostas = await this.pool.query(
      'SELECT * FROM respostas ORDER BY registrada_em DESC, id DESC LIMIT 200');
    const execucoes = await this.pool.query(
      'SELECT dados FROM execucoes ORDER BY registrada_em DESC LIMIT 200');
    const mensagens = await this.pool.query(
      'SELECT id_mensagem FROM mensagens_processadas ORDER BY processada_em DESC LIMIT 500');
    const sessoes = await this.pool.query('SELECT * FROM sessoes WHERE expira_em > now()');
    const sequencia = await this.pool.query(
      "SELECT valor FROM sequencias WHERE nome = 'protocolo'");
    const anexos = await this.pool.query('SELECT * FROM anexos');
    const listas = await this.pool.query(
      'SELECT * FROM listas_promocao ORDER BY criada_em ASC');
    const promocoes = await this.pool.query(
      'SELECT * FROM promocoes_historico ORDER BY registrada_em DESC, id DESC LIMIT 500');
    const optouts = await this.pool.query('SELECT chave FROM optouts');

    if (!config.rows.length && !contatos.rows.length && !execucoes.rows.length) {
      return null;
    }
    const estado = {
      config: {},
      execucoes: execucoes.rows.map((r) => r.dados),
      contatos: {},
      respostas: respostas.rows.map((r) => ({
        registradaEm: isoOuNull(r.registrada_em),
        tipo: r.tipo,
        nome: r.nome,
        telefone: r.telefone,
        protocolo: r.protocolo,
        detalhe: r.detalhe,
      })),
      proximoProtocolo: sequencia.rows.length ? Number(sequencia.rows[0].valor) : 1,
      mensagensProcessadas: mensagens.rows.map((r) => r.id_mensagem).reverse(),
      sessoes: {},
      anexos: {},
      listasPromocao: listas.rows.map((l) => ({
        id: l.id, nome: l.nome, mensagem: l.mensagem,
        numeros: Array.isArray(l.numeros) ? l.numeros : [],
        anexoId: l.anexo_id || null,
        criadaEm: isoOuNull(l.criada_em),
        atualizadaEm: isoOuNull(l.atualizada_em),
      })),
      promocoesHistorico: promocoes.rows.map((h) => ({
        registradaEm: isoOuNull(h.registrada_em),
        listaId: h.lista_id, listaNome: h.lista_nome,
        telefone: h.telefone, resultado: h.resultado, motivo: h.motivo,
        dataRecife: h.data_recife instanceof Date
          ? h.data_recife.toISOString().slice(0, 10)
          : String(h.data_recife || '').slice(0, 10),
      })),
      optouts: optouts.rows.map((o) => o.chave),
    };
    for (const a of anexos.rows) {
      estado.anexos[a.id] = {
        id: a.id, nome: a.nome, tipoMime: a.tipo_mime,
        tipo: a.tipo_mime === 'application/pdf' ? 'pdf' : 'imagem',
        tamanho: Number(a.tamanho),
        // Compatibilidade: anexo antigo ainda pode ter base64 no
        // banco; o adaptador migra para arquivo na subida e preenche
        // base64 a partir do volume quando a coluna já está vazia.
        base64: a.conteudo_base64 || '',
        arquivo: a.caminho_arquivo || null,
        sha256: a.sha256 || null,
        criadoEm: isoOuNull(a.criado_em),
      };
    }
    for (const linha of config.rows) estado.config[linha.chave] = linha.valor;
    for (const c of contatos.rows) {
      estado.contatos[c.chave] = {
        telefone: c.telefone,
        chatIdResposta: c.chat_id_resposta || undefined,
        lid: c.lid || undefined,
        chatId: c.chat_id || undefined,
        lojaId: c.loja_id,
        nome: c.nome,
        estado: c.estado,
        protocolo: c.protocolo,
        primeiraResposta: c.primeira_resposta,
        detalhes: c.detalhes,
        teste: !!c.teste,
        prospeccaoEm: isoOuNull(c.prospeccao_em),
        encaminhamentoPendente: !!c.encaminhamento_pendente,
        avisoEncaminhamento: c.aviso_encaminhamento || undefined,
        erroEncaminhamento: c.erro_encaminhamento || undefined,
        menuEtapa: c.menu_etapa || undefined,
        atualizadoEm: isoOuNull(c.atualizado_em),
      };
    }
    for (const s of sessoes.rows) {
      estado.sessoes[s.token_hash] = {
        criadaEm: isoOuNull(s.criada_em),
        expiraEm: isoOuNull(s.expira_em),
      };
    }
    return estado;
  }

  // Fila única de escrita: salvar e limpar rodam em ordem, um de cada
  // vez. Sem isso, um salvarEstado atrasado (retrato antigo) poderia
  // ressuscitar dados logo depois da limpeza do banco.
  enfileirar(operacao, rotulo) {
    this.fila = this.fila
      .then(operacao)
      .catch((erro) => {
        this.log.error(`[banco] falha ao ${rotulo}: ${erro.message}`);
        throw erro;
      });
    // Evita rejeição não tratada quando ninguém aguarda a promessa;
    // quem aguarda continua vendo o erro.
    this.fila.catch(() => {});
    return this.fila;
  }

  // Grava o retrato do estado numa transação. Chamadas seguidas entram
  // na fila; quem precisa de certeza (ex.: protocolo gerado) aguarda a
  // promessa devolvida.
  salvarEstado(estado) {
    const retrato = JSON.parse(JSON.stringify(estado));
    return this.enfileirar(() => this.gravarRetrato(retrato), 'salvar estado');
  }

  // Limpeza dos dados operacionais (manutenção interna, sem rota;
  // backup conferido antes na camada do adaptador): DELETE nas tabelas
  // operacionais e protocolo de volta ao início, numa transação só.
  // NUNCA toca configuracao, sessoes, importacoes, anexos,
  // listas_promocao, optouts nem schema_migrations
  // — configuração/interruptores, login, estrutura e histórico de
  // importação sobrevivem. Devolve as contagens apagadas para o log. Nomes de tabela são fixos do código, nunca de entrada.
  limparOperacionais() {
    return this.enfileirar(async () => {
      const cliente = await this.pool.connect();
      try {
        await cliente.query('BEGIN');
        const contagens = {};
        for (const [tabela, chave] of [
          ['contatos', 'contatos'],
          ['respostas', 'respostas'],
          ['execucoes', 'execucoes'],
          ['mensagens_processadas', 'mensagensProcessadas'],
          ['promocoes_historico', 'promocoesHistorico'],
        ]) {
          const r = await cliente.query(`DELETE FROM ${tabela}`);
          contagens[chave] = r.rowCount ?? 0;
        }
        await cliente.query(
          `INSERT INTO sequencias (nome, valor) VALUES ('protocolo', 1)
           ON CONFLICT (nome) DO UPDATE SET valor = 1`);
        await cliente.query('COMMIT');
        return contagens;
      } catch (erro) {
        await cliente.query('ROLLBACK').catch(() => {});
        throw erro;
      } finally {
        cliente.release();
      }
    }, 'limpar dados operacionais');
  }

  async gravarRetrato(estado) {
    const cliente = await this.pool.connect();
    try {
      await cliente.query('BEGIN');

      for (const [chave, valor] of Object.entries(estado.config || {})) {
        await cliente.query(
          `INSERT INTO configuracao (chave, valor, atualizado_em)
           VALUES ($1, $2::jsonb, now())
           ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = now()`,
          [chave, JSON.stringify(valor ?? null)]);
      }

      const chavesContatos = Object.keys(estado.contatos || {});
      for (const [chave, c] of Object.entries(estado.contatos || {})) {
        await cliente.query(
          `INSERT INTO contatos (chave, telefone, chat_id_resposta, lid, chat_id,
             loja_id, nome, estado, protocolo, primeira_resposta, detalhes, teste,
             prospeccao_em, encaminhamento_pendente, aviso_encaminhamento,
             erro_encaminhamento, menu_etapa, atualizado_em)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, COALESCE($18, now()))
           ON CONFLICT (chave) DO UPDATE SET
             telefone = EXCLUDED.telefone, chat_id_resposta = EXCLUDED.chat_id_resposta,
             lid = EXCLUDED.lid, chat_id = EXCLUDED.chat_id, loja_id = EXCLUDED.loja_id,
             nome = EXCLUDED.nome, estado = EXCLUDED.estado, protocolo = EXCLUDED.protocolo,
             primeira_resposta = EXCLUDED.primeira_resposta, detalhes = EXCLUDED.detalhes,
             teste = EXCLUDED.teste, prospeccao_em = EXCLUDED.prospeccao_em,
             encaminhamento_pendente = EXCLUDED.encaminhamento_pendente,
             aviso_encaminhamento = EXCLUDED.aviso_encaminhamento,
             erro_encaminhamento = EXCLUDED.erro_encaminhamento,
             menu_etapa = EXCLUDED.menu_etapa,
             atualizado_em = EXCLUDED.atualizado_em`,
          [chave, c.telefone || '', c.chatIdResposta || null, c.lid || null,
           c.chatId || null, c.lojaId ?? null, c.nome || null, c.estado || 'aguardando_resposta',
           c.protocolo || null, c.primeiraResposta || null, c.detalhes || null, !!c.teste,
           isoOuNull(c.prospeccaoEm), !!c.encaminhamentoPendente,
           c.avisoEncaminhamento || null, c.erroEncaminhamento || null,
           c.menuEtapa || null, isoOuNull(c.atualizadoEm)]);
      }
      if (chavesContatos.length) {
        const lugares = chavesContatos.map((_, i) => `$${i + 1}`).join(',');
        await cliente.query(
          `DELETE FROM contatos WHERE chave NOT IN (${lugares})`, chavesContatos);
      } else {
        await cliente.query('DELETE FROM contatos');
      }

      // Histórico de respostas: retrato pequeno (até 200), regravado
      // inteiro na ordem cronológica para o id acompanhar a ordem.
      await cliente.query('DELETE FROM respostas');
      for (const r of [...(estado.respostas || [])].reverse()) {
        await cliente.query(
          `INSERT INTO respostas (tipo, nome, telefone, protocolo, detalhe, registrada_em)
           VALUES ($1,$2,$3,$4,$5, COALESCE($6, now()))`,
          [r.tipo || 'registro', r.nome || null, r.telefone || null,
           r.protocolo || null, r.detalhe || null, isoOuNull(r.registradaEm)]);
      }

      const idsExecucoes = [];
      for (const e of estado.execucoes || []) {
        if (!e || !e.id) continue;
        idsExecucoes.push(String(e.id));
        await cliente.query(
          `INSERT INTO execucoes (id, origem, simulacao, ok, enviadas, dados, registrada_em)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb, COALESCE($7, now()))
           ON CONFLICT (id) DO UPDATE SET origem = EXCLUDED.origem,
             simulacao = EXCLUDED.simulacao, ok = EXCLUDED.ok,
             enviadas = EXCLUDED.enviadas, dados = EXCLUDED.dados,
             registrada_em = EXCLUDED.registrada_em`,
          [String(e.id), e.origem || null, !!e.simulacao, e.ok !== false,
           Number(e.enviadas || 0), JSON.stringify(e), isoOuNull(e.registradaEm)]);
      }
      if (idsExecucoes.length) {
        const lugares = idsExecucoes.map((_, i) => `$${i + 1}`).join(',');
        await cliente.query(
          `DELETE FROM execucoes WHERE id NOT IN (${lugares})`, idsExecucoes);
      } else {
        await cliente.query('DELETE FROM execucoes');
      }

      // Carimbo crescente por posição: sem isso, mensagens gravadas
      // no mesmo milissegundo voltam em ordem qualquer do banco e a
      // anti-duplicação perde a ordem (teste instável no pg-mem).
      const baseMensagens = Date.now();
      const listaMensagens = estado.mensagensProcessadas || [];
      for (let i = 0; i < listaMensagens.length; i++) {
        await cliente.query(
          `INSERT INTO mensagens_processadas (id_mensagem, processada_em)
           VALUES ($1, $2)
           ON CONFLICT (id_mensagem) DO UPDATE
             SET processada_em = EXCLUDED.processada_em`,
          [String(listaMensagens[i]),
           new Date(baseMensagens + i).toISOString()]);
      }
      await cliente.query(
        `DELETE FROM mensagens_processadas WHERE id_mensagem NOT IN
           (SELECT id_mensagem FROM mensagens_processadas
            ORDER BY processada_em DESC LIMIT 500)`);

      await cliente.query('DELETE FROM sessoes');
      for (const [hash, s] of Object.entries(estado.sessoes || {})) {
        await cliente.query(
          'INSERT INTO sessoes (token_hash, criada_em, expira_em) VALUES ($1,$2,$3)',
          [hash, isoOuNull(s.criadaEm) || new Date().toISOString(),
           isoOuNull(s.expiraEm) || new Date().toISOString()]);
      }

      await cliente.query(
        `INSERT INTO sequencias (nome, valor) VALUES ('protocolo', $1)
         ON CONFLICT (nome) DO UPDATE SET valor = EXCLUDED.valor`,
        [Number(estado.proximoProtocolo || 1)]);

      // Anexos (imagem/PDF): metadados no banco, arquivo no volume
      // (migration 003). Com arquivo gravado, a coluna base64 fica
      // vazia; sem arquivo (transição), o base64 continua guardado
      // para a próxima subida migrar — nunca perde o anexo.
      const idsAnexos = [];
      for (const anexo of Object.values(estado.anexos || {})) {
        if (!anexo || !anexo.id) continue;
        idsAnexos.push(String(anexo.id));
        await cliente.query(
          `INSERT INTO anexos (id, nome, tipo_mime, tamanho, conteudo_base64,
             caminho_arquivo, sha256, criado_em)
           VALUES ($1,$2,$3,$4,$5,$6,$7, COALESCE($8, now()))
           ON CONFLICT (id) DO UPDATE SET nome = EXCLUDED.nome,
             tipo_mime = EXCLUDED.tipo_mime, tamanho = EXCLUDED.tamanho,
             conteudo_base64 = EXCLUDED.conteudo_base64,
             caminho_arquivo = EXCLUDED.caminho_arquivo,
             sha256 = EXCLUDED.sha256`,
          [String(anexo.id), anexo.nome || 'anexo',
           anexo.tipoMime || 'application/octet-stream',
           Number(anexo.tamanho || 0),
           anexo.arquivo ? null : String(anexo.base64 || ''),
           anexo.arquivo || null, anexo.sha256 || null,
           isoOuNull(anexo.criadoEm)]);
      }
      // Listas de promoção (antes de apagar anexo órfão, por causa da FK).
      const idsListas = [];
      for (const lista of estado.listasPromocao || []) {
        if (!lista || !lista.id) continue;
        idsListas.push(String(lista.id));
        await cliente.query(
          `INSERT INTO listas_promocao (id, nome, mensagem, numeros, anexo_id, criada_em, atualizada_em)
           VALUES ($1,$2,$3,$4::jsonb,$5, COALESCE($6, now()), COALESCE($7, now()))
           ON CONFLICT (id) DO UPDATE SET nome = EXCLUDED.nome,
             mensagem = EXCLUDED.mensagem, numeros = EXCLUDED.numeros,
             anexo_id = EXCLUDED.anexo_id, atualizada_em = EXCLUDED.atualizada_em`,
          [String(lista.id), lista.nome || '', lista.mensagem || '',
           JSON.stringify(Array.isArray(lista.numeros) ? lista.numeros : []),
           lista.anexoId && idsAnexos.includes(String(lista.anexoId))
             ? String(lista.anexoId) : null,
           isoOuNull(lista.criadaEm), isoOuNull(lista.atualizadaEm)]);
      }
      if (idsListas.length) {
        const lugares = idsListas.map((_, i) => `$${i + 1}`).join(',');
        await cliente.query(
          `DELETE FROM listas_promocao WHERE id NOT IN (${lugares})`, idsListas);
      } else {
        await cliente.query('DELETE FROM listas_promocao');
      }
      if (idsAnexos.length) {
        const lugares = idsAnexos.map((_, i) => `$${i + 1}`).join(',');
        await cliente.query(
          `DELETE FROM anexos WHERE id NOT IN (${lugares})`, idsAnexos);
      } else {
        await cliente.query('DELETE FROM anexos');
      }

      // Histórico de promoções: retrato regravado em ordem cronológica.
      await cliente.query('DELETE FROM promocoes_historico');
      for (const h of [...(estado.promocoesHistorico || [])].reverse()) {
        await cliente.query(
          `INSERT INTO promocoes_historico
             (lista_id, lista_nome, telefone, resultado, motivo, data_recife, registrada_em)
           VALUES ($1,$2,$3,$4,$5,$6, COALESCE($7, now()))`,
          [h.listaId || null, h.listaNome || null, h.telefone || null,
           h.resultado || 'registro', h.motivo || null,
           h.dataRecife || new Date().toISOString().slice(0, 10),
           isoOuNull(h.registradaEm)]);
      }

      // Opt-outs (respondeu SAIR): nunca apagar por retrato vazio de
      // versão antiga do painel — só acrescenta os que o estado traz.
      for (const chave of estado.optouts || []) {
        await cliente.query(
          `INSERT INTO optouts (chave, telefone) VALUES ($1,$2)
           ON CONFLICT (chave) DO NOTHING`,
          [String(chave), String(chave)]);
      }

      await cliente.query('COMMIT');
    } catch (erro) {
      await cliente.query('ROLLBACK').catch(() => {});
      throw erro;
    } finally {
      cliente.release();
    }
  }

  // Migração única do estado.json antigo. Idempotente: se já importou
  // (ou se o banco já tem dados), não faz nada. Devolve true se importou.
  async importarEstadoJson(estadoAntigo) {
    const ja = await this.pool.query(
      'SELECT chave FROM importacoes WHERE chave = $1', [CHAVE_IMPORTACAO_JSON]);
    if (ja.rows.length) return false;
    const existente = await this.carregarEstado();
    if (existente) {
      await this.pool.query(
        'INSERT INTO importacoes (chave, detalhe) VALUES ($1,$2) ON CONFLICT DO NOTHING',
        [CHAVE_IMPORTACAO_JSON, 'banco já tinha dados; estado.json ignorado']);
      return false;
    }
    await this.gravarRetrato(estadoAntigo);
    await this.pool.query(
      'INSERT INTO importacoes (chave, detalhe) VALUES ($1,$2) ON CONFLICT DO NOTHING',
      [CHAVE_IMPORTACAO_JSON, 'estado.json importado na primeira subida com banco']);
    this.log.log('[banco] estado.json antigo importado para o PostgreSQL.');
    return true;
  }

  // Auditoria (migration 003): registro append-only, fora do retrato
  // de estado — salvarEstado nunca apaga nem regrava auditoria.
  // Retenção simples: mantém os 5000 eventos mais recentes.
  async registrarAuditoria(evento) {
    await this.pool.query(
      `INSERT INTO auditoria (ator, acao, resultado, detalhe, ip)
       VALUES ($1,$2,$3,$4,$5)`,
      [evento.ator || null, String(evento.acao || 'evento').slice(0, 80),
       String(evento.resultado || 'ok').slice(0, 40),
       evento.detalhe ? String(evento.detalhe).slice(0, 500) : null,
       evento.ip ? String(evento.ip).slice(0, 60) : null]);
    await this.pool.query(
      `DELETE FROM auditoria WHERE id NOT IN
         (SELECT id FROM auditoria ORDER BY registrada_em DESC, id DESC
          LIMIT 5000)`);
  }

  async listarAuditoria(limite = 100) {
    const { rows } = await this.pool.query(
      `SELECT registrada_em, ator, acao, resultado, detalhe
         FROM auditoria ORDER BY registrada_em DESC, id DESC LIMIT $1`,
      [Math.min(Math.max(Number(limite) || 100, 1), 500)]);
    return rows.map((r) => ({
      registradaEm: isoOuNull(r.registrada_em), ator: r.ator,
      acao: r.acao, resultado: r.resultado, detalhe: r.detalhe,
    }));
  }

  async saudeBanco() {
    try {
      await this.pool.query('SELECT 1');
      return { alcancavel: true, detalhe: 'PostgreSQL respondendo' };
    } catch {
      return { alcancavel: false, detalhe: 'PostgreSQL não respondeu' };
    }
  }


  // ---- Fase 1/2/3 (migration 004): limite global, fila idempotente,
  // opt-out central, alertas e funil. Tabelas próprias, fora do retrato
  // de estado: salvarEstado nunca apaga nem regrava estes dados.

  async usoLimiteDiario(dataRecife) {
    const { rows } = await this.pool.query(
      'SELECT prospeccao, promocoes FROM limite_diario_envios WHERE data_recife = $1',
      [dataRecife]);
    return rows.length
      ? { prospeccao: Number(rows[0].prospeccao), promocoes: Number(rows[0].promocoes) }
      : { prospeccao: 0, promocoes: 0 };
  }

  // Reserva ATÔMICA de 1 envio do limite global (15/dia somando
  // prospecção + promoções): linha do dia travada (FOR UPDATE) dentro
  // de transação — concorrência nunca estoura o teto. Devolve o
  // contador depois da reserva, ou null se o dia já está cheio.
  async reservarLimiteDiario(dataRecife, origem) {
    const coluna = origem === 'promocao' ? 'promocoes' : 'prospeccao';
    const cliente = await this.pool.connect();
    try {
      await cliente.query('BEGIN');
      await cliente.query(
        `INSERT INTO limite_diario_envios (data_recife) VALUES ($1)
         ON CONFLICT (data_recife) DO NOTHING`, [dataRecife]);
      const { rows } = await cliente.query(
        `SELECT prospeccao, promocoes FROM limite_diario_envios
          WHERE data_recife = $1 FOR UPDATE`, [dataRecife]);
      const atual = rows[0];
      if (Number(atual.prospeccao) + Number(atual.promocoes) >= 15) {
        await cliente.query('ROLLBACK');
        return null;
      }
      // Guarda no próprio UPDATE (além do FOR UPDATE): mesmo sob
      // concorrência, o teto de 15 nunca é ultrapassado.
      const r = await cliente.query(
        `UPDATE limite_diario_envios
            SET ${coluna} = ${coluna} + 1, atualizado_em = now()
          WHERE data_recife = $1 AND prospeccao + promocoes < 15
          RETURNING prospeccao, promocoes`, [dataRecife]);
      if (!r.rows.length) {
        await cliente.query('ROLLBACK');
        return null;
      }
      await cliente.query('COMMIT');
      return { prospeccao: Number(r.rows[0].prospeccao),
        promocoes: Number(r.rows[0].promocoes) };
    } catch (erro) {
      await cliente.query('ROLLBACK').catch(() => {});
      throw erro;
    } finally { cliente.release(); }
  }

  // Libera a reserva quando o envio NÃO foi aceito (WAHA recusou,
  // número pulado depois da reserva): pulado/erro não consome o dia.
  async liberarLimiteDiario(dataRecife, origem) {
    const coluna = origem === 'promocao' ? 'promocoes' : 'prospeccao';
    await this.pool.query(
      `UPDATE limite_diario_envios
          SET ${coluna} = GREATEST(${coluna} - 1, 0), atualizado_em = now()
        WHERE data_recife = $1`, [dataRecife]);
    return this.usoLimiteDiario(dataRecife);
  }

  // Opt-out central único: vale para prospecção E promoções, venha o
  // SAIR de qualquer conversa. Nunca apagado por limpeza/manutenção.
  async registrarOptoutCentral(chave, telefone, origem, motivo) {
    await this.pool.query(
      `INSERT INTO optouts (chave, telefone, origem, motivo)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (chave) DO UPDATE SET
         origem = COALESCE(optouts.origem, EXCLUDED.origem),
         motivo = COALESCE(optouts.motivo, EXCLUDED.motivo),
         atualizado_em = now()`,
      [String(chave), String(telefone || chave), origem || null, motivo || null]);
  }
  async consultarOptout(chave) {
    const { rows } = await this.pool.query(
      'SELECT chave, telefone, origem, motivo, registrada_em FROM optouts WHERE chave = $1',
      [String(chave)]);
    return rows.length ? {
      chave: rows[0].chave, telefone: rows[0].telefone,
      origem: rows[0].origem, motivo: rows[0].motivo,
      registradaEm: isoOuNull(rows[0].registrada_em),
    } : null;
  }
  async listarOptouts(limite = 100) {
    const { rows } = await this.pool.query(
      `SELECT chave, telefone, origem, motivo, registrada_em FROM optouts
        ORDER BY registrada_em DESC LIMIT $1`,
      [Math.min(Math.max(Number(limite) || 100, 1), 500)]);
    return rows.map((r) => ({ chave: r.chave, telefone: r.telefone,
      origem: r.origem, motivo: r.motivo,
      registradaEm: isoOuNull(r.registrada_em) }));
  }

  linhaFila(r) {
    if (!r) return null;
    return {
      id: r.id, chaveIdempotencia: r.chave_idempotencia, origem: r.origem,
      referenciaId: r.referencia_id, referenciaNome: r.referencia_nome,
      telefone: r.telefone, chaveTelefone: r.chave_telefone,
      dataRecife: r.data_recife instanceof Date
        ? r.data_recife.toISOString().slice(0, 10)
        : String(r.data_recife || '').slice(0, 10),
      estado: r.estado, motivo: r.motivo, tentativas: Number(r.tentativas),
      reservaAtiva: !!r.reserva_ativa,
      criadoEm: isoOuNull(r.criado_em), atualizadoEm: isoOuNull(r.atualizado_em),
      enviadoEm: isoOuNull(r.enviado_em), marcadoEm: isoOuNull(r.marcado_em),
    };
  }

  // Cria o item da fila; se a chave de idempotência já existe, devolve
  // o item existente com criado=false (quem chama decide: duplicado,
  // nova tentativa após falha, etc.). Nunca duplica envio.
  async criarItemFila(item) {
    const r = await this.pool.query(
      `INSERT INTO fila_envios (id, chave_idempotencia, origem,
         referencia_id, referencia_nome, telefone, chave_telefone,
         data_recife, estado, motivo, reserva_ativa)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (chave_idempotencia) DO NOTHING RETURNING *`,
      [item.id, item.chaveIdempotencia, item.origem,
       item.referenciaId ?? null, item.referenciaNome || null,
       item.telefone, item.chaveTelefone, item.dataRecife,
       item.estado || 'pendente', item.motivo || null, !!item.reservaAtiva]);
    // criado só se a linha devolvida é a que acabamos de inserir.
    if (r.rows.length && r.rows[0].id === item.id) {
      return { item: this.linhaFila(r.rows[0]), criado: true };
    }
    const existente = await this.buscarItemFilaPorChave(item.chaveIdempotencia);
    return { item: existente, criado: false };
  }
  async buscarItemFila(id) {
    const { rows } = await this.pool.query(
      'SELECT * FROM fila_envios WHERE id = $1', [String(id)]);
    return this.linhaFila(rows[0]);
  }
  async buscarItemFilaPorChave(chave) {
    const { rows } = await this.pool.query(
      'SELECT * FROM fila_envios WHERE chave_idempotencia = $1', [String(chave)]);
    return this.linhaFila(rows[0]);
  }
  async atualizarItemFila(id, campos) {
    const permitidos = {
      estado: 'estado', motivo: 'motivo', tentativas: 'tentativas',
      reservaAtiva: 'reserva_ativa', enviadoEm: 'enviado_em',
      marcadoEm: 'marcado_em',
    };
    const sets = []; const valores = [];
    for (const [campo, coluna] of Object.entries(permitidos)) {
      if (campos[campo] === undefined) continue;
      valores.push(campos[campo]);
      sets.push(`${coluna} = $${valores.length}`);
    }
    if (!sets.length) return this.buscarItemFila(id);
    valores.push(String(id));
    const r = await this.pool.query(
      `UPDATE fila_envios SET ${sets.join(', ')}, atualizado_em = now()
        WHERE id = $${valores.length} RETURNING *`, valores);
    return this.linhaFila(r.rows[0]);
  }
  async listarFila(limite = 100) {
    const { rows } = await this.pool.query(
      `SELECT * FROM fila_envios ORDER BY atualizado_em DESC, criado_em DESC
        LIMIT $1`, [Math.min(Math.max(Number(limite) || 100, 1), 500)]);
    return rows.map((r) => this.linhaFila(r));
  }
  // Reinício no meio do envio: item preso em 'enviando' vira 'incerto'
  // na subida — a mensagem pode ou não ter saído; NUNCA reenvia
  // sozinho, exige conferência/resolução no painel.
  async recuperarEnviandoPresos() {
    const r = await this.pool.query(
      `UPDATE fila_envios SET estado = 'incerto',
         motivo = 'painel reiniciou com o envio em andamento: confira antes de qualquer reenvio',
         atualizado_em = now()
       WHERE estado = 'enviando' RETURNING id`);
    return r.rows.length;
  }

  // Anti-spam de alerta: reivindica o direito de enviar 1 e-mail do
  // tipo agora (no máx. 1/hora/tipo, persistido). false = já houve
  // alerta recente deste tipo; o alerta continua no painel/auditoria.
  async reivindicarAlerta(tipo, intervaloMs = 3600000) {
    const cliente = await this.pool.connect();
    try {
      await cliente.query('BEGIN');
      await cliente.query(
        `INSERT INTO alertas_enviados (tipo) VALUES ($1)
         ON CONFLICT (tipo) DO NOTHING`, [tipo]);
      const { rows } = await cliente.query(
        'SELECT ultimo_envio_em FROM alertas_enviados WHERE tipo = $1 FOR UPDATE',
        [tipo]);
      const ultimo = rows[0]?.ultimo_envio_em
        ? new Date(rows[0].ultimo_envio_em).getTime() : 0;
      if (Date.now() - ultimo < intervaloMs) {
        await cliente.query('ROLLBACK');
        return false;
      }
      const corte = new Date(Date.now() - intervaloMs).toISOString();
      const r = await cliente.query(
        `UPDATE alertas_enviados SET ultimo_envio_em = now(),
           atualizado_em = now()
          WHERE tipo = $1
            AND (ultimo_envio_em IS NULL OR ultimo_envio_em <= $2)
          RETURNING tipo`, [tipo, corte]);
      if (!r.rows.length) {
        await cliente.query('ROLLBACK');
        return false;
      }
      await cliente.query('COMMIT');
      return true;
    } catch (erro) {
      await cliente.query('ROLLBACK').catch(() => {});
      throw erro;
    } finally { cliente.release(); }
  }
  async registrarResultadoAlerta(tipo, resultado, detalhe) {
    await this.pool.query(
      `INSERT INTO alertas_enviados (tipo, ultimo_resultado, detalhe)
       VALUES ($1,$2,$3)
       ON CONFLICT (tipo) DO UPDATE SET ultimo_resultado = EXCLUDED.ultimo_resultado,
         detalhe = EXCLUDED.detalhe, atualizado_em = now()`,
      [tipo, String(resultado).slice(0, 60),
       detalhe ? String(detalhe).slice(0, 500) : null]);
  }
  async listarAlertas() {
    const { rows } = await this.pool.query(
      'SELECT * FROM alertas_enviados ORDER BY atualizado_em DESC');
    return rows.map((r) => ({ tipo: r.tipo,
      ultimoEnvioEm: isoOuNull(r.ultimo_envio_em),
      ultimoResultado: r.ultimo_resultado, detalhe: r.detalhe,
      atualizadoEm: isoOuNull(r.atualizado_em) }));
  }

  // Funil: marcação manual protocolo -> orçamento/pedido (primeira
  // marcação vale; remarcar não muda a data original).
  async marcarProtocoloResultado(protocolo, campo, ator) {
    const coluna = campo === 'pedido' ? 'pedido_em' : 'orcamento_em';
    const r = await this.pool.query(
      `INSERT INTO protocolos_resultado (protocolo, ${coluna}, marcado_por)
       VALUES ($1, now(), $2)
       ON CONFLICT (protocolo) DO UPDATE SET
         ${coluna} = COALESCE(protocolos_resultado.${coluna}, now()),
         marcado_por = EXCLUDED.marcado_por, atualizado_em = now()
       RETURNING *`, [String(protocolo), ator || null]);
    const linha = r.rows[0];
    return { protocolo: linha.protocolo,
      orcamentoEm: isoOuNull(linha.orcamento_em),
      pedidoEm: isoOuNull(linha.pedido_em),
      marcadoPor: linha.marcado_por };
  }
  async listarProtocolosResultado() {
    const { rows } = await this.pool.query(
      'SELECT * FROM protocolos_resultado ORDER BY atualizado_em DESC');
    return rows.map((r) => ({ protocolo: r.protocolo,
      orcamentoEm: isoOuNull(r.orcamento_em),
      pedidoEm: isoOuNull(r.pedido_em), marcadoPor: r.marcado_por,
      atualizadoEm: isoOuNull(r.atualizado_em) }));
  }

  async fechar() {
    await this.fila.catch(() => {});
    if (this.pool.end) await this.pool.end();
  }
}

// Repositório em memória com a mesma interface, só para os testes
// automatizados rodarem sem um PostgreSQL de verdade. Em produção o
// painel exige DATABASE_URL (ver lib/http/configuracao.js / api/server.js).
class RepositorioMemoria {
  constructor() {
    this.estado = null; this.importado = false; this.auditoria = [];
    // Fase 1/2/3 em memória (mesma interface do PostgreSQL):
    this.limiteDiario = {}; this.filaEnvios = []; this.optoutsCentral = {};
    this.alertas = {}; this.protocolosResultado = {};
    this.cadeiaLimite = Promise.resolve();
  }
  async registrarAuditoria(evento) {
    this.auditoria.unshift({
      registradaEm: new Date().toISOString(), ator: evento.ator || null,
      acao: evento.acao, resultado: evento.resultado,
      detalhe: evento.detalhe || null,
    });
    this.auditoria = this.auditoria.slice(0, 5000);
  }
  async listarAuditoria(limite = 100) {
    return this.auditoria.slice(0, limite);
  }
  async saudeBanco() {
    return { alcancavel: true, detalhe: 'banco em memória (testes)' };
  }
  async preparar() {}
  async carregarEstado() {
    return this.estado ? JSON.parse(JSON.stringify(this.estado)) : null;
  }
  salvarEstado(estado) {
    this.estado = JSON.parse(JSON.stringify(estado));
    return Promise.resolve();
  }
  // Mesma regra da limpeza no PostgreSQL: apaga o operacional e volta o
  // protocolo ao início, preservando configuração e sessões.
  async limparOperacionais() {
    const e = this.estado || {};
    const contagens = {
      contatos: Object.keys(e.contatos || {}).length,
      respostas: (e.respostas || []).length,
      execucoes: (e.execucoes || []).length,
      mensagensProcessadas: (e.mensagensProcessadas || []).length,
      promocoesHistorico: (e.promocoesHistorico || []).length,
    };
    if (this.estado) {
      this.estado.contatos = {};
      this.estado.respostas = [];
      this.estado.execucoes = [];
      this.estado.mensagensProcessadas = [];
      this.estado.promocoesHistorico = [];
      this.estado.proximoProtocolo = 1;
    }
    return contagens;
  }
  async importarEstadoJson(estadoAntigo) {
    if (this.importado || this.estado) return false;
    this.importado = true;
    this.estado = JSON.parse(JSON.stringify(estadoAntigo));
    return true;
  }

  // ---- Fase 1/2/3 (memória, só testes): mesma semântica do banco.
  async usoLimiteDiario(dataRecife) {
    const c = this.limiteDiario[dataRecife] || { prospeccao: 0, promocoes: 0 };
    return { ...c };
  }
  reservarLimiteDiario(dataRecife, origem) {
    // Fila de promessas = trava: reservas concorrentes rodam em ordem.
    const operacao = async () => {
      const c = this.limiteDiario[dataRecife] ||
        (this.limiteDiario[dataRecife] = { prospeccao: 0, promocoes: 0 });
      if (c.prospeccao + c.promocoes >= 15) return null;
      c[origem === 'promocao' ? 'promocoes' : 'prospeccao']++;
      return { ...c };
    };
    this.cadeiaLimite = this.cadeiaLimite.then(operacao, operacao);
    return this.cadeiaLimite;
  }
  async liberarLimiteDiario(dataRecife, origem) {
    const c = this.limiteDiario[dataRecife];
    if (c) {
      const coluna = origem === 'promocao' ? 'promocoes' : 'prospeccao';
      c[coluna] = Math.max(0, c[coluna] - 1);
    }
    return this.usoLimiteDiario(dataRecife);
  }
  async registrarOptoutCentral(chave, telefone, origem, motivo) {
    const atual = this.optoutsCentral[chave];
    this.optoutsCentral[chave] = {
      chave, telefone: telefone || chave,
      origem: atual?.origem || origem || null,
      motivo: atual?.motivo || motivo || null,
      registradaEm: atual?.registradaEm || new Date().toISOString(),
    };
  }
  async consultarOptout(chave) {
    return this.optoutsCentral[chave] ? { ...this.optoutsCentral[chave] } : null;
  }
  async listarOptouts(limite = 100) {
    return Object.values(this.optoutsCentral)
      .sort((a, b) => String(b.registradaEm).localeCompare(String(a.registradaEm)))
      .slice(0, limite).map((o) => ({ ...o }));
  }
  async criarItemFila(item) {
    const existente = this.filaEnvios
      .find((i) => i.chaveIdempotencia === item.chaveIdempotencia);
    if (existente) return { item: { ...existente }, criado: false };
    const novo = {
      id: item.id, chaveIdempotencia: item.chaveIdempotencia,
      origem: item.origem, referenciaId: item.referenciaId ?? null,
      referenciaNome: item.referenciaNome || null, telefone: item.telefone,
      chaveTelefone: item.chaveTelefone, dataRecife: item.dataRecife,
      estado: item.estado || 'pendente', motivo: item.motivo || null,
      tentativas: 1, reservaAtiva: !!item.reservaAtiva,
      criadoEm: new Date().toISOString(),
      atualizadoEm: new Date().toISOString(),
      enviadoEm: null, marcadoEm: null,
    };
    this.filaEnvios.push(novo);
    return { item: { ...novo }, criado: true };
  }
  async buscarItemFila(id) {
    const i = this.filaEnvios.find((x) => x.id === String(id));
    return i ? { ...i } : null;
  }
  async buscarItemFilaPorChave(chave) {
    const i = this.filaEnvios.find((x) => x.chaveIdempotencia === String(chave));
    return i ? { ...i } : null;
  }
  async atualizarItemFila(id, campos) {
    const i = this.filaEnvios.find((x) => x.id === String(id));
    if (!i) return null;
    for (const campo of ['estado', 'motivo', 'tentativas', 'reservaAtiva',
        'enviadoEm', 'marcadoEm']) {
      if (campos[campo] !== undefined) i[campo] = campos[campo];
    }
    i.atualizadoEm = new Date().toISOString();
    return { ...i };
  }
  async listarFila(limite = 100) {
    return [...this.filaEnvios]
      .sort((a, b) => String(b.atualizadoEm).localeCompare(String(a.atualizadoEm)))
      .slice(0, limite).map((i) => ({ ...i }));
  }
  async recuperarEnviandoPresos() {
    let n = 0;
    for (const i of this.filaEnvios) {
      if (i.estado === 'enviando') {
        i.estado = 'incerto';
        i.motivo = 'painel reiniciou com o envio em andamento: confira antes de qualquer reenvio';
        i.atualizadoEm = new Date().toISOString();
        n++;
      }
    }
    return n;
  }
  async reivindicarAlerta(tipo, intervaloMs = 3600000) {
    const atual = this.alertas[tipo] || (this.alertas[tipo] = {});
    const ultimo = atual.ultimoEnvioEm ? new Date(atual.ultimoEnvioEm).getTime() : 0;
    if (Date.now() - ultimo < intervaloMs) return false;
    atual.ultimoEnvioEm = new Date().toISOString();
    atual.atualizadoEm = atual.ultimoEnvioEm;
    return true;
  }
  async registrarResultadoAlerta(tipo, resultado, detalhe) {
    const atual = this.alertas[tipo] || (this.alertas[tipo] = {});
    atual.tipo = tipo; atual.ultimoResultado = resultado;
    atual.detalhe = detalhe || null;
    atual.atualizadoEm = new Date().toISOString();
  }
  async listarAlertas() {
    return Object.values(this.alertas).map((a) => ({ ...a }));
  }
  async marcarProtocoloResultado(protocolo, campo, ator) {
    const atual = this.protocolosResultado[protocolo] ||
      (this.protocolosResultado[protocolo] = { protocolo,
        orcamentoEm: null, pedidoEm: null, marcadoPor: null });
    const chave = campo === 'pedido' ? 'pedidoEm' : 'orcamentoEm';
    if (!atual[chave]) atual[chave] = new Date().toISOString();
    atual.marcadoPor = ator || null;
    atual.atualizadoEm = new Date().toISOString();
    return { ...atual };
  }
  async listarProtocolosResultado() {
    return Object.values(this.protocolosResultado).map((r) => ({ ...r }));
  }

  async fechar() {}
}

module.exports = { RepositorioPostgres, RepositorioMemoria, CHAVE_IMPORTACAO_JSON };
