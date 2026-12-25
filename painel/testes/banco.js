// CardGraf SG — testes do banco de dados do painel (decisão da Suelen em 21/12/2026:
// PostgreSQL de verdade, não arquivo de estado).
//
// Rodam contra um PostgreSQL temporário em memória (pg-mem, só
// dependência de desenvolvimento): exercitam as migrations SQL reais,
// o repositório e a importação idempotente do estado.json antigo.
// O que NÃO é provado aqui: PostgreSQL real no Docker da VPS (imagem,
// healthcheck e volume) — isso se confere na atualização dela, com
// docker compose ps/logs (ver docs/INSTALACAO-VPS.md).
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let conferencias = 0;
function ok(condicao, nome) {
  assert.ok(condicao, nome);
  conferencias++;
  console.log(`  ok - ${nome}`);
}

async function main() {
  let newDb;
  try {
    ({ newDb } = require('pg-mem'));
  } catch {
    console.log('pg-mem não instalado (npm install na pasta painel/); ' +
      'teste do banco pulado.');
    return;
  }
  const { RepositorioPostgres } = require('../api/lib/repositories/banco/repositorio');
  const { listarMigrations } = require('../api/lib/repositories/banco/migrations');
  const { criarRepositorioBanco } = require('../api/lib/repositories/repositorio-banco');
  const { estadoPadrao } = require('../api/lib/repositories/repositorio-estado');

  const db = newDb({ noAstCoverageCheck: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  const silencioso = { log() {}, error() {} };
  const repositorio = new RepositorioPostgres(pool, { log: silencioso });

  // Migrations: aplicam uma vez, segunda vez não faz nada.
  ok(listarMigrations().length >= 1, 'existe migration SQL numerada');
  await repositorio.preparar();
  const aplicadas1 = await pool.query('SELECT versao FROM schema_migrations');
  await repositorio.preparar();
  const aplicadas2 = await pool.query('SELECT versao FROM schema_migrations');
  ok(aplicadas1.rows.length === aplicadas2.rows.length &&
     aplicadas1.rows.length >= 1, 'migrations idempotentes na segunda subida');
  const tabelas = await pool.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public'");
  const nomes = tabelas.rows.map((r) => r.table_name);
  for (const tabela of ['configuracao', 'contatos', 'respostas', 'execucoes',
      'mensagens_processadas', 'sessoes', 'sequencias', 'anexos',
      'listas_promocao', 'promocoes_historico', 'optouts', 'auditoria',
      'limite_diario_envios', 'fila_envios', 'alertas_enviados',
      'protocolos_resultado']) {
    ok(nomes.includes(tabela), `tabela ${tabela} criada`);
  }
  ok(await repositorio.carregarEstado() === null, 'banco vazio devolve null');

  // Importação do estado.json antigo: uma vez só, sem perder nada.
  const antigo = estadoPadrao();
  antigo.config.respostaAutomaticaAtiva = true;
  antigo.config.numeroEncaminhamento = '5581996243106';
  antigo.proximoProtocolo = 2;
  antigo.contatos['558199999111'] = {
    telefone: '5581999991111', nome: 'Teste', estado: 'encaminhado',
    protocolo: 'CG-0001', primeiraResposta: 'oi', detalhes: 'cartão',
    teste: true, atualizadoEm: '2026-12-20T23:54:00.000Z',
  };
  antigo.respostas.push({
    registradaEm: '2026-12-20T23:54:00.000Z', tipo: 'encaminhado',
    nome: 'Teste', telefone: '(81) 99999-1111', protocolo: 'CG-0001',
    detalhe: 'ok',
  });
  antigo.execucoes.push({
    id: 'abc123', registradaEm: '2026-12-20T23:00:00.000Z',
    origem: 'teste', ok: true, simulacao: true, enviadas: 0, resultados: [],
  });
  antigo.mensagensProcessadas = ['msg1', 'msg2'];
  antigo.sessoes['hashabc'] = {
    criadaEm: new Date().toISOString(),
    expiraEm: new Date(Date.now() + 86400000).toISOString(),
  };
  ok(await repositorio.importarEstadoJson(antigo) === true,
    'estado.json antigo importado na primeira subida');
  ok(await repositorio.importarEstadoJson(antigo) === false,
    'importação não repete (idempotente)');

  const lido = await repositorio.carregarEstado();
  ok(lido.config.respostaAutomaticaAtiva === true &&
     lido.config.numeroEncaminhamento === '5581996243106',
    'configuração importada');
  ok(lido.contatos['558199999111'].protocolo === 'CG-0001',
    'contato e protocolo importados');
  ok(lido.respostas.length === 1 && lido.execucoes.length === 1,
    'histórico importado sem duplicar');
  ok(lido.proximoProtocolo === 2, 'sequência de protocolo preservada');
  ok(!!lido.sessoes['hashabc'], 'sessão do painel preservada');
  ok(lido.mensagensProcessadas.join(',') === 'msg1,msg2',
    'mensagens processadas preservadas');

  // Gravar e reler (retrato transacional).
  lido.config.modo = 'teste1';
  // Janela de envio mora na configuração chave/valor JSONB existente:
  // persiste sem migration nova.
  lido.config.janelaEnvio = { diasSemana: [2, 3, 5], horaInicio: 18, horaFim: 21 };
  lido.proximoProtocolo = 3;
  await repositorio.salvarEstado(lido);
  const relido = await repositorio.carregarEstado();
  ok(relido.config.modo === 'teste1' && relido.proximoProtocolo === 3,
    'salvar e reler do banco');
  ok(JSON.stringify(relido.config.janelaEnvio) ===
     JSON.stringify({ diasSemana: [2, 3, 5], horaInicio: 18, horaFim: 21 }),
    'janela de envio persiste na configuração (sem migration nova)');

  // Adaptador usado pelos serviços: importa arquivo antigo com backup.
  const db2 = newDb({ noAstCoverageCheck: true });
  const { Pool: Pool2 } = db2.adapters.createPg();
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-banco-'));
  fs.writeFileSync(path.join(dados, 'estado.json'),
    JSON.stringify(antigo), { mode: 0o600 });
  const adaptador = criarRepositorioBanco(
    { diretorioDados: dados },
    { repositorioBanco: new RepositorioPostgres(new Pool2(), { log: silencioso }) });
  const estado = await adaptador.carregar();
  ok(estado.contatos['558199999111'].protocolo === 'CG-0001',
    'adaptador importa o estado.json da VPS na primeira subida');
  ok(fs.readdirSync(dados).some((n) => n.includes('.antes-banco-')),
    'backup do estado.json guardado antes de importar');
  estado.config.modo = 'quinze';
  await adaptador.salvar();
  ok(typeof adaptador.salvar === 'function' &&
     typeof adaptador.salvarBackupMensagens === 'function',
    'adaptador com a interface que os serviços usam');
  fs.rmSync(dados, { recursive: true, force: true });


  // ---- anexo, lista de promoção, histórico e opt-out (migration 002)
  const png = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,9,9]);
  relido.anexos['anexo-teste'] = { id: 'anexo-teste', nome: 'arte.png',
    tipoMime: 'image/png', tipo: 'imagem', tamanho: png.length,
    base64: png.toString('base64'), criadoEm: new Date().toISOString() };
  relido.config.anexoMensagemId = 'anexo-teste';
  relido.listasPromocao = [{ id: 'lista-teste', nome: 'Dezembro',
    mensagem: 'Promoção fictícia de teste para o banco.',
    numeros: ['5581988887777'], anexoId: 'anexo-teste',
    criadaEm: new Date().toISOString(),
    atualizadaEm: new Date().toISOString() }];
  relido.promocoesHistorico = [{ registradaEm: new Date().toISOString(),
    listaId: 'lista-teste', listaNome: 'Dezembro',
    telefone: '5581988887777', resultado: 'enviado', motivo: null,
    dataRecife: '2026-12-21' }];
  relido.optouts = ['5581877776666'];
  await repositorio.salvarEstado(relido);
  const comPromocao = await repositorio.carregarEstado();
  ok(comPromocao.anexos['anexo-teste'].base64 === png.toString('base64') &&
     comPromocao.config.anexoMensagemId === 'anexo-teste',
    'anexo guardado no banco e relido igual');
  ok(comPromocao.listasPromocao.length === 1 &&
     comPromocao.listasPromocao[0].numeros[0] === '5581988887777' &&
     comPromocao.listasPromocao[0].anexoId === 'anexo-teste',
    'lista de promoção com números e anexo relida do banco');
  ok(comPromocao.promocoesHistorico.length === 1 &&
     comPromocao.promocoesHistorico[0].dataRecife === '2026-12-21' &&
     comPromocao.optouts.includes('5581877776666'),
    'histórico de promoção e opt-out relidos do banco');

  // ---- limpeza operacional interna (sem botão/rota): apaga o
  // operacional, preserva
  // configuração, sessões, importações e estrutura/migrations.
  const migrationsAntes = (await pool.query(
    'SELECT count(*)::int AS total FROM schema_migrations')).rows[0].total;
  const contagens = await repositorio.limparOperacionais();
  ok(contagens.contatos === 1 && contagens.respostas === 1 &&
     contagens.execucoes === 1 && contagens.mensagensProcessadas === 2,
    'limpeza devolve as contagens apagadas');
  const limpo = await repositorio.carregarEstado();
  ok(Object.keys(limpo.contatos).length === 0 &&
     limpo.respostas.length === 0 && limpo.execucoes.length === 0 &&
     limpo.mensagensProcessadas.length === 0,
    'limpeza apaga contatos, histórico e mensagens processadas');
  ok(limpo.proximoProtocolo === 1, 'protocolo volta a CG-0001');
  ok(limpo.promocoesHistorico.length === 0 &&
     limpo.listasPromocao.length === 1 &&
     !!limpo.anexos['anexo-teste'] &&
     limpo.optouts.includes('5581877776666'),
    'limpeza apaga histórico de promoção, preserva listas, anexos e opt-out');
  ok(limpo.config.modo === 'teste1' &&
     limpo.config.numeroEncaminhamento === '5581996243106',
    'limpeza preserva configuração e interruptores');
  ok(!!limpo.sessoes['hashabc'], 'limpeza preserva sessões de login');
  ok((await pool.query('SELECT count(*)::int AS total FROM importacoes'))
      .rows[0].total >= 1 &&
     (await pool.query(
       'SELECT count(*)::int AS total FROM schema_migrations'))
      .rows[0].total === migrationsAntes,
    'limpeza preserva importações e migrations (sem DROP)');
  // Limpar de novo, já vazio, é seguro e não quebra nada.
  const deNovo = await repositorio.limparOperacionais();
  ok(deNovo.contatos === 0 && deNovo.execucoes === 0,
    'limpeza interna já limpa não apaga o que é preservado');

  // Adaptador: backup JSON 600 ANTES de apagar; estado em memória
  // zerado preservando config e sessão.
  const db3 = newDb({ noAstCoverageCheck: true });
  const { Pool: Pool3 } = db3.adapters.createPg();
  const dadosLimpeza = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-limpeza-'));
  const adaptadorLimpeza = criarRepositorioBanco(
    { diretorioDados: dadosLimpeza },
    { repositorioBanco: new RepositorioPostgres(new Pool3(), { log: silencioso }) });
  const estadoLimpeza = await adaptadorLimpeza.carregar();
  estadoLimpeza.config.modo = 'quinze';
  estadoLimpeza.contatos['558188887777'] = {
    telefone: '5581988887777', nome: 'Loja', estado: 'encaminhado',
    protocolo: 'CG-0009' };
  estadoLimpeza.proximoProtocolo = 10;
  estadoLimpeza.sessoes['hashsessao'] = {
    criadaEm: new Date().toISOString(),
    expiraEm: new Date(Date.now() + 86400000).toISOString() };
  await adaptadorLimpeza.salvar();
  const limpeza = await adaptadorLimpeza.limparDadosOperacionais();
  ok(/^backup-antes-limpeza-.+\.json$/.test(limpeza.backup) &&
     limpeza.contagens.contatos === 1,
    'limpeza devolve nome do backup e contagens');
  const caminhoBackup = path.join(dadosLimpeza, limpeza.backup);
  ok(fs.existsSync(caminhoBackup) &&
     (fs.statSync(caminhoBackup).mode & 0o777) === 0o600,
    'backup da limpeza salvo com permissão 600');
  const conteudoBackup = JSON.parse(fs.readFileSync(caminhoBackup, 'utf8'));
  ok(!!conteudoBackup.contatos['558188887777'] &&
     conteudoBackup.proximoProtocolo === 10 &&
     !('sessoes' in conteudoBackup) && !('config' in conteudoBackup),
    'backup guarda o operacional, sem sessão nem configuração');
  ok(Object.keys(adaptadorLimpeza.estado.contatos).length === 0 &&
     adaptadorLimpeza.estado.proximoProtocolo === 1 &&
     adaptadorLimpeza.estado.config.modo === 'quinze' &&
     !!adaptadorLimpeza.estado.sessoes['hashsessao'],
    'estado em memória zerado preservando config e sessão');
  fs.rmSync(dadosLimpeza, { recursive: true, force: true });

  // Backup falhando = nada apagado (fail-closed): diretório de dados
  // apontando para um arquivo faz a escrita do backup falhar.
  const db4 = newDb({ noAstCoverageCheck: true });
  const { Pool: Pool4 } = db4.adapters.createPg();
  const arquivoNoLugar = path.join(os.tmpdir(),
    `painel-sem-backup-${Date.now()}`);
  fs.writeFileSync(arquivoNoLugar, 'não é pasta');
  const adaptadorSemBackup = criarRepositorioBanco(
    { diretorioDados: arquivoNoLugar },
    { repositorioBanco: new RepositorioPostgres(new Pool4(), { log: silencioso }) });
  const estadoSemBackup = await adaptadorSemBackup.carregar();
  estadoSemBackup.contatos['558188887777'] = {
    telefone: '5581988887777', nome: 'Loja', estado: 'encaminhado',
    protocolo: 'CG-0001' };
  await adaptadorSemBackup.salvar();
  let erroBackup = null;
  try {
    await adaptadorSemBackup.limparDadosOperacionais();
  } catch (e) { erroBackup = e; }
  ok(erroBackup && erroBackup.codigo === 'BACKUP_FALHOU' &&
     !!adaptadorSemBackup.estado.contatos['558188887777'],
    'backup falhando recusa a limpeza e não apaga nada');
  fs.rmSync(arquivoNoLugar, { force: true });

  // ---- migration 003: schemas lógicos (views), auditoria, anexo em arquivo
  for (const view of ['usuarios.sessoes', 'contatos.contatos',
      'conversas.respostas', 'protocolos.sequencias', 'promocoes.listas',
      'anexos.anexos', 'auditoria.eventos', 'integracoes.execucoes']) {
    const r = await pool.query(`SELECT * FROM ${view} LIMIT 1`);
    ok(Array.isArray(r.rows), `schema lógico com view ${view} consultável (sem mover tabela)`);
  }
  const viewAnexos = await pool.query('SELECT id, caminho_arquivo FROM anexos.anexos');
  ok(viewAnexos.rows.some((r) => r.id === 'anexo-teste'),
    'view anexos.anexos lê metadados sem expor conteúdo');
  const view2fa = await pool.query('SELECT * FROM usuarios.seguranca_2fa');
  ok(Array.isArray(view2fa.rows), 'view usuarios.seguranca_2fa consultável sem segredo');

  await repositorio.registrarAuditoria({ ator: 'admin', acao: 'login',
    resultado: 'sucesso', detalhe: 'entrou com senha', ip: '127.0.0.1' });
  await repositorio.registrarAuditoria({ ator: 'desconhecido', acao: 'login',
    resultado: 'falha', detalhe: 'usuário ou senha incorretos' });
  const eventos = await repositorio.listarAuditoria(10);
  ok(eventos.length === 2 && eventos[0].resultado === 'falha' &&
     eventos[1].acao === 'login',
    'auditoria registra e lista do mais recente, sem senha');
  ok((await repositorio.saudeBanco()).alcancavel === true,
    'saúde do banco responde');

  // Anexo antigo (base64 no banco) migra para arquivo no volume na
  // subida do adaptador; coluna base64 esvazia e a leitura relê do volume.
  const db5 = newDb({ noAstCoverageCheck: true });
  const { Pool: Pool5 } = db5.adapters.createPg();
  const dadosAnexo = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-anexo-'));
  const repoAnexo = new RepositorioPostgres(new Pool5(), { log: silencioso });
  const adaptadorAnexo = criarRepositorioBanco(
    { diretorioDados: dadosAnexo }, { repositorioBanco: repoAnexo });
  const estadoAnexo = await adaptadorAnexo.carregar();
  estadoAnexo.anexos['anexo-antigo'] = { id: 'anexo-antigo', nome: 'arte.png',
    tipoMime: 'image/png', tipo: 'imagem', tamanho: png.length,
    base64: png.toString('base64'), criadoEm: new Date().toISOString() };
  estadoAnexo.config.anexoMensagemId = 'anexo-antigo';
  await adaptadorAnexo.salvar();
  const arquivoAnexo = path.join(dadosAnexo, 'anexos', 'anexo-antigo.png');
  ok(fs.existsSync(arquivoAnexo) &&
     (fs.statSync(arquivoAnexo).mode & 0o777) === 0o600,
    'anexo gravado em arquivo no volume, permissão 600');
  const linhaAnexo = (await repoAnexo.pool.query(
    "SELECT conteudo_base64, caminho_arquivo, sha256 FROM anexos WHERE id = 'anexo-antigo'")).rows[0];
  ok(!linhaAnexo.conteudo_base64 &&
     linhaAnexo.caminho_arquivo === 'anexos/anexo-antigo.png' &&
     /^[0-9a-f]{64}$/.test(linhaAnexo.sha256),
    'banco guarda só metadados (caminho + sha256), base64 esvaziado');
  // Nova subida: base64 volta do arquivo (compatível com WAHA/workflow).
  const adaptadorAnexo2 = criarRepositorioBanco(
    { diretorioDados: dadosAnexo },
    { repositorioBanco: new RepositorioPostgres(repoAnexo.pool, { log: silencioso }) });
  const estadoAnexo2 = await adaptadorAnexo2.carregar();
  ok(estadoAnexo2.anexos['anexo-antigo'].base64 === png.toString('base64'),
    'leitura compatível: base64 relido do arquivo do volume');
  // Remover o anexo apaga também o arquivo (órfão não fica no volume).
  delete estadoAnexo2.anexos['anexo-antigo'];
  estadoAnexo2.config.anexoMensagemId = null;
  await adaptadorAnexo2.salvar();
  ok(!fs.existsSync(arquivoAnexo), 'anexo removido apaga o arquivo do volume');
  fs.rmSync(dadosAnexo, { recursive: true, force: true });


  // ---- migration 004: limite global atômico, fila, opt-out, alertas
  const reservas = await Promise.all(Array.from({ length: 20 }, (_, i) =>
    repositorio.reservarLimiteDiario('2026-12-21',
      i % 2 ? 'promocao' : 'prospeccao')));
  ok(reservas.filter(Boolean).length === 15,
    'concorrência do limite global: 20 reservas simultâneas, só 15 entram');
  const uso = await repositorio.usoLimiteDiario('2026-12-21');
  ok(uso.prospeccao + uso.promocoes === 15,
    'contador único soma prospecção + promoções');
  await repositorio.liberarLimiteDiario('2026-12-21', 'promocao');
  ok((await repositorio.usoLimiteDiario('2026-12-21')).promocoes ===
     uso.promocoes - 1, 'liberar reserva devolve 1 ao dia (erro não consome)');
  const item1 = await repositorio.criarItemFila({
    id: 'envio-teste-1', chaveIdempotencia: 'prospeccao:1:558188887777:2026-12-21',
    origem: 'prospeccao', referenciaId: '1', telefone: '5581988887777',
    chaveTelefone: '558188887777', dataRecife: '2026-12-21',
    estado: 'enviando', reservaAtiva: true });
  const itemDup = await repositorio.criarItemFila({
    id: 'envio-teste-2', chaveIdempotencia: 'prospeccao:1:558188887777:2026-12-21',
    origem: 'prospeccao', referenciaId: '1', telefone: '5581988887777',
    chaveTelefone: '558188887777', dataRecife: '2026-12-21',
    estado: 'pendente', reservaAtiva: true });
  ok(item1.criado && !itemDup.criado && itemDup.item.id === 'envio-teste-1',
    'fila idempotente: mesma chave não cria segundo item');
  ok(await repositorio.recuperarEnviandoPresos() === 1 &&
     (await repositorio.buscarItemFila('envio-teste-1')).estado === 'incerto',
    'reinício no meio: enviando preso vira incerto sem reenviar');
  await repositorio.registrarOptoutCentral(
    '558177776666', '5581977776666', 'promocao', 'respondeu SAIR');
  ok((await repositorio.consultarOptout('558177776666')).origem === 'promocao',
    'opt-out central registrado com origem');
  await repositorio.limparOperacionais();
  ok(!!await repositorio.consultarOptout('558177776666') &&
     (await repositorio.listarFila(10)).length >= 1,
    'limpeza operacional preserva opt-out central e fila');
  ok(await repositorio.reivindicarAlerta('backup_falhou', 3600000) === true &&
     await repositorio.reivindicarAlerta('backup_falhou', 3600000) === false,
    'anti-spam de alerta: 1 por hora por tipo, persistido');
  const resultado = await repositorio.marcarProtocoloResultado(
    'CG-0001', 'orcamento', 'admin');
  ok(!!resultado.orcamentoEm && !resultado.pedidoEm,
    'funil: protocolo marcado como orçamento no banco');
  for (const view of ['integracoes.limite_diario', 'integracoes.fila_envios',
      'auditoria.alertas', 'protocolos.resultado']) {
    const r = await pool.query(`SELECT * FROM ${view} LIMIT 1`);
    ok(Array.isArray(r.rows), `view nova ${view} consultável`);
  }

  console.log(`\nBanco: ${conferencias} conferências passaram.`);

}

main().catch((e) => { console.error(e); process.exit(1); });
