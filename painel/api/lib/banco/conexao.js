// CardGraf SG — conexão com o PostgreSQL do painel.
//
// Por que o driver `pg` é a única dependência do painel: falar o
// protocolo do PostgreSQL (com autenticação SCRAM-SHA-256) na mão seria
// frágil e arriscado para a VPS dela; o `pg` é o driver padrão do Node,
// pequeno e sem código nativo. Alternativas avaliadas em 21/12/2026:
// - node:sqlite (embutido): é banco de verdade, mas fica num arquivo e
//   a Suelen pediu banco como o do Sistema de Pedidos (PostgreSQL).
// - escrever o protocolo na mão: zero dependência, risco alto.
// A senha do banco nunca aparece em log nem em mensagem de erro.
'use strict';

const { RepositorioPostgres, RepositorioMemoria } = require('./repositorio');

function mascararUrlBanco(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.username}:***@${u.hostname}:${u.port || 5432}${u.pathname}`;
  } catch {
    return '(DATABASE_URL inválida)';
  }
}

// Cria o repositório a partir da configuração:
// - DATABASE_URL definida: PostgreSQL de verdade.
// - PAINEL_BANCO_MEMORIA=1: só testes automatizados, sem banco.
// - Nenhum dos dois: erro claro nomeando o que falta (produção não
//   volta para arquivo de estado em silêncio).
function criarRepositorio({ databaseUrl, bancoMemoria, log = console } = {}) {
  if (bancoMemoria) {
    log.log('[banco] repositório em memória (somente testes).');
    return new RepositorioMemoria();
  }
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL não configurada: o painel agora guarda os dados no ' +
      'PostgreSQL (serviço "banco" do compose) e não usa mais arquivo de ' +
      'estado. Confira o .env da VPS (ver docs/INSTALACAO-VPS.md).');
  }
  let Pool;
  try {
    ({ Pool } = require('pg'));
  } catch {
    throw new Error(
      'Driver "pg" não instalado no painel. Reconstrua a imagem: ' +
      'docker compose up -d --build painel');
  }
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 5,
    connectionTimeoutMillis: 10000,
  });
  pool.on('error', (erro) => {
    log.error(`[banco] erro na conexão com ${mascararUrlBanco(databaseUrl)}: ${erro.message}`);
  });
  log.log(`[banco] PostgreSQL em ${mascararUrlBanco(databaseUrl)}`);
  return new RepositorioPostgres(pool, { log });
}

// Espera o banco responder (o compose também tem healthcheck, mas a
// subida do painel não depende só dele). Erro final nomeia a causa sem
// expor a senha.
async function esperarBanco(repositorio, { tentativas = 30, esperaMs = 2000, log = console } = {}) {
  let ultimoErro;
  for (let i = 1; i <= tentativas; i++) {
    try {
      await repositorio.preparar();
      return;
    } catch (erro) {
      ultimoErro = erro;
      if (i === 1 || i % 5 === 0) {
        log.log(`[banco] aguardando o PostgreSQL responder (tentativa ${i}/${tentativas})...`);
      }
      await new Promise((r) => setTimeout(r, esperaMs));
    }
  }
  throw new Error(
    `PostgreSQL não respondeu após ${tentativas} tentativas: ${ultimoErro.message}. ` +
    'Confira o serviço "banco" (docker compose ps / logs banco).');
}

module.exports = { criarRepositorio, esperarBanco, mascararUrlBanco };
