// CardGraf SG — regras puras da fila idempotente, do limite global,
// da pausa automática por SAIR e do funil (fases 1 a 3, 21/12/2026).
// Só decisão testável, sem rede e sem estado: quem grava é o
// repositório (PostgreSQL), quem orquestra é lib/services/servico-envios.js.
//
// Para que serve: as decisões puras que impedem envio duplicado, estouro
// do limite do dia e campanha insistindo com quem está saindo —
// transições da fila, chave de idempotência, uso do dia, pausa por
// SAIR e taxas do funil.
// Quem chama: só lib/services/servico-envios.js, que orquestra reserva,
// envio e marcação; quem grava fila/contador é o repositório.
// O que ele chama: só semNono de ./telefones.js (a chave compara sem o
// nono dígito). Sem rede, sem banco, sem relógio: a data de Recife
// entra pronta de domain/datas.js, para o teste fingir o dia.
'use strict';

const { semNono } = require('./telefones');

// Limite GLOBAL: prospecção + promoções somadas, por data de Recife.
// Substitui os tetos separados (15 de prospecção + 15 de promoções):
// o número é um só, o risco de bloqueio também.
const LIMITE_GLOBAL_DIA = 15;

// Estados de um item da fila: pendente -> enviando -> aceito ->
// marcado é o caminho feliz; falhou e incerto são os desvios que
// pedem decisão (nova tentativa explícita ou resolução manual).
const ESTADOS_FILA = ['pendente', 'enviando', 'aceito', 'marcado',
  'falhou', 'incerto'];

// Transições permitidas. 'marcado' e 'falhou' são finais (falhou pode
// voltar a 'pendente' numa nova tentativa explícita do mesmo dia, ex.:
// anexo recusado e reexecução da lista — nunca automático).
// 'incerto' só sai por resolução manual no painel.
const TRANSICOES = {
  pendente: ['enviando', 'falhou', 'incerto'],
  enviando: ['aceito', 'falhou', 'incerto'],
  aceito: ['marcado', 'incerto'],
  marcado: [],
  falhou: ['pendente'],
  incerto: ['aceito', 'marcado', 'falhou'],
};

// Recebe: o estado atual do item e o estado desejado.
// Devolve: true só se a transição está na tabela TRANSICOES. Estado
// desconhecido devolve false (falha fechada): item torto não anda
// sozinho. É esta trava que impede, por exemplo, 'marcado' voltar a
// 'pendente' e a loja receber a mesma mensagem duas vezes.
// Exemplo: transicaoValida('pendente', 'enviando') -> true;
// transicaoValida('marcado', 'pendente') -> false.
function transicaoValida(de, para) {
  return (TRANSICOES[de] || []).includes(para);
}

// Chave de idempotência: origem + loja/lista + telefone normalizado
// (sem o nono dígito) + data de Recife. Mesma chave = mesmo envio:
// reexecutar não duplica.
// Recebe: origem ('prospeccao'/'promocao'), id da loja/lista, telefone
// e a data de Recife ('AAAA-MM-DD').
// Devolve: a chave 'origem:referencia:telefoneSemNono:data'. Mesma
// chave = mesmo envio: reexecutar a lista, clicar duas vezes ou o n8n
// repetir a chamada encontra o item que já existe em vez de mandar
// de novo. O telefone entra sem o nono dígito para a forma com/sem
// nono não furar a trava, e a data faz amanhã ser um envio novo.
// Exemplo: chaveIdempotencia({ origem: 'promocao', referenciaId: 3,
// telefone: '55DDD9XXXXXXXX', dataRecife: '2026-12-25' }) ->
// 'promocao:3:55DDDXXXXXXXX:2026-12-25'.
function chaveIdempotencia({ origem, referenciaId, telefone, dataRecife }) {
  return [origem, String(referenciaId ?? ''), semNono(telefone), dataRecife]
    .join(':');
}

// Resumo do uso do dia a partir do contador persistido.
// Recebe: o contador persistido do dia ({ prospeccao, promocoes },
// pode vir null) e a data de Recife.
// Devolve: limite global, quanto cada frente usou, total e restantes
// (nunca negativo) para a tela e para a trava de reserva. O limite é
// GLOBAL porque o número é um só: 15 de prospecção + 15 de promoção
// no mesmo dia é o dobro do risco de bloqueio no mesmo WhatsApp.
// Exemplo: resumoUsoDiario({ prospeccao: 10, promocoes: 3 },
// '2026-12-25') -> totalHoje 13, restantesHoje 2 (limite 15).
function resumoUsoDiario(contador, dataRecife) {
  const prospeccao = Number(contador?.prospeccao || 0);
  const promocoes = Number(contador?.promocoes || 0);
  const total = prospeccao + promocoes;
  return {
    dataRecife,
    limite: LIMITE_GLOBAL_DIA,
    prospeccaoHoje: prospeccao,
    promocoesHoje: promocoes,
    totalHoje: total,
    // Compatibilidade com a tela/testes antigos das promoções:
    // enviadosHoje agora é o TOTAL global (era só promoções).
    enviadosHoje: total,
    restantesHoje: Math.max(0, LIMITE_GLOBAL_DIA - total),
  };
}

// Pausa automática por reação negativa: se a fração de SAIR sobre as
// enviadas passar do percentual configurável (com um mínimo de envios
// para não pausar por 1 SAIR em 2 envios), a campanha pausa e só volta
// com retomada manual no painel.
// Recebe: quantas saíram, quantos responderam SAIR e a configuração
// (percentual tolerado e mínimo de envios para a conta valer).
// Devolve: true se a fração de SAIR passou do percentual — a campanha
// pausa e só volta com retomada manual no painel. Configuração torta
// ou amostra pequena devolvem false: 1 SAIR em 2 envios é azar, não
// sinal; pausar por isso travaria a operação à toa. Passou, não
// empatou: exatamente no percentual ainda não pausa.
// Exemplo: devePausarPorSair({ enviadas: 20, sair: 3, percentual: 10,
// minimoEnvios: 10 }) -> true (15% > 10%).
function devePausarPorSair({ enviadas, sair, percentual, minimoEnvios }) {
  const pct = Number(percentual);
  const minimo = Number(minimoEnvios);
  if (!Number.isFinite(pct) || pct <= 0 || pct > 100) return false;
  if (!Number.isFinite(minimo) || minimo < 1) return false;
  if (!enviadas || enviadas < minimo) return false;
  return (sair / enviadas) * 100 > pct;
}

// Taxas do funil enviadas -> respostas -> SAIR -> protocolos ->
// orçamentos -> pedidos. Divisão por zero vira null (a tela mostra
// "—"), nunca NaN nem 0% enganoso.
// Recebe: as contagens do funil { enviadas, respostas, sair,
// protocolos, orcamentos, pedidos }.
// Devolve: cada taxa em % com 1 casa (resposta, SAIR, protocolo,
// orçamento, pedido e pedido sobre enviadas). Denominador zero vira
// null e a tela mostra '—': 0% diria "ninguém respondeu" quando na
// verdade ainda não houve envio para responder.
// Exemplo: taxasFunil({ enviadas: 20, respostas: 5, sair: 1,
// protocolos: 4, orcamentos: 2, pedidos: 1 }) -> respostaPct 25,
// sairPct 5, pedidoSobreEnviadasPct 5.
function taxasFunil(f) {
  const taxa = (num, den) => (den > 0
    ? Math.round((num / den) * 1000) / 10 : null);
  return {
    respostaPct: taxa(f.respostas, f.enviadas),
    sairPct: taxa(f.sair, f.enviadas),
    protocoloPct: taxa(f.protocolos, f.respostas),
    orcamentoPct: taxa(f.orcamentos, f.protocolos),
    pedidoPct: taxa(f.pedidos, f.orcamentos),
    pedidoSobreEnviadasPct: taxa(f.pedidos, f.enviadas),
  };
}

module.exports = {
  LIMITE_GLOBAL_DIA, ESTADOS_FILA, TRANSICOES, transicaoValida,
  chaveIdempotencia, resumoUsoDiario, devePausarPorSair, taxasFunil,
};
