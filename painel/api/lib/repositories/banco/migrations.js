// CardGraf SG — migrations SQL numeradas do painel (decisão da Suelen em 21/12/2026:
// banco de dados de verdade, como no Sistema de Pedidos CardGraf).
//
// Regras, iguais às do sistema:
// - Arquivos em painel/api/migrations/, nome NNN-descricao.sql, em ordem.
// - Migration aplicada não se edita: correção vira a próxima migration.
// - Cada migration roda numa transação: ou entra inteira, ou não entra.
// - A tabela schema_migrations guarda o que já foi aplicado; rodar de
//   novo na subida do painel é seguro (idempotente).
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const PASTA_PADRAO = path.join(__dirname, '..', '..', '..', 'migrations');

function listarMigrations(pasta = PASTA_PADRAO) {
  return fs.readdirSync(pasta)
    .filter((nome) => /^\d{3}-.+\.sql$/.test(nome))
    .sort()
    .map((nome) => ({
      versao: nome.slice(0, 3),
      nome,
      sql: fs.readFileSync(path.join(pasta, nome), 'utf8'),
    }));
}

// cliente: qualquer objeto com query(texto, params) e, para transação,
// connect() devolvendo um cliente com query/release (interface do `pg`).
// Nos testes entra um banco temporário fiel (pg-mem) com a mesma cara.
async function aplicarMigrations(pool, { pasta, log = console } = {}) {
  const migrations = listarMigrations(pasta);
  const cliente = await pool.connect();
  try {
    await cliente.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      versao TEXT PRIMARY KEY,
      nome TEXT NOT NULL,
      aplicada_em TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const { rows } = await cliente.query('SELECT versao FROM schema_migrations');
    const aplicadas = new Set(rows.map((r) => r.versao));
    const novas = [];
    for (const migration of migrations) {
      if (aplicadas.has(migration.versao)) continue;
      await cliente.query('BEGIN');
      try {
        await cliente.query(migration.sql);
        await cliente.query(
          'INSERT INTO schema_migrations (versao, nome) VALUES ($1, $2)',
          [migration.versao, migration.nome]);
        await cliente.query('COMMIT');
      } catch (erro) {
        await cliente.query('ROLLBACK').catch(() => {});
        throw new Error(
          `Migration ${migration.nome} falhou e foi desfeita: ${erro.message}`);
      }
      novas.push(migration.nome);
      log.log(`[banco] migration aplicada: ${migration.nome}`);
    }
    return novas;
  } finally {
    cliente.release();
  }
}

module.exports = { listarMigrations, aplicarMigrations, PASTA_PADRAO };
