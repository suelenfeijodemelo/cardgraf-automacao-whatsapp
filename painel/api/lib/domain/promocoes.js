// CardGraf SG — regras puras das listas de promoção.
//
// Pedido da Suelen em 21/12/2026: listas nomeadas com números para
// enviar promoções, com limite de até 15 envios por dia. Aqui moram só
// as decisões testáveis (interpretar os números colados/CSV,
// deduplicar ignorando o nono dígito, contar o dia); quem envia é
// lib/services/servico-promocoes.js.
//
// Para que serve: interpretar a lista de números que a dona cola/envia
// (texto solto ou CSV) e resumir quantas promoções já saíram hoje.
// Quem chama: lib/dto/dto.js (interpretarNumeros na entrada da tela) e
// lib/services/servico-promocoes.js (resumoLimiteDiario e o limite).
// O que ele chama: semNono/telefoneValido de ./telefones.js — a regra
// de telefone é uma só. Sem rede e sem estado: texto entra, lista
// limpa sai; quem guarda a lista e envia é o serviço. O teto somado
// prospecção+promoções é o limite global de ./fila-envios.js.
'use strict';

const { semNono, telefoneValido } = require('./telefones');

// Limite diário TOTAL das promoções (todas as listas somadas), por data
// de America/Recife. É separado do limite da prospecção: promoção é
// para contato que já conhece a CardGraf, e o teto protege o número.
const LIMITE_PROMOCOES_DIA = 15;
// Teto de números por lista: lista maior que isso é erro de colagem
// (planilha inteira), não campanha — o excedente é cortado e a tela
// avisa pelo campo 'excedeu', em vez de guardar milhares sem querer.
const MAXIMO_NUMEROS_LISTA = 500;

// Interpreta números colados (um por linha, separados por vírgula,
// ponto e vírgula ou espaço) ou CSV simples (nome;telefone /
// nome,telefone — pega o campo que parece telefone de cada linha).
// Devolve { numeros, invalidos, duplicados }: numeros já normalizados
// (55+DDD+número) e sem repetir a mesma pessoa com/sem nono dígito.
// Recebe: texto colado ou lista de textos — um número por linha,
// separados por vírgula/ponto e vírgula, ou CSV 'nome;telefone'.
// Devolve: { numeros, invalidos, duplicados, excedeu } — numeros já
// normalizados ('55DDD9XXXXXXXX') e sem repetir a mesma pessoa com e
// sem o nono dígito (duplicados conta os repetidos); invalidos traz
// até 50 pedaços com dígito suficiente que não são telefone, para a
// tela mostrar o que não entrou; nome de pessoa em CSV é ignorado em
// silêncio, porque não é erro da dona. Nada aqui envia nem grava:
// a dona confere a interpretação antes de a lista valer.
// Exemplo: interpretarNumeros('Loja X;(DDD) 9XXXX-XXXX') ->
// { numeros: ['55DDD9XXXXXXXX'], invalidos: [], duplicados: 0,
// excedeu: false }.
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
      // "(DDD) 9XXXX-XXXX" é um número só: só quebra em vários se o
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
// Recebe: o histórico de promoções e a data de hoje em Recife
// ('AAAA-MM-DD', de domain/datas.js).
// Devolve: { limite, enviadosHoje, restantesHoje } contando só o que
// realmente saiu ('enviado') na data de Recife — pulado, sem WhatsApp,
// opt-out e erro não consomem o dia, senão uma lista torta comeria o
// limite sem nenhuma mensagem chegar. restantesHoje nunca fica
// negativo, mesmo se o histórico passar do limite.
// Exemplo: resumoLimiteDiario([{ dataRecife: '2026-12-25',
// resultado: 'enviado' }], '2026-12-25') -> { limite: 15,
// enviadosHoje: 1, restantesHoje: 14 }.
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
