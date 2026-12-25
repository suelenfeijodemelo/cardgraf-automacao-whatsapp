// CardGraf SG — senha do painel e comparação segura de segredos.
//
// Fonte única do formato do hash: painel/api/server.js (conferir no login) e
// painel/api/gerar-hash.js (gerar no terminal) usam este módulo, para os dois
// lados nunca divergirem. Módulo puro e testável isolado.
'use strict';

const crypto = require('node:crypto');

// Comparação em tempo constante para token/senha/hash. Vazio nunca casa.
function comparacaoSegura(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ba.length === bb.length && ba.length > 0 && crypto.timingSafeEqual(ba, bb);
}

// Formato do hash: scrypt:<salt hex>:<hash hex> (N=16384, r=8, p=1, 64
// bytes). Sem '$' de propósito: o Docker Compose interpreta '$...' no
// .env como variável e quebrava o hash (erro real na VPS em 20/12/2026).
// O formato antigo com '$' ainda é aceito na leitura.
function gerarHashSenha(senha, salt = crypto.randomBytes(16)) {
  const hash = crypto.scryptSync(String(senha || ''), salt, 64,
    { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

function conferirSenha(senha, guardado) {
  const m = /^scrypt[:$]([0-9a-f]+)[:$]([0-9a-f]+)$/i.exec(String(guardado || ''));
  if (!m) return false;
  const calculado = crypto.scryptSync(String(senha || ''), Buffer.from(m[1], 'hex'), 64,
    { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return comparacaoSegura(calculado.toString('hex'), m[2].toLowerCase());
}

// Token de sessão nunca é guardado em claro no estado: só o sha256 dele.
const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

module.exports = { comparacaoSegura, gerarHashSenha, conferirSenha, hashToken };
