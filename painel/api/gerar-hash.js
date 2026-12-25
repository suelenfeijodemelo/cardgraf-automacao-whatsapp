// CardGraf SG — gera o hash da senha do painel (scrypt) para colar no .env como
// PAINEL_SENHA_HASH. Uso: node painel/api/gerar-hash.js  (a senha é lida do terminal,
// sem aparecer; nunca passe a senha como argumento nem pelo chat).
'use strict';
const { gerarHashSenha } = require('./lib/seguranca/senha');
const readline = require('node:readline');

const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
process.stderr.write('Senha do painel (não aparece ao digitar): ');
const stdin = process.stdin;
if (stdin.isTTY) stdin.setRawMode(true);
let senha = '';
stdin.on('data', (buf) => {
  const s = buf.toString();
  if (s === '\r' || s === '\n' || s === '\u0004') {
    if (stdin.isTTY) stdin.setRawMode(false);
    process.stderr.write('\n');
    rl.close();
    if (senha.length < 10) {
      console.error('Senha curta demais: use pelo menos 10 caracteres.');
      process.exit(1);
    }
    console.log(gerarHashSenha(senha));
    process.exit(0);
  } else if (s === '\u0003') process.exit(130);
  else if (s === '\u007f') senha = senha.slice(0, -1);
  else senha += s;
});
