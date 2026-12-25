// CardGraf SG — 2FA TOTP (RFC 6238) sem dependência nova.
//
// Implementação própria e testável: base32 (RFC 4648), HMAC-SHA1,
// janela de ±1 passo de 30s (relógio do celular pode atrasar um pouco)
// e códigos de recuperação de uso único guardados só como hash.
// Quem não ativar o 2FA não é afetado: o login continua só com senha.
'use strict';

const crypto = require('node:crypto');
const { comparacaoSegura } = require('./senha');

const ALFABETO_BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PASSO_SEGUNDOS = 30;
const DIGITOS = 6;

function codificarBase32(bytes) {
  let bits = 0;
  let valor = 0;
  let saida = '';
  for (const byte of bytes) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      saida += ALFABETO_BASE32[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) saida += ALFABETO_BASE32[(valor << (5 - bits)) & 31];
  return saida;
}

function decodificarBase32(texto) {
  const limpo = String(texto || '').toUpperCase().replace(/[\s=-]/g, '');
  if (!limpo || /[^A-Z2-7]/.test(limpo)) return null;
  let bits = 0;
  let valor = 0;
  const bytes = [];
  for (const caractere of limpo) {
    valor = (valor << 5) | ALFABETO_BASE32.indexOf(caractere);
    bits += 5;
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

// Segredo novo: 20 bytes aleatórios em base32 (160 bits, padrão RFC).
function gerarSegredoTotp() {
  return codificarBase32(crypto.randomBytes(20));
}

function codigoParaContador(segredoBase32, contador) {
  const chave = decodificarBase32(segredoBase32);
  if (!chave || !chave.length) return '';
  const mensagem = Buffer.alloc(8);
  mensagem.writeBigUInt64BE(BigInt(contador));
  const hash = crypto.createHmac('sha1', chave).update(mensagem).digest();
  const deslocamento = hash[hash.length - 1] & 0x0f;
  const numero = ((hash[deslocamento] & 0x7f) << 24) |
    (hash[deslocamento + 1] << 16) | (hash[deslocamento + 2] << 8) |
    hash[deslocamento + 3];
  return String(numero % (10 ** DIGITOS)).padStart(DIGITOS, '0');
}

function codigoTotp(segredoBase32, agora = new Date()) {
  return codigoParaContador(segredoBase32,
    Math.floor(agora.getTime() / 1000 / PASSO_SEGUNDOS));
}

// Aceita o passo atual e um vizinho de cada lado (janela ±1). Código
// fora disso, com letra ou tamanho errado: recusado sem exceção.
function verificarTotp(segredoBase32, codigo, { agora = new Date(), janela = 1 } = {}) {
  const digitado = String(codigo || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(digitado) || !segredoBase32) return false;
  const contador = Math.floor(agora.getTime() / 1000 / PASSO_SEGUNDOS);
  for (let desvio = -janela; desvio <= janela; desvio++) {
    if (comparacaoSegura(codigoParaContador(segredoBase32, contador + desvio),
      digitado)) return true;
  }
  return false;
}

// Endereço otpauth:// para o aplicativo autenticador (QR ou digitação
// manual do segredo). Emissor/conta sem dado sensível além do usuário.
function uriOtpauth(segredoBase32, conta, emissor = 'CardGraf SG') {
  const rotulo = encodeURIComponent(`${emissor}:${conta || 'admin'}`);
  const params = new URLSearchParams({
    secret: segredoBase32, issuer: emissor,
    algorithm: 'SHA1', digits: String(DIGITOS), period: String(PASSO_SEGUNDOS),
  });
  return `otpauth://totp/${rotulo}?${params}`;
}

// Códigos de recuperação: mostrados UMA vez na ativação; no banco fica
// só o sha256 de cada um. Uso único: quem confere remove o hash usado.
function normalizarCodigoRecuperacao(codigo) {
  return String(codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
function hashCodigoRecuperacao(codigo) {
  return crypto.createHash('sha256')
    .update(normalizarCodigoRecuperacao(codigo)).digest('hex');
}
function gerarCodigosRecuperacao(quantidade = 8) {
  const codigos = [];
  for (let i = 0; i < quantidade; i++) {
    const bruto = codificarBase32(crypto.randomBytes(5)).slice(0, 8);
    codigos.push(`${bruto.slice(0, 4)}-${bruto.slice(4, 8)}`);
  }
  return { codigos, hashes: codigos.map(hashCodigoRecuperacao) };
}
// Devolve o índice do hash que casa, ou -1. Comparação em tempo
// constante contra cada hash guardado.
function indiceCodigoRecuperacao(hashes, codigo) {
  if (!normalizarCodigoRecuperacao(codigo)) return -1;
  const hash = hashCodigoRecuperacao(codigo);
  return (Array.isArray(hashes) ? hashes : [])
    .findIndex((guardado) => comparacaoSegura(guardado, hash));
}

module.exports = {
  codificarBase32, decodificarBase32, gerarSegredoTotp, codigoTotp,
  verificarTotp, uriOtpauth, gerarCodigosRecuperacao,
  hashCodigoRecuperacao, indiceCodigoRecuperacao,
  normalizarCodigoRecuperacao, PASSO_SEGUNDOS,
};
