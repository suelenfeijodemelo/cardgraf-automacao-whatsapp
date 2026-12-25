// CardGraf SG — repositório do estado do painel no PostgreSQL.
// Decisão da Suelen em 21/12/2026: banco de dados de verdade, não pode
// ficar em arquivo. Este adaptador mantém a interface que os serviços
// usam ({ estado, carregar, salvar, salvarBackupMensagens,
// limparDadosOperacionais }), mas quem guarda é o PostgreSQL
// (lib/repositories/banco/), com migrations SQL numeradas em painel/api/migrations/.
//
// Primeira subida com banco numa VPS que já rodava com estado.json:
// o arquivo antigo é importado automaticamente (uma única vez,
// idempotente), com backup do arquivo guardado no volume de dados
// (estado.json.antes-banco-<data>, permissão 600). Histórico, contatos,
// protocolos e sessões vêm junto. Depois da importação, o arquivo não
// é mais lido nem escrito: a fonte da verdade é o banco.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { logInfo, logErro } = require('../http/log');
const { ErroAplicacao } = require('../http/erros');
const { estadoPadrao, configPadrao, migrarEstado } =
  require('./repositorio-estado');
const { criarRepositorio, esperarBanco } = require('./banco/conexao');
const { criarArmazenamentoAnexos } = require('./armazenamento-anexos');

function criarRepositorioBanco(config, { repositorioBanco } = {}) {
  const banco = repositorioBanco || criarRepositorio({
    databaseUrl: config.databaseUrl,
    bancoMemoria: config.bancoMemoria,
    log: {
      log: (m) => logInfo('banco', m.replace(/^\[banco\] /, '')),
      error: (m) => logErro('banco', m.replace(/^\[banco\] /, '')),
    },
  });
  const caminhoEstadoAntigo = path.join(config.diretorioDados, 'estado.json');
  const armazenamento = criarArmazenamentoAnexos(config.diretorioDados);
  // Arquivos de anexo conhecidos: ao salvar, arquivo de anexo que
  // saiu do estado (removido/órfão) sai também do volume.
  let arquivosConhecidos = new Map();
  let estado = estadoPadrao();

  // Anexo em arquivo no volume, metadados no banco (migration 003):
  // - anexo com base64 e sem arquivo (antigo ou recém-salvo): grava o
  //   arquivo agora; o banco passa a guardar só caminho+sha256.
  // - anexo com arquivo e sem base64 (veio do banco): lê o volume e
  //   preenche base64 em memória, formato que WAHA/workflow consomem.
  // Idempotente: rodar de novo não duplica nem apaga. Falha ao gravar
  // NÃO perde o anexo: o base64 continua e o banco guarda como antes.
  function materializarAnexos() {
    let migrou = false;
    for (const anexo of Object.values(estado.anexos || {})) {
      if (!anexo || !anexo.id) continue;
      if (anexo.base64 && !anexo.arquivo) {
        try {
          const { arquivo, sha256 } = armazenamento.gravar(anexo);
          anexo.arquivo = arquivo;
          anexo.sha256 = sha256;
          migrou = true;
        } catch (e) {
          logErro('anexos', `não consegui gravar o arquivo do anexo ` +
            `"${anexo.nome}" (${e.message}); conteúdo continua no banco.`);
        }
      } else if (anexo.arquivo && !anexo.base64) {
        const base64 = armazenamento.lerBase64(anexo.arquivo);
        if (base64) anexo.base64 = base64;
        else logErro('anexos', `arquivo do anexo "${anexo.nome}" não ` +
          'foi achado no volume de dados; confira o backup de anexos.');
      }
    }
    const atuais = new Map(Object.values(estado.anexos || {})
      .filter(a => a && a.id && a.arquivo).map(a => [a.id, a.arquivo]));
    for (const [id, arquivo] of arquivosConhecidos) {
      if (!atuais.has(id)) armazenamento.remover(arquivo);
    }
    arquivosConhecidos = atuais;
    return migrou;
  }

  // Lê o estado.json antigo (se existir) já migrado para o formato
  // atual, guardando backup do arquivo antes de importar. Arquivo
  // ilegível não trava a subida: fica guardado e o painel nasce no
  // padrão seguro, como era antes do banco.
  function lerEstadoAntigo() {
    let texto;
    try {
      texto = fs.readFileSync(caminhoEstadoAntigo, 'utf8');
    } catch {
      return null; // instalação nova, sem arquivo antigo
    }
    const carimbo = new Date().toISOString().replace(/[:.]/g, '-');
    const backup = `${caminhoEstadoAntigo}.antes-banco-${carimbo}`;
    try {
      fs.copyFileSync(caminhoEstadoAntigo, backup);
      fs.chmodSync(backup, 0o600);
    } catch (e) {
      logErro('banco', `não consegui guardar backup do estado.json ` +
        `antigo (${e.message}); importação segue mesmo assim.`);
    }
    try {
      const bruto = JSON.parse(texto);
      const { estado: migrado } = migrarEstado(bruto);
      logInfo('banco', 'estado.json antigo encontrado; backup em ' +
        `${path.basename(backup)} e importação para o PostgreSQL.`);
      return migrado;
    } catch (e) {
      logErro('banco', `estado.json antigo ilegível (${e.message}); ` +
        `arquivo guardado em ${path.basename(backup)} e painel iniciado ` +
        'no padrão seguro (simulação, interruptores desligados).');
      return null;
    }
  }

  async function carregar() {
    await esperarBanco(banco, {
      log: { log: (m) => logInfo('banco', m.replace(/^\[banco\] /, '')) },
    });
    let doBanco = await banco.carregarEstado();
    if (!doBanco) {
      const antigo = lerEstadoAntigo();
      if (antigo) {
        await banco.importarEstadoJson(antigo);
        doBanco = await banco.carregarEstado();
      }
    }
    estado = doBanco
      ? { ...estadoPadrao(), ...doBanco,
          config: { ...configPadrao(), ...(doBanco.config || {}) } }
      : estadoPadrao();
    // Migra anexo antigo (base64 no banco) para arquivo no volume e
    // relê do volume quem já migrou; se migrou algo, grava os
    // metadados para esvaziar a coluna base64.
    // Fase 2: envio preso em 'enviando' (painel reiniciou no meio)
    // vira 'incerto' na subida — nunca reenvia sozinho.
    if (banco.recuperarEnviandoPresos) {
      const presos = await banco.recuperarEnviandoPresos().catch(() => 0);
      if (presos) logErro('fila', `${presos} envio(s) estavam em ` +
        "'enviando' quando o painel parou e viraram 'incerto': " +
        'confira na aba Histórico antes de qualquer reenvio.');
    }
    const migrouAnexo = materializarAnexos();
    if (!doBanco || migrouAnexo) await banco.salvarEstado(estado);
    logInfo('banco', 'estado carregado do PostgreSQL ' +
      `(${Object.keys(estado.contatos).length} contato(s), ` +
      `${estado.execucoes.length} execução(ões), ` +
      `${estado.respostas.length} resposta(s) no histórico).`);
    return estado;
  }

  // Grava no banco (transação, em fila). Devolve a promessa para quem
  // precisa de certeza; quem não aguarda não trava a tela, e falha de
  // gravação aparece no log com a causa.
  function salvar() {
    materializarAnexos();
    return banco.salvarEstado(estado);
  }

  // Auditoria e saúde do banco: delega ao repositório; falha de
  // auditoria nunca derruba a operação auditada (só loga a causa).
  async function registrarAuditoria(evento) {
    try {
      if (banco.registrarAuditoria) await banco.registrarAuditoria(evento);
    } catch (e) {
      logErro('auditoria', `não consegui registrar ${evento.acao}: ${e.message}`);
    }
  }
  async function listarAuditoria(limite) {
    return banco.listarAuditoria ? banco.listarAuditoria(limite) : [];
  }
  async function saudeBanco() {
    return banco.saudeBanco
      ? banco.saudeBanco()
      : { alcancavel: true, detalhe: 'banco em memória (testes)' };
  }

  // Backup das mensagens antigas das lojas antes da troca em massa
  // continua sendo arquivo no volume de dados (não é estado do painel,
  // é cópia de segurança da troca; nunca vai para o repositório).
  function salvarBackupMensagens(lojas, hoje) {
    fs.mkdirSync(config.diretorioDados, { recursive: true });
    const arquivo = path.join(config.diretorioDados,
      `backup-mensagens-${hoje}-${Date.now()}.json`);
    fs.writeFileSync(arquivo, JSON.stringify(
      lojas.map(l => ({ id: l.id, nome: l.nome, mensagem: l.mensagem })),
      null, 2), { mode: 0o600 });
    return path.basename(arquivo);
  }

  // Limpeza operacional de MANUTENÇÃO INTERNA (sem botão nem rota
  // no painel, decisão da Suelen em 21/12/2026): backup ANTES de
  // apagar, sempre.
  // Exporta só os dados operacionais para um JSON 600 no volume de
  // dados (sem configuração nem hash de sessão — o que é preservado não
  // precisa de cópia e não deve circular); se o backup falhar, lança
  // erro e NADA é apagado. Depois apaga no PostgreSQL (transação, na
  // mesma fila das gravações) e só então zera o estado em memória,
  // preservando config e sessões de login. Nenhuma rota chama isto:
  // só manutenção deliberada fora da tela/API (docs/OPERACAO.md).
  async function limparDadosOperacionais() {
    const carimbo = new Date().toISOString().replace(/[:.]/g, '-');
    const nomeBackup = `backup-antes-limpeza-${carimbo}.json`;
    try {
      fs.mkdirSync(config.diretorioDados, { recursive: true });
      fs.writeFileSync(path.join(config.diretorioDados, nomeBackup),
        JSON.stringify({
          exportadoEm: new Date().toISOString(),
          motivo: 'backup automático antes da limpeza operacional de manutenção',
          contatos: estado.contatos,
          respostas: estado.respostas,
          execucoes: estado.execucoes,
          mensagensProcessadas: estado.mensagensProcessadas,
          promocoesHistorico: estado.promocoesHistorico,
          proximoProtocolo: estado.proximoProtocolo,
        }, null, 2),
        // 'wx': nunca sobrescreve backup anterior; colisão = falha =
        // não apaga (fail-closed, igual ao resto do painel).
        { mode: 0o600, flag: 'wx' });
    } catch (e) {
      throw new ErroAplicacao(
        'Não consegui salvar o backup antes da limpeza ' +
        `(${e.message}). Nada foi apagado.`, 500, 'BACKUP_FALHOU');
    }
    const contagens = await banco.limparOperacionais();
    estado.contatos = {};
    estado.respostas = [];
    estado.execucoes = [];
    estado.mensagensProcessadas = [];
    estado.promocoesHistorico = [];
    estado.proximoProtocolo = 1;
    logInfo('banco', 'limpeza do banco concluída: ' +
      `${contagens.contatos} contato(s), ${contagens.respostas} ` +
      `resposta(s), ${contagens.execucoes} execução(ões) e ` +
      `${contagens.mensagensProcessadas} mensagem(ns) processada(s) ` +
      `apagados; protocolo de volta a CG-0001; listas, anexos e quem ` +
      `pediu SAIR preservados; backup em ${nomeBackup}.`);
    return { backup: nomeBackup, contagens };
  }

  // Fase 1/2/3: delega ao repositório (limite global atômico, fila
  // idempotente, opt-out central, alertas, funil). Sem banco com o
  // método (versão antiga), falha nomeada em vez de fingir sucesso.
  const delegar = (nome) => (...args) => {
    if (!banco[nome]) {
      return Promise.reject(new ErroAplicacao(
        `Repositório sem ${nome}: atualize o painel (migration 004).`,
        503, 'SERVICO_INDISPONIVEL'));
    }
    return banco[nome](...args);
  };
  const usoLimiteDiario = delegar('usoLimiteDiario');
  const reservarLimiteDiario = delegar('reservarLimiteDiario');
  const liberarLimiteDiario = delegar('liberarLimiteDiario');
  const registrarOptoutCentral = delegar('registrarOptoutCentral');
  const consultarOptout = delegar('consultarOptout');
  const listarOptouts = delegar('listarOptouts');
  const criarItemFila = delegar('criarItemFila');
  const buscarItemFila = delegar('buscarItemFila');
  const buscarItemFilaPorChave = delegar('buscarItemFilaPorChave');
  const atualizarItemFila = delegar('atualizarItemFila');
  const listarFila = delegar('listarFila');
  const reivindicarAlerta = delegar('reivindicarAlerta');
  const registrarResultadoAlerta = delegar('registrarResultadoAlerta');
  const listarAlertas = delegar('listarAlertas');
  const marcarProtocoloResultado = delegar('marcarProtocoloResultado');
  const listarProtocolosResultado = delegar('listarProtocolosResultado');

  async function fechar() {
    await banco.fechar();
  }

  return {
    get estado() { return estado; },
    carregar,
    salvar,
    salvarBackupMensagens,
    limparDadosOperacionais,
    registrarAuditoria,
    listarAuditoria,
    saudeBanco,
    usoLimiteDiario, reservarLimiteDiario, liberarLimiteDiario,
    registrarOptoutCentral, consultarOptout, listarOptouts,
    criarItemFila, buscarItemFila, buscarItemFilaPorChave,
    atualizarItemFila, listarFila,
    reivindicarAlerta, registrarResultadoAlerta, listarAlertas,
    marcarProtocoloResultado, listarProtocolosResultado,
    fechar,
    diretorioDados: config.diretorioDados,
  };
}

module.exports = { criarRepositorioBanco };
