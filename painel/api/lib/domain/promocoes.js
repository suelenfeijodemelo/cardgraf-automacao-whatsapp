// CardGraf SG — regras puras das listas de promoção.
//
// Pedido da Suelen em 21/12/2026: listas nomeadas com números para
// enviar promoções, com limite de até 15 envios por dia. Aqui moram só
// as decisões testáveis (interpretar os números colados/CSV,
// deduplicar ignorando o nono dígito, contar o dia); quem envia é
// lib/services/servico-promocoes.js.
'use strict';

const { semNono, telefoneValido } = require('./telefones');

// Limite diário TOTAL das promoções (todas as listas somadas), por data
// de America/Recife. É separado do limite da prospecção: promoção é
// para contato que já conhece a CardGraf, e o teto protege o número.
const LIMITE_PROMOCOES_DIA = 15;
const MAXIMO_NUMEROS_LISTA = 500;

// Interpreta números colados (um por linha, separados por vírgula,
// ponto e vírgula ou espaço) ou CSV simples (nome;telefone /
// nome,telefone — pega o campo que parece telefone de cada linha).
// Devolve { numeros, invalidos, duplicados }: numeros já normalizados
// (55+DDD+número) e sem repetir a mesma pessoa com/sem nono dígito.
function interpretarNumeros(entrada) {
  const bruto = Array.isArray(entrada) ? entrada.join('\n') : String(entrada || '');
  const numeros = [];
  const invalidos = [];
  const vistos = new Set();
  let duplicados = 0;
  for (const linha of bruto.split(/\r?\n/)) {
    // CSV: campos separados por ; ou , — mas vírgula também separa
    // números colados na mesma linha. Estratégia: quebrar a linha em
    // pedaços e testar cada pedaço como telefone; o que não for
    // telefone e tiver dígito suficiente vira "inválido" para a tela
    // mostrar, nome de pessoa em CSV é ignorado em silêncio.
    const pedacos = linha.split(/[;,\t]/).map(p => p.trim()).filter(Boolean);
    for (const pedaco of pedacos) {
      // Um pedaço pode trazer vários números separados por espaço.
      // "(81) 98888-7777" é um número só: só quebra em vários se o
      // pedaço inteiro não for um telefone válido.
      const candidatos = telefoneValido(pedaco) ? [pedaco]
        : pedaco.split(/\s{2,}/).map(p => p.trim()).filter(Boolean);
      for (const candidato of candidatos.length ? candidatos : [pedaco]) {
        const digitos = candidato.replace(/\D/g, '');
        if (!digitos) continue; // nome/cabeçalho de CSV
        const telefone = telefoneValido(candidato);
        if (!telefone) {
          if (digitos.length >= 8) invalidos.push(candidato.slice(0, 40));
          continue;
        }
        const chave = semNono(telefone);
        if (vistos.has(chave)) { duplicados++; continue; }
        vistos.add(chave);
        numeros.push(telefone);
      }
    }
  }
  return { numeros: numeros.slice(0, MAXIMO_NUMEROS_LISTA),
    invalidos: invalidos.slice(0, 50), duplicados,
    excedeu: numeros.length > MAXIMO_NUMEROS_LISTA };
}

// Quantos envios de promoção já saíram hoje (data de Recife) e quantos
// restam. Só conta resultado 'enviado': pulado/sem WhatsApp/opt-out e
// erro não consomem o limite do dia.
function resumoLimiteDiario(historico, hoje) {
  const enviadosHoje = (historico || [])
    .filter(h => h.dataRecife === hoje && h.resultado === 'enviado').length;
  return {
    limite: LIMITE_PROMOCOES_DIA,
    enviadosHoje,
    restantesHoje: Math.max(0, LIMITE_PROMOCOES_DIA - enviadosHoje),
  };
}

module.exports = {
  LIMITE_PROMOCOES_DIA, MAXIMO_NUMEROS_LISTA,
  interpretarNumeros, resumoLimiteDiario,
};
