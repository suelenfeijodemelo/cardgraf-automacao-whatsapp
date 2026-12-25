// CardGraf SG — regras puras da fila idempotente, do limite global,
// da pausa automática por SAIR e do funil (fases 1 a 3, 21/12/2026).
// Só decisão testável, sem rede e sem estado: quem grava é o
// repositório (PostgreSQL), quem orquestra é lib/services/servico-envios.js.
'use strict';

const { semNono } = require('./telefones');

// Limite GLOBAL: prospecção + promoções somadas, por data de Recife.
// Substitui os tetos separados (15 de prospecção + 15 de promoções):
// o número é um só, o risco de bloqueio também.
const LIMITE_GLOBAL_DIA = 15;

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

function transicaoValida(de, para) {
  return (TRANSICOES[de] || []).includes(para);
}

// Chave de idempotência: origem + loja/lista + telefone normalizado
// (sem o nono dígito) + data de Recife. Mesma chave = mesmo envio:
// reexecutar não duplica.
function chaveIdempotencia({ origem, referenciaId, telefone, dataRecife }) {
  return [origem, String(referenciaId ?? ''), semNono(telefone), dataRecife]
    .join(':');
}

// Resumo do uso do dia a partir do contador persistido.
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
