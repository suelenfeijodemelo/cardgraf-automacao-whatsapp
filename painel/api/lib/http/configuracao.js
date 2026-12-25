// CardGraf SG — configuração do painel validada na subida.
//
// Mesmo princípio do Sistema de Pedidos: configuração errada aparece na
// subida, com o nome da variável e o que fazer — não como erro misterioso
// no meio de um envio. Valor de segredo nunca é impresso, só o nome da
// variável. Falha fechada continua valendo: sem NUMERO_ESPERADO válido,
// nada é enviado; sem hash, login desativado; sem token, chamadas
// internas recusadas. O painel sobe mesmo incompleto (para a Suelen
// conseguir abrir e diagnosticar), mas avisa tudo que falta.
'use strict';

const path = require('node:path');
const { telefoneValido } = require('../domain/telefones');

function urlValida(valor) {
  try {
    const u = new URL(valor);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch { return false; }
}

// Lê o ambiente e devolve { config, avisos, erros }. `avisos` = falta
// algo opcional/esperado no instalador; `erros` = valor presente mas em
// formato inválido (tratado como não configurado, falha fechada).
function intervaloSegundos(valor, padrao) {
  if (valor === undefined || valor === '') return padrao;
  const n = Number(valor);
  return Number.isFinite(n) && n >= 0 ? n : padrao;
}

function carregarConfiguracao(env = process.env, diretorioBase = __dirname) {
  const avisos = [];
  const erros = [];

  let porta = Number(env.PORT || 8080);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
    erros.push(`PORT inválida ("${env.PORT}"): usando 8080. ` +
      'Confira a variável PORT no .env da VPS.');
    porta = 8080;
  }

  const urls = {};
  for (const [nome, padrao] of [['WAHA_URL', 'http://waha:3000'],
      ['GESTAO_URL', ''], ['N8N_URL', 'http://n8n:5678']]) {
    const bruto = String(env[nome] || padrao).replace(/\/$/, '');
    if (bruto && !urlValida(bruto)) {
      erros.push(`${nome} não é um endereço válido: confira a variável ` +
        `${nome} no .env da VPS (esperado algo como http://servico:porta).`);
    }
    urls[nome] = bruto;
  }

  let numeroEsperado = String(env.NUMERO_ESPERADO || '');
  if (numeroEsperado && !telefoneValido(numeroEsperado)) {
    erros.push('NUMERO_ESPERADO não é um telefone brasileiro válido ' +
      '(DDD + número): tratado como não configurado e nenhum envio ' +
      'será feito até corrigir no .env da VPS.');
    numeroEsperado = '';
  }
  let encaminhamentoNumero = String(env.ENCAMINHAMENTO_NUMERO || '');
  if (encaminhamentoNumero && !telefoneValido(encaminhamentoNumero)) {
    erros.push('ENCAMINHAMENTO_NUMERO não é um telefone brasileiro ' +
      'válido (DDD + número): tratado como não configurado; configure ' +
      'na aba Mensagem do painel ou corrija no .env da VPS.');
    encaminhamentoNumero = '';
  }

  const senhaHash = String(env.PAINEL_SENHA_HASH || '');
  if (senhaHash && !/^scrypt[:$][0-9a-f]+[:$][0-9a-f]+$/i.test(senhaHash)) {
    erros.push('PAINEL_SENHA_HASH está em formato não reconhecido: o ' +
      'login do painel não vai funcionar. Rode o instalador da VPS ou ' +
      'vps/corrigir-hash-painel.sh (ver docs/ERROS-E-CORRECOES.md).');
  }

  const config = Object.freeze({
    porta,
    // diretorioBase é a pasta da API (painel/api/ no repositório,
    // /app/api no container): a tela mora na pasta irmã web/ e os dados
    // locais em data/, nos dois ambientes sem configuração extra.
    diretorioDados: env.PAINEL_DATA_DIR ||
      path.join(diretorioBase, '..', 'data'),
    diretorioPublico: path.join(diretorioBase, '..', 'web'),
    // Produção: quem serve a tela é o container painel-web (nginx);
    // a API não serve estáticos. PAINEL_SERVIR_ESTATICO=true é só
    // fallback documentado para rodar local sem o container web.
    servirEstatico: String(env.PAINEL_SERVIR_ESTATICO || 'false') === 'true',
    wahaUrl: urls.WAHA_URL,
    wahaApiKey: String(env.WAHA_API_KEY || ''),
    wahaSessao: String(env.WAHA_SESSION || 'default'),
    numeroEsperado,
    gestaoUrl: urls.GESTAO_URL,
    gestaoUsuario: String(env.GESTAO_USUARIO || ''),
    gestaoSenha: String(env.GESTAO_SENHA || ''),
    n8nUrl: urls.N8N_URL,
    painelToken: String(env.PAINEL_TOKEN || ''),
    painelUsuario: String(env.PAINEL_USUARIO || 'admin'),
    painelSenhaHash: senhaHash,
    encaminhamentoNumero,
    // Token do webhook do WAHA: por padrão o mesmo token interno.
    wahaWebhookToken: String(env.WAHA_WEBHOOK_TOKEN || env.PAINEL_TOKEN || ''),
    cookieSeguro: String(env.PAINEL_COOKIE_SECURE || 'false') === 'true',
    // Banco de dados do painel (PostgreSQL). A URL vem montada pelo
    // compose a partir de BANCO_SENHA; o valor nunca é impresso.
    databaseUrl: String(env.DATABASE_URL || ''),
    // Só para testes automatizados rodarem sem PostgreSQL.
    bancoMemoria: String(env.PAINEL_BANCO_MEMORIA || '') === '1',
    // Pausa entre envios de promoção: mesmos INTERVALO_* do workflow
    // (60–120s no .env da VPS). Padrão seguro se a variável faltar.
    intervaloMinSegundos: intervaloSegundos(env.INTERVALO_MIN_SEGUNDOS, 60),
    intervaloMaxSegundos: intervaloSegundos(env.INTERVALO_MAX_SEGUNDOS, 120),
    // Só para teste automatizado fixar o relógio (horário comercial).
    // Nunca configurar na VPS: sem ela, vale o relógio de verdade.
    relogioTeste: String(env.PAINEL_RELOGIO_TESTE || ''),
    // Alertas por e-mail (Brevo, fase 1): chave SÓ no .env da VPS,
    // remetente/destinatário configuráveis. Sem os três, o alerta
    // fica no painel/auditoria (falha fechada, documentada).
    brevoApiKey: String(env.BREVO_API_KEY || ''),
    brevoUrl: String(env.BREVO_URL || ''), // só p/ teste/mock local
    alertaEmailRemetente: String(env.ALERTA_EMAIL_REMETENTE || ''),
    alertaEmailRemetenteNome: String(env.ALERTA_EMAIL_REMETENTE_NOME || ''),
    // Destinatário padrão definido pela dona em 21/12/2026 (não é
    // segredo); ALERTA_EMAIL_DESTINO no .env troca quando quiser.
    alertaEmailDestinatario: String(env.ALERTA_EMAIL_DESTINO ||
      env.ALERTA_EMAIL_DESTINATARIO || 'suelenfeijodesigner@gmail.com'),
    // Arquivo de status do backup (escrito por vps/backup.sh, montado
    // somente-leitura no painel-api): é como o painel sabe que o
    // backup falhou mesmo se ele estava fora do ar na hora.
    backupStatusArquivo: String(env.BACKUP_STATUS_ARQUIVO ||
      '/backup-status/status.json'),
    // Conferência periódica de saúde/alertas (minutos; 0 desliga).
    alertasIntervaloMinutos: intervaloSegundos(
      env.PAINEL_ALERTAS_INTERVALO_MINUTOS, 15),
  });

  if (!config.databaseUrl && !config.bancoMemoria) {
    erros.push('DATABASE_URL não configurada — o painel guarda os ' +
      'dados no PostgreSQL e não sobe sem banco. Na VPS já instalada, ' +
      'rode ./atualizar-banco.sh (ver docs/INSTALACAO-VPS.md).');
  }
  if (config.databaseUrl && !/^postgres(ql)?:\/\//.test(config.databaseUrl)) {
    erros.push('DATABASE_URL não parece uma URL de PostgreSQL ' +
      '(esperado postgres://usuario:senha@banco:5432/base): confira a ' +
      'variável no .env/compose, sem compartilhar a senha.');
  }
  if (!config.painelSenhaHash) {
    avisos.push('PAINEL_SENHA_HASH não configurado — login do painel ' +
      'desativado. Rode o instalador da VPS para definir a senha.');
  }
  if (!config.painelToken) {
    avisos.push('PAINEL_TOKEN não configurado — chamadas internas do ' +
      'workflow serão recusadas.');
  }
  if (!config.wahaApiKey) {
    avisos.push('WAHA_API_KEY não configurada — o painel não consegue ' +
      'falar com o WAHA (status, teste de fluxo e resposta automática).');
  }
  if (!config.numeroEsperado) {
    avisos.push('NUMERO_ESPERADO não configurado — nenhum envio será ' +
      'feito (falha fechada) até informar o número da automação.');
  }
  for (const [nome, valor] of [
      ['ALERTA_EMAIL_REMETENTE', config.alertaEmailRemetente],
      ['ALERTA_EMAIL_DESTINO', config.alertaEmailDestinatario]]) {
    if (valor && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(valor)) {
      erros.push(`${nome} não parece um e-mail válido: alertas por ` +
        'e-mail ficam desativados até corrigir no .env da VPS.');
    }
  }
  if ((config.brevoApiKey || config.alertaEmailRemetente) &&
      !(config.brevoApiKey && config.alertaEmailRemetente)) {
    avisos.push('Alertas por e-mail incompletos: defina BREVO_API_KEY ' +
      'e ALERTA_EMAIL_REMETENTE no .env da VPS (destinatário padrão ' +
      'já definido). Sem os dois, o alerta fica só no painel/auditoria.');
  }
  if (!config.gestaoUrl || !config.gestaoUsuario || !config.gestaoSenha) {
    avisos.push('GESTAO_URL/GESTAO_USUARIO/GESTAO_SENHA incompletos — ' +
      'fila, mensagem das lojas e marcações no sistema de gestão ' +
      'ficam indisponíveis.');
  }

  return { config, avisos, erros };
}

module.exports = { carregarConfiguracao, urlValida };
