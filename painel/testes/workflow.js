// Testes de estrutura/paridade e comportamento dos workflows n8n.
// Regressão do erro 11 (21/12/2026 09:00): a pausa de 60–120s dentro do
// Code node estourava o limite de 60s da task ("Task execution timed out
// after 60 seconds") depois de enviar 1 loja. Agora: 1 envio por volta,
// pausa no nó Wait, estado assinado, travas conferidas a cada volta.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const RAIZ = path.join(__dirname, '..', '..');
let total = 0;
function ok(cond, nome) {
  total++;
  assert(cond, nome);
  console.log('ok -', nome);
}
function carregar(rel) {
  return JSON.parse(fs.readFileSync(path.join(RAIZ, rel), 'utf8'));
}
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

for (const rel of ['vps/workflow-cardgraf-prospeccao-vps.json',
                   'notebook/workflow-cardgraf-prospeccao.json']) {
  const wf = carregar(rel);
  const nomes = wf.nodes.map(n => n.name);
  const code = wf.nodes.find(n => n.type === 'n8n-nodes-base.code');
  const wait = wf.nodes.find(n => n.type === 'n8n-nodes-base.wait');
  const se = wf.nodes.find(n => n.type === 'n8n-nodes-base.if');
  ok(code && wait && se, `${rel}: tem Code + IF + Wait`);
  ok(!/setTimeout|dormir\s*\(/.test(code.parameters.jsCode),
    `${rel}: nenhuma pausa longa dentro do Code (erro 11)`);
  ok(wait.parameters.amount === '={{ $json.pausaSegundos }}' &&
     wait.parameters.unit === 'seconds',
    `${rel}: Wait usa pausaSegundos devolvida pelo Code`);
  ok(wf.connections['Buscar, enviar e marcar'].main[0][0].node === 'Continuar após a pausa?' &&
     wf.connections['Continuar após a pausa?'].main[0][0].node === 'Pausa entre envios (Wait)' &&
     wf.connections['Pausa entre envios (Wait)'].main[0][0].node === 'Buscar, enviar e marcar',
    `${rel}: loop Code -> IF -> Wait -> Code ligado`);
  ok(wf.settings.executionTimeout >= 3600,
    `${rel}: executionTimeout cobre as pausas do Wait (15 envios)`);
  ok(/enviadas < 1/.test(code.parameters.jsCode) &&
     /INTERVALO_MIN_S/.test(code.parameters.jsCode) &&
     /processadosIds/.test(code.parameters.jsCode) &&
     /assinatura/.test(code.parameters.jsCode),
    `${rel}: 1 envio/volta, intervalo 60–120s, processados e estado assinado`);
  // sintaxe do Code válida como corpo async (top-level await/return)
  new AsyncFunction('$env', '$input', code.parameters.jsCode);
  ok(true, `${rel}: sintaxe do Code válida`);
  ok(nomes.includes('Buscar, enviar e marcar'), `${rel}: nó principal preservado`);
}

// SHA-256 embutido confere com vetor conhecido.
{
  const wf = carregar('vps/workflow-cardgraf-prospeccao-vps.json');
  const code = wf.nodes.find(n => n.type === 'n8n-nodes-base.code').parameters.jsCode;
  const trecho = code.slice(code.indexOf('function sha256Hex'),
    code.indexOf('const inicioVoltaMs'));
  const sha = new Function(`${trecho}; return sha256Hex;`)();
  ok(sha('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    'sha256Hex do workflow confere (vetor "abc")');
  ok(sha('') === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    'sha256Hex do workflow confere (vetor vazio)');
}

// Comportamento do workflow da VPS com HTTP falso: limite 3, 5 lojas,
// 1 sem WhatsApp no meio. Espera 3 voltas com pausa 60–120s no Wait,
// sem duplicar loja, registrando cada volta uma vez.
async function cenario({ limite, restantes }) {
  const wf = carregar('vps/workflow-cardgraf-prospeccao-vps.json');
  const code = wf.nodes.find(n => n.type === 'n8n-nodes-base.code').parameters.jsCode;
  const fn = new AsyncFunction('$env', '$input', code);
  const lojas = [1, 2, 3, 4, 5].map(id => ({
    id, nome: 'Loja ' + id, telefone: '8199000000' + id,
    mensagem: 'Olá', observacoes: '', status: 'Não contatado',
  }));
  const enviados = [];
  const registros = [];
  const reservas = [];
  const env = {
    GESTAO_USUARIO: 'u', GESTAO_SENHA: 's', WAHA_API_KEY: 'k',
    PAINEL_TOKEN: 'token-teste', NUMERO_ESPERADO: '5581999999999',
    SIMULACAO: 'true', LIMITE_POR_EXECUCAO: '15',
    INTERVALO_MIN_SEGUNDOS: '60', INTERVALO_MAX_SEGUNDOS: '120',
    PERMITIR_FORA_HORARIO: 'true',
  };
  const helpers = { httpRequest: async (o) => {
    const url = o.url;
    const resp = (statusCode, body, headers = {}) => ({ statusCode, body, headers });
    if (url.includes('/api/interno/config')) return resp(200, {
      simulacao: false, limite, pausado: false, agendamentoAtivo: true,
      mensagemPadrao: 'Mensagem teste {nome}', anexoMensagem: null,
      limiteGlobal: { restantesHoje: restantes - enviados.length },
      campanhaPausadaPorSair: false,
      janelaEnvio: { diasSemana: [0, 1, 2, 3, 4, 5, 6], horaInicio: 0, horaFim: 24 },
    });
    if (url.includes('/api/interno/execucao')) { registros.push(o.body); return resp(201, {}); }
    if (url.includes('/api/interno/optout')) return resp(200, { optout: false });
    if (url.includes('/api/interno/fila/reservar')) {
      reservas.push(o.body.referenciaId);
      return resp(200, { permitido: true, item: { id: 'item-' + o.body.referenciaId } });
    }
    if (url.includes('/api/interno/fila/')) return resp(200, {});
    if (url.includes('/api/auth/login')) return resp(200, {}, { 'set-cookie': 'sessao=x; Path=/' });
    if (url.includes('/api/lojas?')) {
      const itens = lojas.filter(l => l.status === 'Não contatado');
      return resp(200, { data: { itens, paginas: 1 } });
    }
    if (url.match(/\/api\/lojas\/\d+$/)) {
      const loja = lojas.find(l => l.id === Number(url.split('/').pop()));
      if (o.body.status) loja.status = o.body.status;
      if (o.body.observacoes) loja.observacoes = o.body.observacoes;
      return resp(200, {});
    }
    if (url.includes('/api/sessions/')) return resp(200, { status: 'WORKING', me: { id: '558199999999' } });
    if (url.includes('/api/contacts/check-exists')) {
      const phone = new URL(url).searchParams.get('phone');
      const semWhats = phone.endsWith('2'); // Loja 2 não tem WhatsApp
      return resp(200, { numberExists: !semWhats, chatId: phone + '@c.us' });
    }
    if (url.includes('/api/sendText')) { enviados.push(o.body.chatId); return resp(201, {}); }
    throw new Error('URL não mockada: ' + url);
  } };
  let entrada = { timestamp: new Date().toISOString() };
  const voltas = [];
  for (let i = 0; i < 10; i++) {
    const saida = await fn.call({ helpers }, env,
      { first: () => ({ json: entrada }) });
    const item = saida[0].json;
    voltas.push(item);
    if (!item.continuar) break;
    assert(item.pausaSegundos >= 1 && item.pausaSegundos <= 120,
      'pausa da volta dentro de 1–120s');
    entrada = { estadoLoop: item.estadoLoop };
  }
  return { voltas, enviados, registros, reservas, lojas };
}

(async () => {
  const c = await cenario({ limite: 3, restantes: 15 });
  ok(c.enviados.length === 3, 'limite 3: envia exatamente 3, um por volta');
  ok(new Set(c.enviados).size === 3, 'limite 3: nenhuma loja duplicada entre voltas');
  ok(c.voltas.filter(v => v.continuar).length === 2 &&
     c.voltas.slice(0, 2).every(v => v.pausaSegundos >= 60 && v.pausaSegundos <= 120),
    'limite 3: 2 pausas de 60–120s devolvidas para o Wait');
  ok(c.voltas[c.voltas.length - 1].continuar === false &&
     c.voltas[c.voltas.length - 1].enviadasNaExecucao === 3,
    'limite 3: última volta encerra com total da execução');
  ok(c.lojas.filter(l => l.status === 'Mensagem enviada').length === 3 &&
     c.lojas[1].observacoes.includes('Sem WhatsApp confirmado'),
    'limite 3: marcadas na gestão; sem-WhatsApp pulada e anotada');
  ok(c.registros.reduce((s, r) => s + (r.enviadas || 0), 0) === 3,
    'limite 3: registros por volta somam 3 sem duplicar');

  const t1 = await cenario({ limite: 1, restantes: 15 });
  ok(t1.enviados.length === 1 && t1.voltas.length === 1 &&
     t1.voltas[0].continuar === false,
    'teste com 1: uma volta só, sem loop');

  const global = await cenario({ limite: 15, restantes: 2 });
  ok(global.enviados.length === 2,
    'limite global: restantesHoje=2 para em 2 mesmo no modo 15');

  console.log(`\nworkflow: ${total} conferências verdes`);
})().catch(e => { console.error(e); process.exit(1); });
