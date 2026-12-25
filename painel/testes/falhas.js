// CardGraf SG — testes de falha das fases 1/2/3 (21/12/2026):
// reinício no meio do envio, WAHA recusando, marcação na gestão
// falhando (aceito mas não marcado), concorrência do limite global,
// opt-out bloqueando prospecção E promoções, alertas com anti-spam e
// scripts de backup/rollback com stub. Sem rede de verdade.
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const { RepositorioMemoria } = require('../api/lib/repositories/banco/repositorio');
const { criarRepositorioBanco } = require('../api/lib/repositories/repositorio-banco');
const { estadoPadrao } = require('../api/lib/repositories/repositorio-estado');
const { criarServicoEnvios } = require('../api/lib/services/servico-envios');
const { criarServicoPromocoes } = require('../api/lib/services/servico-promocoes');
const { criarServicoAlertas } = require('../api/lib/services/servico-alertas');
const { criarClienteBrevo } = require('../api/lib/clientes/cliente-brevo');
const { criarServicoSaude, lerStatusBackup } =
  require('../api/lib/services/servico-saude');
const { conferirSenha } = require('../api/lib/seguranca/senha');
const http = require('node:http');
const { criarClienteWaha } = require('../api/lib/clientes/cliente-waha');
const { criarServicoSessaoWhatsapp } =
  require('../api/lib/services/servico-sessao-whatsapp');
const { criarServicoPainel } = require('../api/lib/services/servico-painel');

let total = 0;
function ok(condicao, nome) {
  assert.ok(condicao, nome);
  total++;
  console.log(`  ok - ${nome}`);
}

// Segunda 21/12/2026, 9h Recife (12h UTC): dentro do horário.
const CONFIG = {
  relogioTeste: '2026-12-21T12:00:00.000Z',
  intervaloMinSegundos: 0, intervaloMaxSegundos: 0,
  numeroEsperado: '5581999990000', encaminhamentoNumero: '',
};

async function montar() {
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-falhas-'));
  const banco = new RepositorioMemoria();
  const repositorio = criarRepositorioBanco(
    { diretorioDados: dados }, { repositorioBanco: banco });
  await repositorio.carregar();
  Object.assign(repositorio.estado.config, {
    enviosReaisAtivos: true, modo: 'quinze', pausado: false,
    respostaAutomaticaAtiva: true,
  });
  const envios = criarServicoEnvios({ config: CONFIG, repositorio });
  return { dados, banco, repositorio, envios };
}

async function main() {
  // 1) Concorrência do limite global: 20 reservas ao mesmo tempo.
  {
    const { envios } = await montar();
    const resultados = await Promise.all(Array.from({ length: 20 },
      (_, i) => envios.reservar({
        origem: i % 2 ? 'promocao' : 'prospeccao',
        referenciaId: `ref-${i}`,
        telefone: `55819910000${String(i).padStart(2, '0')}`,
      })));
    ok(resultados.filter((r) => r.permitido).length === 15,
      'concorrência: 20 reservas simultâneas, só 15 permitidas');
    const uso = await envios.usoHoje();
    ok(uso.totalHoje === 15 && uso.restantesHoje === 0,
      'contador global cheio soma prospecção + promoções');
    const simulacao = await envios.reservar({
      origem: 'prospeccao', referenciaId: 'sim', simulacao: true,
      telefone: '5581991000099' });
    ok(!simulacao.permitido && simulacao.simulacao &&
       (await envios.usoHoje()).totalHoje === 15,
      'simulação não reserva nem consome o limite');
  }

  // 2) WAHA recusando promoção: reserva liberada, item falhou, e a
  // nova tentativa do mesmo dia consegue (falhou -> pendente).
  {
    const { repositorio, envios } = await montar();
    let recusar = true;
    const waha = {
      status: async () => ({ alcancavel: true, status: 'WORKING',
        numeroConfere: true }),
      conferirWhatsApp: async () => ({ existe: true, chatId: 'x@c.us' }),
      enviarMensagem: async () => {
        if (recusar) throw new Error('WAHA recusou (HTTP 500)');
      },
    };
    const promocoes = criarServicoPromocoes(
      { config: CONFIG, repositorio, waha, resposta: null, envios },
      { dormir: async () => {} });
    const lista = promocoes.criarLista({ nome: 'Teste falha',
      mensagem: 'Promoção de teste com mensagem longa o bastante!',
      numeros: ['5581988887777'], invalidos: [], duplicados: 0,
      anexo: null, removerAnexo: false }).lista;
    const r1 = await promocoes.executarLista(lista.id);
    ok(r1.enviados === 0 && (await envios.usoHoje()).totalHoje === 0,
      'WAHA recusando: erro não consome o limite global');
    let fila = await envios.listarFilaSaida();
    ok(fila.itens[0].estado === 'falhou',
      'WAHA recusando: item da fila fica falhou');
    recusar = false;
    const r2 = await promocoes.executarLista(lista.id);
    fila = await envios.listarFilaSaida();
    ok(r2.enviados === 1 && fila.itens[0].estado === 'marcado' &&
       fila.itens[0].tentativas === 2,
      'nova tentativa após falha envia sem duplicar item da fila');
    const r3 = await promocoes.executarLista(lista.id);
    ok(r3.enviados === 0 &&
       r3.resultados[0].resultado === 'pulado_duplicado',
      'reexecutar no mesmo dia não reenvia (idempotência)');
  }

  // 3) Marcação na gestão falhando: aceito mas não marcado -> incerto,
  // sem duplicar; resolução manual libera ou mantém o consumo.
  {
    const { envios } = await montar();
    const reserva = await envios.reservar({ origem: 'prospeccao',
      referenciaId: 10, referenciaNome: 'Loja Dez',
      telefone: '5581988887777' });
    await envios.transicionar(reserva.item.id, 'enviando');
    await envios.transicionar(reserva.item.id, 'aceito');
    const reconciliado = await envios.reconciliarResultado({
      origem: 'prospeccao', referenciaId: 10, referenciaNome: 'Loja Dez',
      telefone: '5581988887777', resultado: 'ENVIADO_MAS_NAO_MARCADO' });
    ok(reconciliado.estado === 'incerto' &&
       (await envios.usoHoje()).totalHoje === 1,
      'aceito mas não marcado vira incerto e mantém o consumo');
    const deNovo = await envios.reservar({ origem: 'prospeccao',
      referenciaId: 10, telefone: '5581988887777' });
    ok(!deNovo.permitido && deNovo.motivo === 'duplicado_hoje',
      'incerto não reenvia sozinho nem por nova reserva');
    const resolvido = await envios.resolverIncerto(
      reserva.item.id, 'confirmado_marcado');
    ok(resolvido.item.estado === 'marcado' &&
       (await envios.usoHoje()).totalHoje === 1,
      'resolução confirmado_marcado mantém consumo, sem reenvio');
    let erro = null;
    try {
      await envios.resolverIncerto(reserva.item.id, 'nao_enviado');
    } catch (e) { erro = e; }
    ok(erro && erro.codigo === 'TRANSICAO_INVALIDA',
      'resolver item que não está incerto é recusado nomeando o motivo');
  }

  // 4) Reinício no meio do envio: enviando -> incerto na subida.
  {
    const { dados, banco, repositorio, envios } = await montar();
    const reserva = await envios.reservar({ origem: 'prospeccao',
      referenciaId: 11, telefone: '5581977776666' });
    await envios.transicionar(reserva.item.id, 'enviando');
    // Nova subida do painel sobre o mesmo banco.
    const repositorio2 = criarRepositorioBanco(
      { diretorioDados: dados }, { repositorioBanco: banco });
    await repositorio2.carregar();
    const item = await repositorio2.buscarItemFila(reserva.item.id);
    ok(item.estado === 'incerto' && /reiniciou/.test(item.motivo),
      'reinício no meio do envio: item vira incerto exigindo conferência');
    ok(repositorio.estado.config.enviosReaisAtivos === true,
      'reinício não liga nem desliga interruptor sozinho');
  }

  // 5) Opt-out central bloqueia os dois canais.
  {
    const { envios } = await montar();
    await envios.registrarOptout('5581988887777', 'promocao',
      'respondeu SAIR');
    const prosp = await envios.reservar({ origem: 'prospeccao',
      referenciaId: 1, telefone: '558188887777' }); // sem nono dígito
    const promo = await envios.reservar({ origem: 'promocao',
      referenciaId: 'lista-1', telefone: '5581988887777' });
    ok(!prosp.permitido && prosp.motivo === 'optout' &&
       !promo.permitido && promo.motivo === 'optout' &&
       (await envios.usoHoje()).totalHoje === 0,
      'opt-out central bloqueia prospecção E promoção, sem consumir limite');
  }

  // 6) Alertas Brevo: sucesso com mock, anti-spam 1/hora, sem config.
  {
    const { repositorio } = await montar();
    let chamadas = 0;
    const brevo = criarClienteBrevo({
      brevoApiKey: 'chave-de-teste', alertaEmailRemetente: 'a@exemplo.com',
      alertaEmailDestinatario: 'b@exemplo.com',
    }, { buscar: async (url, opcoes) => {
      chamadas++;
      assert.ok(opcoes.headers['api-key'] === 'chave-de-teste');
      assert.ok(!opcoes.body.includes('55819'));
      return { ok: true, status: 201 };
    } });
    const alertas = criarServicoAlertas(
      { config: CONFIG, repositorio, brevo });
    const a1 = await alertas.notificar('backup_falhou', 'Backup falhou.');
    const a2 = await alertas.notificar('backup_falhou', 'Backup falhou de novo.');
    ok(a1.enviado && !a2.enviado && a2.motivo === 'anti_spam' &&
       chamadas === 1,
      'alerta por e-mail envia uma vez e o anti-spam segura a repetição');
    const semConfig = criarServicoAlertas({ config: CONFIG, repositorio,
      brevo: criarClienteBrevo({}) });
    const a3 = await semConfig.testar();
    ok(!a3.enviado && a3.motivo === 'nao_configurado',
      'sem Brevo configurado, alerta fica no painel/auditoria (falha fechada)');
    const auditoria = await repositorio.listarAuditoria(20);
    ok(auditoria.some((e) => e.acao === 'alerta_email'),
      'tentativa de alerta fica auditada sem segredo');
  }

  // 7) Saúde: backup falhou (arquivo de status) + sessão caída +
  // agendamento sem execução disparam os alertas certos.
  {
    const { repositorio } = await montar();
    repositorio.estado.config.agendamentoAtivo = true;
    // Ligado há muito tempo e sem execução: cobrança legítima.
    repositorio.estado.config.agendamentoAtivadoEm =
      '2020-01-01T00:00:00.000Z';
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-status-'));
    const arquivo = path.join(dir, 'status.json');
    fs.writeFileSync(arquivo, JSON.stringify({
      resultado: 'falha', em: '2026-12-21T03:30:00-03:00',
      detalhe: 'destino externo recusou' }));
    ok(lerStatusBackup({ backupStatusArquivo: arquivo })
      .resultado === 'falha', 'status do backup é lido do arquivo');
    const tipos = [];
    const saude = criarServicoSaude({
      config: { backupStatusArquivo: arquivo },
      repositorio,
      waha: { status: async () => ({ alcancavel: true,
        status: 'STOPPED', numeroConfere: false,
        numeroEsperadoConfigurado: true }) },
      n8n: { saude: async () => ({ alcancavel: true, detalhe: 'ok' }) },
      gestao: { saude: async () => ({ alcancavel: true, detalhe: 'ok' }) },
      resposta: { encaminhamentosPendentes: () => [{ protocolo: 'CG-0001' }] },
      alertas: { notificar: async (tipo) => { tipos.push(tipo); },
        estado: () => ({ configurado: true, detalhe: 'ok' }) },
    });
    const r = await saude.verificar();
    ok(r.alertas.some((a) => a.codigo === 'BACKUP_FALHOU') &&
       tipos.includes('backup_falhou') && tipos.includes('sessao_caida') &&
       tipos.includes('agendamento_nao_rodou') &&
       tipos.includes('encaminhamento_pendente'),
      'saúde alerta backup, sessão, agendamento e encaminhamento pendente');
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // 7b) Backup criado com sessão demorada (21/12/2026): não é
  // falha de backup; com a sessão de volta a WORKING o aviso se
  // resolve na leitura, e ainda STARTING vira só aviso.
  {
    const { repositorio } = await montar();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-aviso-'));
    const arquivo = path.join(dir, 'status.json');
    fs.writeFileSync(arquivo, JSON.stringify({
      resultado: 'sucesso_com_aviso', em: '2026-12-21T03:45:00-03:00',
      detalhe: 'backup criado, mas a sessao WAHA demorou' }));
    const base = { config: { backupStatusArquivo: arquivo }, repositorio,
      n8n: { saude: async () => ({ alcancavel: true, detalhe: 'ok' }) },
      gestao: { saude: async () => ({ alcancavel: true, detalhe: 'ok' }) },
      resposta: { encaminhamentosPendentes: () => [] } };
    const recuperada = await criarServicoSaude({ ...base,
      waha: { status: async () => ({ alcancavel: true, status: 'WORKING',
        numeroConfere: true, numeroEsperadoConfigurado: true }) },
    }).verificar({ registrarAlertas: false });
    ok(recuperada.servicos.backup.resultado === 'sucesso' &&
       /sessão demorou, mas já voltou/.test(recuperada.servicos.backup.detalhe) &&
       !recuperada.alertas.some((a) => a.codigo.startsWith('BACKUP')),
      'backup com sessão demorada se resolve quando a sessão volta');
    const demorando = await criarServicoSaude({ ...base,
      waha: { status: async () => ({ alcancavel: true, status: 'STARTING',
        numeroConfere: false, numeroEsperadoConfigurado: true }) },
    }).verificar({ registrarAlertas: false });
    ok(demorando.servicos.backup.resultado === 'sucesso_com_aviso' &&
       demorando.alertas.some((a) => a.codigo === 'BACKUP_SESSAO_DEMOROU' &&
         a.nivel === 'aviso') &&
       !demorando.alertas.some((a) => a.codigo === 'BACKUP_FALHOU'),
      'sessão ainda demorando é aviso, não falha de backup');
    const script = fs.readFileSync(
      path.join(__dirname, '..', '..', 'vps', 'backup.sh'), 'utf8');
    ok(/BACKUP_SESSAO_TIMEOUT_SEGUNDOS:-300/.test(script) &&
       /sucesso_com_aviso/.test(script),
      'backup.sh espera 300s por padrão e grava sucesso_com_aviso');
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // 7c) Estreia do agendamento (21/12/2026 04:40): ligar de
  // madrugada, sem execução anterior, não pode gerar o e-mail
  // "Execução agendada não rodou" antes do primeiro disparo das 9h
  // na janela + margem. Depois da margem, sem execução, alerta.
  {
    const { repositorio } = await montar();
    const painel = criarServicoPainel({ config: {
      ...CONFIG, relogioTeste: '2026-12-21T07:40:00.000Z' },
    repositorio, waha: {}, gestao: {}, n8n: {}, resposta: {} });
    painel.aplicarComando({ acao: 'agendamento', ativo: true });
    ok(repositorio.estado.config.agendamentoAtivadoEm ===
       '2026-12-21T07:40:00.000Z',
      'ligar o agendamento grava quando ligou (início da graça)');
    painel.aplicarComando({ acao: 'agendamento', ativo: true });
    ok(repositorio.estado.config.agendamentoAtivadoEm ===
       '2026-12-21T07:40:00.000Z',
      'repetir o comando já ligado não reinicia a graça');

    const saudeEm = (relogioTeste, tipos) => criarServicoSaude({
      config: { relogioTeste }, repositorio,
      waha: { status: async () => ({ alcancavel: true, status: 'WORKING',
        numeroConfere: true, numeroEsperadoConfigurado: true }) },
      n8n: { saude: async () => ({ alcancavel: true, detalhe: 'ok' }) },
      gestao: { saude: async () => ({ alcancavel: true, detalhe: 'ok' }) },
      resposta: { encaminhamentosPendentes: () => [] },
      alertas: { notificar: async (tipo) => { tipos.push(tipo); },
        estado: () => ({ configurado: true, detalhe: 'ok' }) },
    }).verificar({ registrarAlertas: false });

    // 04:40 Recife: estreia, nenhuma execução ainda — sem alerta.
    let tipos = [];
    let r = await saudeEm('2026-12-21T07:40:00.000Z', tipos);
    ok(!r.alertas.some((a) => a.codigo === 'AGENDAMENTO_SEM_EXECUCAO') &&
       !tipos.includes('agendamento_nao_rodou'),
      'estreia às 04:40 não alerta antes do primeiro disparo das 9h');
    // 10:30 Recife: disparo das 9h dentro da margem de 2h — sem alerta.
    tipos = [];
    r = await saudeEm('2026-12-21T13:30:00.000Z', tipos);
    ok(!r.alertas.some((a) => a.codigo === 'AGENDAMENTO_SEM_EXECUCAO') &&
       !tipos.includes('agendamento_nao_rodou'),
      'margem após o disparo cobre execução ainda rodando/registrando');
    // 11:01 Recife: passou disparo + margem e nada rodou — alerta.
    tipos = [];
    r = await saudeEm('2026-12-21T14:01:00.000Z', tipos);
    ok(r.alertas.some((a) => a.codigo === 'AGENDAMENTO_SEM_EXECUCAO') &&
       tipos.includes('agendamento_nao_rodou'),
      'passado o primeiro disparo + margem sem execução, alerta de verdade');

    // Janela de um dia só (segunda): execução de segunda não vira
    // falso alarme na quinta, mesmo com mais de 26h de idade.
    repositorio.estado.config.janelaEnvio =
      { diasSemana: [1], horaInicio: 8, horaFim: 18 };
    repositorio.estado.execucoes.unshift({
      registradaEm: '2026-12-21T12:20:00.000Z', resultados: [] });
    tipos = [];
    r = await saudeEm('2026-12-24T15:00:00.000Z', tipos);
    ok(!r.alertas.some((a) => a.codigo === 'AGENDAMENTO_SEM_EXECUCAO') &&
       !tipos.includes('agendamento_nao_rodou'),
      'fora dos dias da janela nenhum disparo é devido (sem falso alarme)');

    // Legado sem agendamentoAtivadoEm: a graça conta da primeira
    // conferência e fica gravada, sem alertar na atualização.
    repositorio.estado.config.janelaEnvio =
      { diasSemana: [1, 2, 3, 4, 5, 6], horaInicio: 8, horaFim: 18 };
    repositorio.estado.config.agendamentoAtivadoEm = null;
    repositorio.estado.execucoes = [];
    tipos = [];
    r = await saudeEm('2026-12-21T07:40:00.000Z', tipos);
    ok(repositorio.estado.config.agendamentoAtivadoEm ===
       '2026-12-21T07:40:00.000Z' &&
       !r.alertas.some((a) => a.codigo === 'AGENDAMENTO_SEM_EXECUCAO'),
      'agendamento legado sem data ganha graça da primeira conferência');
    painel.aplicarComando({ acao: 'agendamento', ativo: false });
    ok(repositorio.estado.config.agendamentoAtivadoEm === null,
      'desligar o agendamento limpa o início da graça');
  }

  // 8) Scripts com stub: rollback --simular e backup.sh sinalizando
  // falha no arquivo de status mesmo com o painel fora do ar.
  {
    const raiz = path.join(__dirname, '..', '..');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rollback-'));
    fs.copyFileSync(path.join(raiz, 'vps', 'rollback.sh'),
      path.join(dir, 'rollback.sh'));
    fs.writeFileSync(path.join(dir, '.versao-anterior'),
      'cardgraf-painel-api-tag=cardgraf-painel-api:anterior-20261221\n' +
      'cardgraf-painel-web-tag=cardgraf-painel-web:anterior-20261221\n');
    const simulacao = execFileSync('bash',
      [path.join(dir, 'rollback.sh'), '--simular'], { encoding: 'utf8' });
    ok(/SIMULAÇÃO: nada foi alterado/.test(simulacao) &&
       /anterior-20261221/.test(simulacao),
      'rollback --simular mostra o plano sem alterar nada');
    fs.rmSync(path.join(dir, '.versao-anterior'));
    const semReferencia = spawnSync('bash',
      [path.join(dir, 'rollback.sh'), '--simular'], { encoding: 'utf8' });
    ok(semReferencia.status === 1 &&
       /Não achei .versao-anterior/.test(semReferencia.stderr),
      'rollback sem referência falha fechado nomeando o que falta');
    fs.rmSync(dir, { recursive: true, force: true });

    const dirBackup = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-falha-'));
    fs.copyFileSync(path.join(raiz, 'vps', 'backup.sh'),
      path.join(dirBackup, 'backup.sh'));
    fs.writeFileSync(path.join(dirBackup, '.env'), 'PAINEL_TOKEN=\n');
    const bin = path.join(dirBackup, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'docker'),
      '#!/usr/bin/env bash\nexit 1\n', { mode: 0o755 });
    const resultado = spawnSync('bash',
      [path.join(dirBackup, 'backup.sh')],
      { encoding: 'utf8',
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    const status = JSON.parse(fs.readFileSync(
      path.join(dirBackup, 'backup-status', 'status.json'), 'utf8'));
    ok(resultado.status !== 0 && status.resultado === 'falha',
      'backup.sh que falha grava status=falha para o painel alertar');
    fs.rmSync(dirBackup, { recursive: true, force: true });
  }

  {
    const raiz = path.join(__dirname, '..', '..');
    const simulacao = execFileSync('bash',
      [path.join(raiz, 'vps', 'instalar-backup-drive.sh'), '--simular'],
      { encoding: 'utf8' });
    ok(/Google Drive via rclone/.test(simulacao) &&
       /SEM link e SEM compartilhamento/.test(simulacao) &&
       /SIMULAÇÃO: nada foi alterado/.test(simulacao),
      'backup no Drive: plano privado via rclone, simulação não altera');
  }

  // 9) Redefinir senha esquecida do painel: stub de Docker, sem VPS
  // real. Sucesso troca só o hash; erro de digitação não muda nada;
  // falha ao recriar restaura o .env anterior (falha fechada).
  {
    const raiz = path.join(__dirname, '..', '..');
    const hashAntigo = `scrypt:${'0'.repeat(32)}:${'1'.repeat(128)}`;
    const envOriginal =
      '# comentário preservado\n' +
      'PAINEL_USUARIO=admin\n' +
      `PAINEL_SENHA_HASH=${hashAntigo}\n` +
      'OUTRA_VARIAVEL=preservar\n';

    function montarRedefinicao(conteudoEnv = envOriginal, upExit = '0') {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'redefinir-senha-'));
      const bin = path.join(dir, 'bin');
      fs.mkdirSync(bin);
      fs.copyFileSync(path.join(raiz, 'vps', 'redefinir-senha-painel.sh'),
        path.join(dir, 'redefinir-senha-painel.sh'));
      fs.writeFileSync(path.join(dir, '.env'), conteudoEnv, { mode: 0o640 });
      fs.writeFileSync(path.join(bin, 'docker'), [
        '#!/usr/bin/env bash',
        'printf "%s\\n" "$*" >> "$DOCKER_STUB_LOG"',
        'if [ "$1 $2" = "compose version" ]; then exit 0; fi',
        'if [ "$1 $2 $3" = "compose config --services" ]; then',
        '  printf "banco\\npainel-api\\npainel-web\\n"; exit 0; fi',
        'if [ "$1 $2" = "compose up" ]; then',
        '  exit "${DOCKER_STUB_UP_EXIT:-0}"; fi',
        'if [ "$1" = "inspect" ]; then echo true; exit 0; fi',
        'exit 99',
        '',
      ].join('\n'), { mode: 0o755 });
      const logDocker = path.join(dir, 'docker.log');
      const executar = (entrada) => spawnSync('bash',
        [path.join(dir, 'redefinir-senha-painel.sh')],
        { encoding: 'utf8', input: entrada,
          env: { ...process.env,
            PATH: `${bin}:${process.env.PATH}`,
            DOCKER_STUB_LOG: logDocker,
            DOCKER_STUB_UP_EXIT: upExit } });
      const backups = () => fs.readdirSync(dir)
        .filter((nome) => nome.startsWith('.env.antes-redefinir-senha-'));
      return { dir, logDocker, executar, backups };
    }

    const senhaTeste = 'nova-senha-de-teste-123';
    const sucesso = montarRedefinicao();
    const rSucesso = sucesso.executar(`${senhaTeste}\n${senhaTeste}\n`);
    const envNovo = fs.readFileSync(path.join(sucesso.dir, '.env'), 'utf8');
    const hashNovo = /^PAINEL_SENHA_HASH=(.+)$/m.exec(envNovo)[1];
    const backupsSucesso = sucesso.backups();
    const logSucesso = fs.readFileSync(sucesso.logDocker, 'utf8');
    ok(rSucesso.status === 0 &&
       /^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/.test(hashNovo) &&
       !hashNovo.includes('$') && conferirSenha(senhaTeste, hashNovo) &&
       envNovo.replace(hashNovo, hashAntigo) === envOriginal &&
       backupsSucesso.length === 1 &&
       fs.readFileSync(path.join(sucesso.dir, backupsSucesso[0]), 'utf8') ===
         envOriginal &&
       (fs.statSync(path.join(sucesso.dir, '.env')).mode & 0o777) === 0o600 &&
       (fs.statSync(path.join(sucesso.dir, backupsSucesso[0])).mode &
         0o777) === 0o600,
      'redefinir senha: troca só PAINEL_SENHA_HASH, backup e .env em 600');
    ok(!`${rSucesso.stdout}\n${rSucesso.stderr}`.includes(senhaTeste) &&
       !`${rSucesso.stdout}\n${rSucesso.stderr}`.includes(hashNovo) &&
       logSucesso.includes(
         'compose up -d --no-deps --force-recreate painel-api') &&
       !/^compose up .*?(painel-web|waha|n8n|banco)/m.test(logSucesso),
      'redefinir senha: não imprime senha/hash e recria só painel-api');
    fs.rmSync(sucesso.dir, { recursive: true, force: true });

    for (const [nome, entrada] of [
      ['curta', 'curta\ncurta\n'],
      ['diferente', `${senhaTeste}\noutra-senha-de-teste-456\n`],
    ]) {
      const caso = montarRedefinicao();
      const r = caso.executar(entrada);
      const log = fs.existsSync(caso.logDocker)
        ? fs.readFileSync(caso.logDocker, 'utf8') : '';
      ok(r.status === 1 &&
         fs.readFileSync(path.join(caso.dir, '.env'), 'utf8') === envOriginal &&
         caso.backups().length === 0 && !log.includes('compose up'),
        `redefinir senha ${nome}: recusa sem alterar .env nem recriar`);
      fs.rmSync(caso.dir, { recursive: true, force: true });
    }

    const duplicado = montarRedefinicao(
      `${envOriginal}PAINEL_SENHA_HASH=${hashAntigo}\n`);
    const rDuplicado = duplicado.executar(`${senhaTeste}\n${senhaTeste}\n`);
    ok(rDuplicado.status === 1 &&
       fs.readFileSync(path.join(duplicado.dir, '.env'), 'utf8') ===
         `${envOriginal}PAINEL_SENHA_HASH=${hashAntigo}\n` &&
       duplicado.backups().length === 0,
      'redefinir senha: hash duplicado no .env falha fechado');
    fs.rmSync(duplicado.dir, { recursive: true, force: true });

    const falhaDocker = montarRedefinicao(envOriginal, '1');
    const rFalha = falhaDocker.executar(`${senhaTeste}\n${senhaTeste}\n`);
    const logFalha = fs.readFileSync(falhaDocker.logDocker, 'utf8');
    ok(rFalha.status === 1 &&
       fs.readFileSync(path.join(falhaDocker.dir, '.env'), 'utf8') ===
         envOriginal &&
       falhaDocker.backups().length === 1 &&
       (logFalha.match(/^compose up /gm) || []).length === 2 &&
       !`${rFalha.stdout}\n${rFalha.stderr}`.includes(senhaTeste) &&
       !`${rFalha.stdout}\n${rFalha.stderr}`.includes('scrypt:'),
      'redefinir senha: falha ao recriar restaura .env e não vaza segredo');
    fs.rmSync(falhaDocker.dir, { recursive: true, force: true });
  }

  // 10) Atualizar com imagem inexistente / tela 404 na raiz (erros
  // reais de 21/12/2026): tag fixada devlikeapro/waha:2025.10.4 não
  // existe e o atualizar.sh removeu o painel antigo antes de falhar;
  // depois, a raiz do painel-web respondeu 404 (try_files sem $uri/).
  // Stub de Docker/curl, sem VPS real.
  {
    const raiz = path.join(__dirname, '..', '..');

    function montarAtualizacao(opcoes = {}) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atualizar-'));
      const bin = path.join(dir, 'bin');
      fs.mkdirSync(bin);
      fs.copyFileSync(path.join(raiz, 'vps', 'atualizar.sh'),
        path.join(dir, 'atualizar.sh'));
      fs.writeFileSync(path.join(dir, '.env'),
        'BANCO_SENHA=senha-de-teste\nPAINEL_URL=http://painel-api:8080\n',
        { mode: 0o600 });
      fs.writeFileSync(path.join(bin, 'docker'), [
        '#!/usr/bin/env bash',
        'printf "%s\\n" "$*" >> "$DOCKER_STUB_LOG"',
        'case "$*" in',
        '  "container inspect "*) exit 0 ;;',
        '  "inspect -f {{.State.Health.Status}} cardgraf-banco")',
        '    echo healthy; exit 0 ;;',
        '  "inspect -f "*) echo "imagem-atual sha256:abc"; exit 0 ;;',
        '  "compose images -q "*) echo "sha256:painel"; exit 0 ;;',
        '  "tag "*) exit 0 ;;',
        '  "compose config") exit 0 ;;',
        '  "compose config waha")',
        '    printf "services:\\n  waha:\\n    image: %s\\n" "$STUB_IMAGEM_WAHA"',
        '    exit 0 ;;',
        '  "compose config n8n")',
        '    printf "services:\\n  n8n:\\n    image: n8nio/n8n:1.123.104\\n"',
        '    exit 0 ;;',
        '  "compose config banco")',
        '    printf "services:\\n  banco:\\n    image: postgres:16.4-alpine\\n"',
        '    exit 0 ;;',
        '  "image inspect "*) exit 1 ;;',
        '  "pull "*) exit "${STUB_PULL_EXIT:-0}" ;;',
        '  "compose build painel-api painel-web")',
        '    exit "${STUB_BUILD_EXIT:-0}" ;;',
        '  "compose up -d banco") exit 0 ;;',
        '  "compose up -d painel-api painel-web") exit 0 ;;',
        '  "stop cardgraf-painel") exit 0 ;;',
        '  "rm cardgraf-painel") exit 0 ;;',
        '  *) echo "stub nao conhece: $*" >&2; exit 99 ;;',
        'esac',
        '',
      ].join('\n'), { mode: 0o755 });
      fs.writeFileSync(path.join(bin, 'curl'), [
        '#!/usr/bin/env bash',
        'printf "curl %s\\n" "$*" >> "$DOCKER_STUB_LOG"',
        'exit 0',
        '',
      ].join('\n'), { mode: 0o755 });
      const logDocker = path.join(dir, 'docker.log');
      const executar = () => spawnSync('bash',
        [path.join(dir, 'atualizar.sh'), '--sem-backup'],
        { encoding: 'utf8',
          env: { ...process.env,
            PATH: `${bin}:${process.env.PATH}`,
            DOCKER_STUB_LOG: logDocker,
            STUB_IMAGEM_WAHA: opcoes.imagemWaha ||
              'devlikeapro/waha:latest-2026.11.1',
            STUB_PULL_EXIT: opcoes.pullExit || '0',
            STUB_BUILD_EXIT: opcoes.buildExit || '0' } });
      const log = () => fs.existsSync(logDocker)
        ? fs.readFileSync(logDocker, 'utf8') : '';
      return { dir, executar, log };
    }

    const semImagem = montarAtualizacao({
      imagemWaha: 'devlikeapro/waha:2025.10.4', pullExit: '1' });
    const rSemImagem = semImagem.executar();
    const logSemImagem = semImagem.log();
    ok(rSemImagem.status === 1 &&
       rSemImagem.stderr.includes('devlikeapro/waha:2025.10.4') &&
       rSemImagem.stderr.includes('WAHA_IMAGE') &&
       rSemImagem.stderr.includes('docker inspect cardgraf-waha') &&
       /Nada foi parado nem removido/.test(rSemImagem.stderr),
      'atualizar: imagem inexistente para no pré-voo nomeando imagem e correção');
    ok(!logSemImagem.includes('stop cardgraf-painel') &&
       !logSemImagem.includes('rm cardgraf-painel') &&
       !logSemImagem.includes('compose up') &&
       !logSemImagem.includes('compose build'),
      'atualizar: pré-voo que falha não remove cardgraf-painel nem sobe nada');
    fs.rmSync(semImagem.dir, { recursive: true, force: true });

    const buildQuebrado = montarAtualizacao({ buildExit: '1' });
    const rBuild = buildQuebrado.executar();
    ok(rBuild.status === 1 &&
       /PRÉ-VOO FALHOU: a construção do painel/.test(rBuild.stderr) &&
       !buildQuebrado.log().includes('stop cardgraf-painel') &&
       !buildQuebrado.log().includes('rm cardgraf-painel') &&
       !buildQuebrado.log().includes('compose up'),
      'atualizar: build quebrado para no pré-voo sem derrubar o painel');
    fs.rmSync(buildQuebrado.dir, { recursive: true, force: true });

    const feliz = montarAtualizacao();
    const rFeliz = feliz.executar();
    const logFeliz = feliz.log();
    ok(rFeliz.status === 0 &&
       /Pré-voo ok/.test(rFeliz.stdout) && /Pronto\. Painel atualizado/.test(rFeliz.stdout) &&
       logFeliz.indexOf('pull devlikeapro/waha:latest-2026.11.1') <
         logFeliz.indexOf('stop cardgraf-painel') &&
       logFeliz.indexOf('compose build painel-api painel-web') <
         logFeliz.indexOf('stop cardgraf-painel') &&
       logFeliz.includes('compose up -d painel-api painel-web') &&
       logFeliz.includes('curl -fs http://127.0.0.1:8080/healthz') &&
       logFeliz.includes('curl -fs http://127.0.0.1:8080/') &&
       fs.existsSync(path.join(feliz.dir, '.versao-anterior')),
      'atualizar: caminho feliz confere/constrói antes de remover e pede a raiz');
    fs.rmSync(feliz.dir, { recursive: true, force: true });

    const ler = (...partes) =>
      fs.readFileSync(path.join(raiz, ...partes), 'utf8');
    const composeVps = ler('vps', 'compose.yaml');
    const composeNotebook = ler('notebook', 'compose.yaml');
    const envExemplo = ler('.env.example');
    const instalarNotebook = ler('notebook', 'instalar.sh');
    ok([composeVps, composeNotebook, envExemplo, instalarNotebook]
         .every((t) => t.includes('devlikeapro/waha:latest-2026.11.1')) &&
       !/image:.*waha:2025\.10\.4/.test(composeVps + composeNotebook) &&
       !envExemplo.includes('WAHA_IMAGE=devlikeapro/waha:2025.10.4') &&
       composeVps.includes('n8nio/n8n:1.123.104') &&
       composeVps.includes('postgres:16.4-alpine') &&
       ler('vps', 'compose.publico.yaml').includes('caddy:2.8.4-alpine') &&
       ler('vps', 'compose.cloudflare.yaml')
         .includes('cloudflare/cloudflared:2025.11.1') &&
       ler('painel', 'web', 'Dockerfile').includes('nginx:1.27.3-alpine') &&
       ler('painel', 'api', 'Dockerfile').includes('node:22.14-alpine'),
      'tags fixadas: WAHA latest-AAAA.M.D real e demais versões conferidas');

    // Raiz do painel-web: simula a semântica do try_files do nginx
    // contra os arquivos reais da tela. Sem $uri/ (config antiga),
    // "/" caía no =404 mesmo com index.html presente.
    const nginxConf = ler('painel', 'web', 'nginx.conf');
    const tryFiles = /location \/ \{[^}]*try_files ([^;]+);/s
      .exec(nginxConf)[1].trim().split(/\s+/);
    const arquivosWeb = new Set(fs.readdirSync(path.join(raiz, 'painel', 'web')));
    // Módulos da tela em js/ (Etapa 4) entram no mesmo mapa.
    for (const m of fs.readdirSync(path.join(raiz, 'painel', 'web', 'js'))) {
      arquivosWeb.add(`js/${m}`);
    }
    const resolver = (uri) => {
      for (const token of tryFiles) {
        if (token === '$uri' && arquivosWeb.has(uri.slice(1))) return 200;
        if (token === '$uri/' && uri.endsWith('/') &&
            /index index\.html;/.test(nginxConf) &&
            arquivosWeb.has('index.html')) return 200;
        if (token === '/index.html' && arquivosWeb.has('index.html')) return 200;
        if (token === '=404') return 404;
      }
      return 404;
    };
    const modulosWeb = ['comum', 'inicio', 'fila', 'historico',
      'mensagem', 'promocoes', 'seguranca', 'navegacao'];
    const indexModulos = ler('painel', 'web', 'index.html');
    const posicoes = modulosWeb.map((m) =>
      indexModulos.indexOf(`src="js/${m}.js?v=`));
    ok(resolver('/') === 200 &&
       modulosWeb.every((m) => resolver(`/js/${m}.js`) === 200) &&
       resolver('/app.js') === 404 &&
       resolver('/nao-existe.js') === 404 &&
       posicoes.every((p) => p >= 0) &&
       posicoes.every((p, i) => i === 0 || p > posicoes[i - 1]) &&
       ler('painel', 'web', 'Dockerfile')
         .includes('COPY web/js /usr/share/nginx/html/js') &&
       nginxConf.includes('location /api/') &&
       nginxConf.includes('proxy_pass http://painel-api:8080'),
      'painel-web: raiz "/" serve index.html, módulos js/ por aba na ordem (comum primeiro, navegação por último), asset ausente é 404, /api proxia');

    // Ícone da aba (pedido da Suelen, 25/12/2026): favicon CG do
    // Sistema CardGraf presente, ligado no index.html com versão na
    // URL (cache) e copiado para a imagem do painel-web.
    const indexHtml = ler('painel', 'web', 'index.html');
    const dockerfileWeb = ler('painel', 'web', 'Dockerfile');
    ok(resolver('/favicon.svg') === 200 &&
       resolver('/favicon-16.png') === 200 &&
       resolver('/favicon-32.png') === 200 &&
       indexHtml.includes('rel="icon" type="image/svg+xml" href="favicon.svg?v=') &&
       indexHtml.includes('sizes="32x32" href="favicon-32.png?v=') &&
       indexHtml.includes('sizes="16x16" href="favicon-16.png?v=') &&
       dockerfileWeb.includes('web/favicon.svg') &&
       dockerfileWeb.includes('web/favicon-16.png') &&
       dockerfileWeb.includes('web/favicon-32.png') &&
       nginxConf.includes('Cache-Control "no-store"'),
      'painel-web: favicon CG ligado no index, na imagem e sem cache velho');
  }

  // Janela de envio customizada: promoção e reserva fora dela não
  // enviam nem consomem limite; dentro dela, a decisão libera.
  // Relógio de teste: segunda 9h Recife.
  {
    const { repositorio, envios } = await montar();
    repositorio.estado.config.janelaEnvio =
      { diasSemana: [2, 3], horaInicio: 18, horaFim: 21 }; // ter/qua à noite
    let enviou = 0;
    const waha = {
      status: async () => ({ alcancavel: true, status: 'WORKING',
        numeroConfere: true }),
      conferirWhatsApp: async () => ({ existe: true, chatId: 'x@c.us' }),
      enviarMensagem: async () => { enviou++; },
    };
    const promocoes = criarServicoPromocoes(
      { config: CONFIG, repositorio, waha, resposta: null, envios },
      { dormir: async () => {} });
    const lista = promocoes.criarLista({ nome: 'Fora da janela',
      mensagem: 'Promoção de teste com mensagem longa o bastante!',
      numeros: ['5581988887777'], invalidos: [], duplicados: 0,
      anexo: null, removerAnexo: false }).lista;
    let erro = null;
    try { await promocoes.executarLista(lista.id); } catch (e) { erro = e; }
    ok(erro && erro.codigo === 'FORA_DA_JANELA' &&
       /ter, qua, 18h–21h/.test(erro.message) && enviou === 0 &&
       (await envios.usoHoje()).totalHoje === 0,
      'promoção fora da janela customizada não envia nem consome limite');
    const reserva = await envios.reservar({ origem: 'prospeccao',
      referenciaId: 42, telefone: '5581977776666' });
    ok(!reserva.permitido && reserva.motivo === 'fora_da_janela',
      'reserva central recusa fora da janela (defesa do workflow)');
    const decisaoFora = await envios.decisaoEnvio();
    ok(decisaoFora.dentroDaJanela === false &&
       decisaoFora.podeEnviarReal === false &&
       decisaoFora.janelaEnvio.descricao === 'ter, qua, 18h–21h',
      'decisão de envio expõe janela e dentro/fora ao workflow');
    // Janela que inclui segunda 9h: volta a permitir.
    repositorio.estado.config.janelaEnvio =
      { diasSemana: [1], horaInicio: 8, horaFim: 18 };
    const decisaoDentro = await envios.decisaoEnvio();
    const reservaDentro = await envios.reservar({ origem: 'prospeccao',
      referenciaId: 43, telefone: '5581977776666' });
    ok(decisaoDentro.dentroDaJanela === true && reservaDentro.permitido,
      'dentro da janela customizada a reserva volta a ser permitida');
    const dadosPromo = await promocoes.dadosPromocoes();
    ok(dadosPromo.janelaEnvio.dentroDaJanela === true &&
       dadosPromo.janelaEnvio.descricao === 'seg, 8h–18h',
      'aba Promoções expõe janela atual e dentro/fora');
  }

  // Sessão do WhatsApp com WAHA mock: start/stop/restart, reconectar
  // conforme o status, QR só em SCAN_QR_CODE e chave nunca na saída.
  {
    const chamadas = [];
    let statusMock = 'STOPPED';
    const PNG_QR = Buffer.from(
      '89504e470d0a1a0a0000000d49484452', 'hex');
    const wahaMock = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://mock');
      chamadas.push({ metodo: req.method, caminho: url.pathname,
        chave: req.headers['x-api-key'] });
      if (req.method === 'GET' && url.pathname === '/api/sessions/default') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: statusMock,
          me: statusMock === 'WORKING' ? { id: '558199990000@c.us' } : null }));
      }
      const controle = /^\/api\/sessions\/default\/(start|stop|restart)$/
        .exec(url.pathname);
      if (req.method === 'POST' && controle) {
        statusMock = controle[1] === 'stop' ? 'STOPPED' : 'SCAN_QR_CODE';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true }));
      }
      if (url.pathname === '/api/sessions/default/auth/qr') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        return res.end(PNG_QR);
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ message: 'rota mock desconhecida' }));
    });
    await new Promise(r => wahaMock.listen(0, '127.0.0.1', r));
    const cliente = criarClienteWaha({
      wahaUrl: `http://127.0.0.1:${wahaMock.address().port}`,
      wahaApiKey: 'chave-mock-sessao', wahaSessao: 'default',
      numeroEsperado: '5581999990000', painelToken: 'token-mock',
    });
    const sessao = criarServicoSessaoWhatsapp({ waha: cliente });
    try {
      const parada = await sessao.status();
      ok(parada.status === 'STOPPED' && parada.aguardandoQr === false &&
         !JSON.stringify(parada).includes('chave-mock-sessao'),
        'status da sessão sai sem a chave do WAHA');
      let erroQr = null;
      try { await sessao.qrCode(); } catch (e) { erroQr = e; }
      ok(erroQr && erroQr.codigo === 'QR_INDISPONIVEL' &&
         /STOPPED/.test(erroQr.message),
        'QR fora de SCAN_QR_CODE é recusado nomeando o status');
      // Reconectar com sessão parada = start; vira SCAN_QR_CODE.
      const reconectada = await sessao.controlar('reconectar');
      ok(reconectada.acaoEfetiva === 'iniciar' &&
         reconectada.sessao.status === 'SCAN_QR_CODE' &&
         reconectada.sessao.aguardandoQr === true,
        'reconectar sessão parada inicia e aguarda QR');
      const qr = await sessao.qrCode();
      ok(qr.tipoMime === 'image/png' && qr.dados.equals(PNG_QR) &&
         chamadas.at(-1).chave === 'chave-mock-sessao',
        'QR vem do WAHA com a chave só no cabeçalho interno');
      // Reconectar aguardando QR = restart (QR novo).
      const deNovo = await sessao.controlar('reconectar');
      ok(deNovo.acaoEfetiva === 'reiniciar' &&
         chamadas.some(c => c.caminho === '/api/sessions/default/restart'),
        'reconectar aguardando QR reinicia a sessão');
      const paradaDeNovo = await sessao.controlar('parar');
      ok(paradaDeNovo.sessao.status === 'STOPPED' &&
         chamadas.some(c => c.caminho === '/api/sessions/default/stop'),
        'parar chama stop do WAHA e reflete o status');
      const iniciada = await sessao.controlar('iniciar');
      ok(iniciada.acaoEfetiva === 'iniciar' &&
         chamadas.some(c => c.caminho === '/api/sessions/default/start'),
        'iniciar chama start do WAHA');
      ok(chamadas.every(c => c.chave === 'chave-mock-sessao'),
        'toda chamada ao WAHA leva a chave no cabeçalho, nunca na URL');
    } finally { wahaMock.close(); }

    // WAHA fora do ar: erro nomeado, sem vazar a chave.
    const clienteFora = criarClienteWaha({
      wahaUrl: 'http://127.0.0.1:1', wahaApiKey: 'chave-mock-sessao',
      wahaSessao: 'default', numeroEsperado: '5581999990000',
      painelToken: 'token-mock',
    });
    const sessaoFora = criarServicoSessaoWhatsapp({ waha: clienteFora });
    let erroFora = null;
    try { await sessaoFora.controlar('iniciar'); } catch (e) { erroFora = e; }
    ok(erroFora && erroFora.codigo === 'WAHA_INDISPONIVEL' &&
       /WAHA fora do ar/.test(erroFora.message) &&
       !erroFora.message.includes('chave-mock-sessao'),
      'WAHA fora do ar ao iniciar: erro nomeado sem vazar a chave');
    let erroQrFora = null;
    try { await sessaoFora.qrCode(); } catch (e) { erroQrFora = e; }
    ok(erroQrFora && erroQrFora.codigo === 'WAHA_INDISPONIVEL',
      'WAHA fora do ar ao buscar QR: erro nomeado');
    const statusFora = await sessaoFora.status();
    ok(statusFora.alcancavel === false && statusFora.status === null,
      'status com WAHA fora do ar mostra inalcançável, sem quebrar');
  }

  // 11) Vigia de atualização automática (25/12/2026): repositório git
  // local faz o papel do GitHub; atualizar.sh do repo é um stub que
  // deixa marca. Sem rede, sem VPS real.
  {
    const raiz = path.join(__dirname, '..', '..');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vigia-'));
    const repo = path.join(dir, 'repo');
    const projeto = path.join(dir, 'projeto');
    const git = (cwd, args) => execFileSync('git', args, {
      cwd, encoding: 'utf8',
      env: { ...process.env, GIT_AUTHOR_NAME: 'Teste',
        GIT_AUTHOR_EMAIL: 'teste@exemplo.invalid',
        GIT_COMMITTER_NAME: 'Teste',
        GIT_COMMITTER_EMAIL: 'teste@exemplo.invalid' } });
    fs.mkdirSync(path.join(repo, 'vps'), { recursive: true });
    fs.mkdirSync(path.join(repo, 'painel'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'vps', 'atualizar.sh'),
      '#!/usr/bin/env bash\ntouch "$(dirname "$0")/atualizado.marker"\n',
      { mode: 0o755 });
    fs.writeFileSync(path.join(repo, 'painel', 'versao.txt'), 'v2\n');
    git(repo, ['init', '-q', '-b', 'main']);
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-qm', 'feat: versao nova de teste']);
    const commitRepo = git(repo, ['rev-parse', 'HEAD']).trim();

    fs.mkdirSync(path.join(projeto, 'vps'), { recursive: true });
    fs.copyFileSync(path.join(raiz, 'vps', 'atualizar-do-github.sh'),
      path.join(projeto, 'vps', 'atualizar-do-github.sh'));
    fs.writeFileSync(path.join(projeto, 'vps', '.env'),
      'SEGREDO=nao-pode-ser-tocado\n', { mode: 0o600 });
    const rodarVigia = (extra = {}, args = []) => spawnSync('bash',
      [path.join(projeto, 'vps', 'atualizar-do-github.sh'), ...args],
      { encoding: 'utf8',
        env: { ...process.env, CARDGRAF_REPO_URL: repo, ...extra } });
    const estado = path.join(projeto, 'vps', '.atualizacao-automatica');

    // Dentro da janela (seg 10h): adia, não copia, não marca commit.
    const rJanela = rodarVigia(
      { ATUALIZACAO_DIA_SEMANA: '1', ATUALIZACAO_HORA: '10' });
    ok(rJanela.status === 0 &&
       /janela de envio/.test(rJanela.stdout) &&
       !fs.existsSync(path.join(projeto, 'painel', 'versao.txt')),
      'vigia: dentro da janela seg–sáb 8h–18h adia sem copiar nada');

    // Fora da janela (domingo): aplica, preserva .env, marca commit.
    const rAplica = rodarVigia(
      { ATUALIZACAO_DIA_SEMANA: '7', ATUALIZACAO_HORA: '10' });
    ok(rAplica.status === 0 &&
       fs.readFileSync(path.join(projeto, 'painel', 'versao.txt'), 'utf8') === 'v2\n' &&
       fs.existsSync(path.join(projeto, 'vps', 'atualizado.marker')) &&
       fs.readFileSync(path.join(projeto, 'vps', '.env'), 'utf8')
         .includes('nao-pode-ser-tocado') &&
       fs.readFileSync(path.join(estado, 'commit-aplicado'), 'utf8')
         .trim() === commitRepo,
      'vigia: fora da janela aplica, preserva .env e marca o commit');

    // Segundo ciclo: sem novidade, não reaplica.
    fs.rmSync(path.join(projeto, 'vps', 'atualizado.marker'));
    const rSem = rodarVigia(
      { ATUALIZACAO_DIA_SEMANA: '7', ATUALIZACAO_HORA: '11' });
    ok(rSem.status === 0 && /Sem novidade/.test(rSem.stdout) &&
       !fs.existsSync(path.join(projeto, 'vps', 'atualizado.marker')),
      'vigia: mesmo commit não reaplica');
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log(`\nFalhas: ${total} conferências passaram.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
