// CardGraf SG — teste de verdade do painel com mocks de WAHA, sistema
// de gestão e n8n: sobe a API (painel/api/server.js) servindo a tela
// (painel/web/) e confere rotas, travas e fluxos de ponta a ponta.
// Uso: node painel/testes/mock-e-teste.js (portas locais, dados fictícios)
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const totp = require('../api/lib/seguranca/totp');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

let passou = 0;
function confere(nome, condicao, detalhe = '') {
  if (!condicao) throw new Error(`FALHOU: ${nome} ${detalhe}`);
  passou++;
  console.log(`ok ${passou} - ${nome}`);
}
const json = (res, status, corpo, extra = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', ...extra });
  res.end(JSON.stringify(corpo));
};
async function corpoDe(req) {
  const partes = [];
  for await (const p of req) partes.push(p);
  try { return JSON.parse(Buffer.concat(partes).toString() || '{}'); } catch { return {}; }
}

// Lojas fictícias (nenhum dado real)
const LOJAS = [
  { id: 1, nome: 'Loja Um', telefone: '81988887777', mensagem: 'Olá Loja Um!', observacoes: '', status: 'Não contatado' },
  { id: 2, nome: 'Loja Dois', telefone: '81977776666', mensagem: 'Olá Loja Dois!', observacoes: '', status: 'Não contatado' },
  { id: 3, nome: 'Loja Sem Whats', telefone: '81966665555', mensagem: 'Olá!', observacoes: 'Sem WhatsApp confirmado em 2026-12-20', status: 'Não contatado' },
  { id: 4, nome: 'Loja Link Curto', telefone: '', mensagem: 'Olá!', observacoes: '', status: 'Não contatado' },
  { id: 5, nome: 'Loja Ja Prospectada', telefone: '81955554444', mensagem: 'Olá!', observacoes: '', status: 'Mensagem enviada' },
];
const puts = [];
const gestao = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://mock');
  if (url.pathname === '/api/auth/login') {
    const c = await corpoDe(req);
    if (c.usuario === 'adm' && c.senha === 'senha-gestao') {
      return json(res, 200, { ok: true }, { 'Set-Cookie': 'sessao=abc; HttpOnly; Path=/' });
    }
    return json(res, 401, { erro: 'credenciais' });
  }
  if (!String(req.headers.cookie || '').includes('sessao=abc')) return json(res, 401, {});
  if (req.method === 'GET' && url.pathname === '/api/lojas') {
    const status = url.searchParams.get('status');
    const itens = status ? LOJAS.filter(l => l.status === status) : LOJAS;
    return json(res, 200, { data: { itens, paginas: 1 } });
  }
  if (req.method === 'PUT' && url.pathname.startsWith('/api/lojas/')) {
    puts.push({ id: url.pathname.split('/').pop(), corpo: await corpoDe(req) });
    return json(res, 200, { ok: true });
  }
  return json(res, 404, {});
});
const enviosWaha = [];
const consultasCheckExists = [];
let statusWahaMock = 'WORKING';
const acoesSessaoWaha = [];
let falharEncaminhamento = false;
let falharAnexo = false;
const enviosMidiaWaha = [];
const waha = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://mock');
  if (req.method === 'POST' && url.pathname === '/api/sendText') {
    const corpo = await corpoDe(req);
    // Erro real de 20/12/2026 23:59: encaminhamento recusado com HTTP
    // 500. O corpo traz um "segredo" falso para conferir que o log do
    // painel registra o motivo sem vazar chave.
    if (falharEncaminhamento && corpo.chatId === '558199991111@c.us') {
      return json(res, 500, { message: 'chat not found for 5581999991111',
        apiKey: 'SEGREDO-NAO-PODE-VAZAR' });
    }
    enviosWaha.push(corpo);
    return json(res, 201, { id: 'msg-mock' });
  }
  if (req.method === 'POST' &&
      (url.pathname === '/api/sendImage' || url.pathname === '/api/sendFile')) {
    const corpo = await corpoDe(req);
    if (falharAnexo) return json(res, 500, { message: 'media upload failed' });
    enviosMidiaWaha.push({ rota: url.pathname, ...corpo });
    return json(res, 201, { id: 'msg-midia-mock' });
  }
  if (url.pathname === '/api/contacts/check-exists') {
    const phone = url.searchParams.get('phone') || '';
    consultasCheckExists.push(phone);
    // um número fictício sem WhatsApp; os demais existem
    const existe = !phone.includes('22221111');
    // O número de encaminhamento fictício é guardado pelo WhatsApp sem o
    // nono dígito: o chatId aceito NÃO é "telefone@c.us" do digitado.
    const chatId = !existe ? null
      : phone === '5581999991111' ? '558199991111@c.us' : `${phone}@c.us`;
    return json(res, 200, { numberExists: existe, chatId });
  }
  // Lids API do WAHA: mapeia @lid -> telefone (@c.us). Um lid fictício
  // conhecido (o do celular de teste); os demais voltam pn null.
  const lidMatch = /^\/api\/default\/lids\/(\d+)$/.exec(url.pathname);
  if (lidMatch) {
    const pn = lidMatch[1] === '123456789012345' ? '5581933332222@c.us' : null;
    return json(res, 200, { lid: `${lidMatch[1]}@lid`, pn });
  }
  // Sessão do WhatsApp (cartão Sessão): controle start/stop/restart e
  // QR Code. A chave precisa vir no cabeçalho; sem ela, 401 como o
  // WAHA de verdade — e o painel nunca pode expô-la na tela.
  const controleSessao = /^\/api\/sessions\/default\/(start|stop|restart)$/
    .exec(url.pathname);
  if (req.method === 'POST' && controleSessao) {
    if (req.headers['x-api-key'] !== 'chave-mock') return json(res, 401, {});
    acoesSessaoWaha.push(controleSessao[1]);
    statusWahaMock = controleSessao[1] === 'stop' ? 'STOPPED' : 'SCAN_QR_CODE';
    return json(res, 200, { ok: true });
  }
  if (url.pathname === '/api/sessions/default/auth/qr') {
    if (req.headers['x-api-key'] !== 'chave-mock') return json(res, 401, {});
    res.writeHead(200, { 'Content-Type': 'image/png' });
    return res.end(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'));
  }
  // número fictício, guardado sem o nono dígito como o WhatsApp faz
  json(res, 200, { status: statusWahaMock, me: { id: '558199990000@c.us' } });
});
let webhookRecebido = null;
const n8n = http.createServer(async (req, res) => {
  webhookRecebido = { url: req.url, token: req.headers['x-painel-token'], corpo: await corpoDe(req) };
  json(res, 200, { message: 'Workflow was started' });
});

async function ouvir(servidor) {
  await new Promise(r => servidor.listen(0, '127.0.0.1', r));
  return servidor.address().port;
}

(async () => {
  const [pGestao, pWaha, pN8n] = [await ouvir(gestao), await ouvir(waha), await ouvir(n8n)];
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-teste-'));
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync('senha-do-painel', salt, 64,
    { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const painel = spawn(process.execPath, [path.join(__dirname, '..', 'api', 'server.js')], {
    env: {
      ...process.env, PORT: '18080', PAINEL_DATA_DIR: dados, PAINEL_BANCO_MEMORIA: '1', PAINEL_SERVIR_ESTATICO: 'true',
      WAHA_URL: `http://127.0.0.1:${pWaha}`, WAHA_API_KEY: 'chave-mock',
      NUMERO_ESPERADO: '5581999990000', ENCAMINHAMENTO_NUMERO: '5581999991111',
      GESTAO_URL: `http://127.0.0.1:${pGestao}`, GESTAO_USUARIO: 'adm', GESTAO_SENHA: 'senha-gestao',
      N8N_URL: `http://127.0.0.1:${pN8n}`, PAINEL_TOKEN: 'token-interno-mock',
      INTERVALO_MIN_SEGUNDOS: '0', INTERVALO_MAX_SEGUNDOS: '0',
      PAINEL_RELOGIO_TESTE: '2026-12-21T15:00:00.000Z',
      PAINEL_USUARIO: 'suelen', PAINEL_SENHA_HASH: `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    let saidaPainel = '';
    let erroPainel = '';
    painel.stderr.on('data', d => { erroPainel += String(d); });
    await new Promise((resolve, reject) => {
      painel.stdout.on('data', d => {
        saidaPainel += String(d);
        if (String(d).includes('ouvindo')) resolve();
      });
      painel.on('exit', () => reject(new Error('painel morreu na subida')));
      setTimeout(() => reject(new Error('painel não subiu')), 8000);
    });
    painel.stdout.on('data', d => { saidaPainel += String(d); });
    const base = 'http://127.0.0.1:18080';
    let cookie = '';
    const chama = async (caminho, opcoes = {}) => {
      const r = await fetch(base + caminho, {
        ...opcoes,
        headers: { 'Content-Type': 'application/json', 'x-painel': '1', Cookie: cookie, ...(opcoes.headers || {}) },
      });
      const setCookie = r.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      return { status: r.status, corpo: await r.json().catch(() => ({})) };
    };
    const post = (c, corpo = {}) => chama(c, { method: 'POST', body: JSON.stringify(corpo) });

    const pagina = await fetch(base + '/');
    confere('página inicial responde', pagina.status === 200 && (await pagina.text()).includes('Painel da automação'));
    confere('API sem login é recusada', (await chama('/api/resumo')).status === 401);
    confere('testar fluxo sem login é recusado',
      (await post('/api/acoes/testar-fluxo', { telefone: '81933332222' })).status === 401);
    confere('login com senha errada é recusado',
      (await post('/api/login', { usuario: 'suelen', senha: 'errada' })).status === 401);
    const login = await post('/api/login', { usuario: 'suelen', senha: 'senha-do-painel' });
    confere('login certo cria sessão', login.status === 200 && cookie.startsWith('painel_sessao='));

    const resumo = await chama('/api/resumo');
    confere('resumo: WAHA WORKING e número confere sem nono dígito',
      resumo.corpo.waha.status === 'WORKING' && resumo.corpo.waha.numeroConfere === true,
      JSON.stringify(resumo.corpo.waha));
    confere('resumo nasce em simulação, agendamento e envios reais desligados',
      resumo.corpo.config.modo === 'simulacao' && resumo.corpo.config.agendamentoAtivo === false &&
      resumo.corpo.config.enviosReaisAtivos === false);

    const fila = await chama('/api/fila');
    confere('fila traz as 2 lojas válidas e ignora sem-WhatsApp/link curto',
      fila.corpo.totalNaFila === 2 && fila.corpo.ignoradas.length === 2, JSON.stringify(fila.corpo));

    // Decisão da Suelen (20/12/2026): envio real automático, sem digitar
    // ENVIAR — quem liga/desliga é o interruptor de envios reais.
    confere('modo teste1 liga sem digitar ENVIAR',
      (await post('/api/acoes/modo', { modo: 'teste1' })).corpo.config.modo === 'teste1');
    const cfgDesligado = await chama('/api/interno/config', { headers: { 'x-painel-token': 'token-interno-mock' } });
    confere('interruptor desligado força simulação mesmo em teste1',
      cfgDesligado.corpo.simulacao === true && cfgDesligado.corpo.enviosReaisAtivos === false &&
      cfgDesligado.corpo.limite === 1);
    confere('ligar o interruptor de envios reais',
      (await post('/api/acoes/envios-reais', { ativo: true })).corpo.config.enviosReaisAtivos === true);

    await post('/api/acoes/pausar');
    confere('executar pausado com envios reais ligados é recusado',
      (await post('/api/acoes/executar')).status === 409);
    await post('/api/acoes/retomar');
    const exec = await post('/api/acoes/executar');
    confere('executar agora sem confirmação digitada chama o webhook do n8n com token',
      exec.status === 200 && webhookRecebido?.url === '/webhook/cardgraf-executar' &&
      webhookRecebido?.token === 'token-interno-mock');

    confere('config interna sem token é recusada',
      (await chama('/api/interno/config')).status === 401);
    const cfg = await chama('/api/interno/config', { headers: { 'x-painel-token': 'token-interno-mock' } });
    confere('config interna com interruptor ligado entrega envio real/limite ao workflow',
      cfg.corpo.simulacao === false && cfg.corpo.enviosReaisAtivos === true && cfg.corpo.limite === 1);
    await post('/api/acoes/envios-reais', { ativo: false });
    const cfgReligado = await chama('/api/interno/config', { headers: { 'x-painel-token': 'token-interno-mock' } });
    confere('desligar o interruptor volta tudo para simulação',
      cfgReligado.corpo.simulacao === true && cfgReligado.corpo.enviosReaisAtivos === false);
    await post('/api/acoes/envios-reais', { ativo: true });

    const registro = await chama('/api/interno/execucao', {
      method: 'POST', headers: { 'x-painel-token': 'token-interno-mock' },
      body: JSON.stringify({ origem: 'painel', ok: true, simulacao: false, limite: 1, enviadas: 1,
        resultados: [
          { id: 3, nome: 'Loja Sem Whats', resultado: 'pulado', motivo: 'sem WhatsApp' },
          { id: 1, nome: 'Loja Um', telefone: '5581988887777', resultado: 'enviado_e_marcado' },
        ] }),
    });
    confere('workflow registra execução no histórico', registro.status === 201);
    const historico = await chama('/api/historico');
    confere('histórico mostra enviado e pulado por loja',
      historico.corpo.execucoes[0].resultados.length === 2);
    const resumo2 = await chama('/api/resumo');
    confere('enviadas hoje conta 1', resumo2.corpo.enviadasHoje === 1);

    await post('/api/mensagem', { texto: 'Olá, {nome}! Aqui é a Suelen, da CARDGRAF. Posso apresentar nossos produtos?' });
    confere('aplicar em todas sem TROCAR é recusado',
      (await post('/api/mensagem/aplicar-todas', {})).status === 400);
    const aplicar = await post('/api/mensagem/aplicar-todas', { confirmacao: 'TROCAR' });
    confere('aplicar em todas atualiza o cadastro com {nome} trocado',
      aplicar.corpo.atualizadas === LOJAS.length &&
      puts.some(p => p.corpo.mensagem.includes('Olá, Loja Um!')), JSON.stringify(aplicar.corpo));
    confere('backup das mensagens antigas foi salvo',
      fs.readdirSync(dados).some(f => f.startsWith('backup-mensagens-')));

    // ---- resposta automática (pedido da Suelen em 20/12/2026) ----
    const webhook = (payload, token = 'token-interno-mock') =>
      chama('/api/waha/webhook', { method: 'POST', headers: { 'x-webhook-token': token },
        body: JSON.stringify({ event: 'message', session: 'default', payload }) });
    const msgDe = (telefone, body, id) =>
      ({ id, from: `${telefone}@c.us`, fromMe: false, body, type: 'chat' });

    confere('webhook sem token é recusado',
      (await webhook(msgDe('5581988887777', 'Oi', 'm0'), 'errado')).status === 401);
    confere('resposta automática nasce desligada e ignora a mensagem',
      (await webhook(msgDe('5581988887777', 'Oi, tenho interesse', 'm1'))).corpo.ignorado ===
        'resposta automática desligada' && enviosWaha.length === 0);
    await post('/api/acoes/resposta-automatica', { ativo: true });
    confere('grupo e mensagem própria são ignorados (anti-loop)',
      (await webhook({ id: 'm2', from: '120363000000000000@g.us', fromMe: false, body: 'oi' })).corpo.ignorado &&
      (await webhook({ id: 'm3', from: '5581988887777@c.us', fromMe: true, body: 'oi' })).corpo.ignorado &&
      enviosWaha.length === 0);
    confere('quem não recebeu prospecção não recebe resposta automática',
      (await webhook(msgDe('5581944443333', 'Oi', 'm4'))).corpo.ignorado ===
        'contato não recebeu prospecção' && enviosWaha.length === 0);

    const primeira = await webhook(msgDe('5581988887777', 'Oi, tenho interesse!', 'm5'));
    confere('primeira resposta da loja prospectada recebe o aguarde com as 3 perguntas',
      primeira.corpo.acao === 'aguardando_detalhes' && enviosWaha.length === 1 &&
      enviosWaha[0].chatId === '5581988887777@c.us' &&
      /aguarde um momento/i.test(enviosWaha[0].text) &&
      /qual seria o seu pedido/i.test(enviosWaha[0].text) &&
      /de onde você é/i.test(enviosWaha[0].text) &&
      /arte pronta/i.test(enviosWaha[0].text) &&
      !/entrega/i.test(enviosWaha[0].text), JSON.stringify(enviosWaha));
    confere('mensagem duplicada do WAHA não responde de novo',
      (await webhook(msgDe('5581988887777', 'Oi, tenho interesse!', 'm5'))).corpo.ignorado ===
        'mensagem já processada' && enviosWaha.length === 1);
    confere('loja marcada como Respondeu no sistema de gestão',
      puts.some(p => p.id === '1' && p.corpo.status === 'Respondeu'));

    const detalhes = await webhook(msgDe('5581988887777',
      'Quero 1000 cartões, sou de Piedade e já tenho a arte', 'm6'));
    confere('detalhes geram protocolo e encaminham para o número da CardGraf',
      detalhes.corpo.acao === 'encaminhado' && detalhes.corpo.protocolo === 'CG-0001' &&
      detalhes.corpo.encaminhadoPorWhatsApp === true && enviosWaha.length === 2 &&
      enviosWaha[1].chatId === '558199991111@c.us' && // chatId resolvido pelo check-exists (sem nono dígito), não o telefone digitado
      consultasCheckExists.includes('5581999991111') &&
      enviosWaha[1].text.includes('CG-0001') &&
      enviosWaha[1].text.includes('(81) 98888-7777') &&
      enviosWaha[1].text.includes('1000 cartões'), JSON.stringify(enviosWaha[1]));
    confere('depois de encaminhado, a automação não interfere mais',
      (await webhook(msgDe('5581988887777', 'E aí?', 'm7'))).corpo.ignorado ===
        'contato já está em encaminhado' && enviosWaha.length === 2);

    const viaGestao = await webhook(msgDe('5581955554444', 'Quero saber preços', 'm8'));
    confere('loja marcada Mensagem enviada no sistema também entra (fallback)',
      viaGestao.corpo.acao === 'aguardando_detalhes' && enviosWaha.length === 3);
    const sair = await webhook(msgDe('5581955554444', 'SAIR', 'm9'));
    confere('SAIR encerra sem encaminhar e marca Sem interesse',
      sair.corpo.acao === 'saiu' && enviosWaha.length === 3 &&
      puts.some(p => p.id === '5' && p.corpo.status === 'Sem interesse'));
    const historico2 = await chama('/api/historico');
    confere('histórico registra respostas com protocolo',
      historico2.corpo.respostas.some(r => r.tipo === 'encaminhado' && r.protocolo === 'CG-0001'));
    const resumo3 = await chama('/api/resumo');
    confere('resumo mostra resposta automática ligada e encaminhados',
      resumo3.corpo.respostaAutomatica.ativa === true &&
      resumo3.corpo.respostaAutomatica.encaminhados === 1);

    // ---- testar fluxo com celular de casa (pedido da Suelen em 20/12/2026) ----
    const putsAntes = puts.length;
    const enviosAntes = enviosWaha.length;
    confere('testar fluxo com número inválido é recusado',
      (await post('/api/acoes/testar-fluxo', { telefone: '123' })).status === 400);
    confere('testar fluxo para o próprio número conectado é recusado',
      (await post('/api/acoes/testar-fluxo', { telefone: '81999990000' })).status === 400);
    confere('testar fluxo para número sem WhatsApp é recusado',
      (await post('/api/acoes/testar-fluxo', { telefone: '81922221111' })).status === 400 &&
      enviosWaha.length === enviosAntes);
    statusWahaMock = 'STOPPED';
    confere('testar fluxo com sessão WAHA caída é recusado',
      (await post('/api/acoes/testar-fluxo', { telefone: '81933332222' })).status === 409 &&
      enviosWaha.length === enviosAntes);
    statusWahaMock = 'WORKING';
    const teste = await post('/api/acoes/testar-fluxo', { telefone: '81933332222' });
    confere('testar fluxo envia a prospecção para o número digitado',
      teste.status === 200 && enviosWaha.length === enviosAntes + 1 &&
      enviosWaha.at(-1).chatId === '5581933332222@c.us' &&
      /CARDGRAF/.test(enviosWaha.at(-1).text) &&
      /responda SAIR/i.test(enviosWaha.at(-1).text), JSON.stringify(teste.corpo));
    const resumoTeste = await chama('/api/resumo');
    confere('teste não conta no limite/enviadas hoje nem marca loja na gestão',
      resumoTeste.corpo.enviadasHoje === 1 && puts.length === putsAntes);
    const respTeste = await webhook(msgDe('5581933332222', 'Oi, quero um orçamento', 't1'));
    confere('celular de teste responde e recebe o aguarde com as 3 perguntas',
      respTeste.corpo.acao === 'aguardando_detalhes' &&
      enviosWaha.at(-1).chatId === '5581933332222@c.us' &&
      /aguarde um momento/i.test(enviosWaha.at(-1).text) &&
      puts.length === putsAntes);
    const detTeste = await webhook(msgDe('5581933332222',
      'Quero 500 panfletos, sou de Prazeres e não tenho arte', 't2'));
    confere('detalhes do teste geram protocolo e encaminham marcado como TESTE',
      detTeste.corpo.acao === 'encaminhado' && detTeste.corpo.protocolo === 'CG-0002' &&
      enviosWaha.at(-1).chatId === '558199991111@c.us' &&
      /TESTE do painel/.test(enviosWaha.at(-1).text) &&
      enviosWaha.at(-1).text.includes('(81) 93333-2222') &&
      enviosWaha.at(-1).text.includes('500 panfletos') &&
      puts.length === putsAntes, JSON.stringify(enviosWaha.at(-1)));
    const historicoTeste = await chama('/api/historico');
    confere('histórico registra o teste iniciado e o encaminhamento',
      historicoTeste.corpo.respostas.some(r => r.tipo === 'teste_iniciado') &&
      historicoTeste.corpo.respostas.some(r => r.tipo === 'encaminhado' && r.protocolo === 'CG-0002'));
    await post('/api/acoes/resposta-automatica', { ativo: false });
    confere('testar fluxo com resposta automática desligada é recusado',
      (await post('/api/acoes/testar-fluxo', { telefone: '81933332222' })).status === 409);
    await post('/api/acoes/resposta-automatica', { ativo: true });


    // ---- remetente @lid (erro real na VPS em 20/12/2026) ----
    // A conversa direta agora vem de "123456789012345@lid", não do
    // telefone @c.us. Reinicia o teste e responde como @lid: o painel
    // resolve pela Lids API e responde para o mesmo @lid.
    await post('/api/acoes/testar-fluxo', { telefone: '81933332222' });
    const respLid = await webhook({ id: 'l1', from: '123456789012345@lid',
      fromMe: false, body: 'Oi, quero saber mais', type: 'chat' });
    confere('resposta vinda de @lid resolve o telefone e recebe o aguarde no próprio @lid',
      respLid.corpo.acao === 'aguardando_detalhes' &&
      enviosWaha.at(-1).chatId === '123456789012345@lid' &&
      /aguarde um momento/i.test(enviosWaha.at(-1).text),
      JSON.stringify(respLid.corpo));
    // Detalhes vindos de outro @lid, mas com o telefone no campo
    // alternativo do payload (remoteJidAlt, conforme a engine).
    const detLid = await webhook({ id: 'l2', from: '999888777666555@lid',
      fromMe: false, body: 'Quero 100 adesivos, sou de Candeias, sem arte', type: 'chat',
      _data: { key: { remoteJid: '999888777666555@lid',
        remoteJidAlt: '5581933332222@s.whatsapp.net' } } });
    confere('detalhes @lid com remoteJidAlt geram protocolo e encaminham com o telefone real',
      detLid.corpo.acao === 'encaminhado' && detLid.corpo.protocolo === 'CG-0003' &&
      enviosWaha.at(-1).chatId === '558199991111@c.us' &&
      enviosWaha.at(-1).text.includes('(81) 93333-2222') &&
      enviosWaha.at(-1).text.includes('100 adesivos'),
      JSON.stringify(detLid.corpo));
    const lidDesconhecido = await webhook({ id: 'l3', from: '111222333444555@lid',
      fromMe: false, body: 'Oi?', type: 'chat' });
    confere('@lid sem telefone resolvido é ignorado com motivo, sem responder',
      lidDesconhecido.corpo.ignorado === 'remetente @lid sem telefone resolvido');
    await new Promise(r => setTimeout(r, 200));
    confere('log do painel registra o motivo das ignoradas, sem o conteúdo',
      saidaPainel.includes('[resposta-automatica] mensagem ignorada: remetente @lid sem telefone resolvido') &&
      saidaPainel.includes('***4555@lid') &&
      !saidaPainel.includes('Oi?'),
      saidaPainel.slice(-500));

    // ---- encaminhamento recusado HTTP 500 (erro real 20/12/2026 23:59) ----
    falharEncaminhamento = true;
    await post('/api/acoes/testar-fluxo', { telefone: '81933332222' });
    await webhook(msgDe('5581933332222', 'Oi, quero saber mais', 'f1'));
    const detFalha = await webhook(msgDe('5581933332222',
      'Cartão de visita, Barra de Jangada, não tenho arte', 'f2'));
    confere('encaminhamento recusado não perde o registro: protocolo gerado e pendente',
      detFalha.status === 200 && detFalha.corpo.acao === 'encaminhado' &&
      detFalha.corpo.protocolo === 'CG-0004' &&
      detFalha.corpo.encaminhadoPorWhatsApp === false &&
      detFalha.corpo.encaminhamentoPendente === true &&
      /HTTP 500/.test(detFalha.corpo.erroEncaminhamento || ''),
      JSON.stringify(detFalha.corpo));
    const historicoFalha = await chama('/api/historico');
    confere('histórico guarda a falha e lista o encaminhamento pendente',
      historicoFalha.corpo.respostas.some(r => r.tipo === 'encaminhamento_falhou' &&
        r.protocolo === 'CG-0004') &&
      historicoFalha.corpo.encaminhamentosPendentes.some(p => p.protocolo === 'CG-0004'));
    const resumoFalha = await chama('/api/resumo');
    confere('resumo avisa encaminhamento pendente',
      resumoFalha.corpo.respostaAutomatica.encaminhamentosPendentes === 1);
    await new Promise(r => setTimeout(r, 200));
    confere('log registra o corpo do erro 500 do WAHA sem vazar segredo nem telefone inteiro',
      erroPainel.includes('[waha] envio recusado (HTTP 500)') &&
      erroPainel.includes('chat not found') &&
      !erroPainel.includes('SEGREDO-NAO-PODE-VAZAR') &&
      !erroPainel.includes('5581999991111'),
      erroPainel.slice(-600));
    falharEncaminhamento = false;
    const enviosAntesReenvio = enviosWaha.length;
    const reenvio = await post('/api/acoes/reenviar-encaminhamento', { protocolo: 'CG-0004' });
    confere('reenvio pelo painel entrega o aviso guardado no chatId resolvido',
      reenvio.status === 200 && enviosWaha.length === enviosAntesReenvio + 1 &&
      enviosWaha.at(-1).chatId === '558199991111@c.us' &&
      enviosWaha.at(-1).text.includes('CG-0004') &&
      enviosWaha.at(-1).text.includes('Cartão de visita'),
      JSON.stringify(reenvio.corpo));
    const historicoReenvio = await chama('/api/historico');
    confere('depois do reenvio não resta pendente e o histórico registra',
      historicoReenvio.corpo.encaminhamentosPendentes.length === 0 &&
      historicoReenvio.corpo.respostas.some(r => r.tipo === 'encaminhamento_reenviado' &&
        r.protocolo === 'CG-0004'));
    confere('reenviar protocolo sem pendência é recusado',
      (await post('/api/acoes/reenviar-encaminhamento', { protocolo: 'CG-0004' })).status === 409);

    // ---- DTO nas fronteiras (rodada 2 de arquitetura) ----
    const modoInvalido = await post('/api/acoes/modo', { modo: 'turbo' });
    confere('comando inválido é recusado nomeando o campo (DTO)',
      modoInvalido.status === 400 && modoInvalido.corpo.campo === 'modo');
    const loginSemSenha = await post('/api/login', { usuario: 'suelen' });
    confere('login sem senha é recusado nomeando o campo (DTO)',
      loginSemSenha.status === 400 && loginSemSenha.corpo.campo === 'senha');


    // ---- envelope de erro com código estável ----
    const semLogin = await chama('/api/resumo', { headers: { Cookie: '' } });
    confere('erro sem login vem no envelope {erro, codigo}',
      semLogin.status === 401 && semLogin.corpo.codigo === 'NAO_AUTENTICADO' &&
      /sessão/i.test(semLogin.corpo.erro), JSON.stringify(semLogin.corpo));
    const rotaInexistente = await chama('/api/nao-existe');
    confere('rota inexistente devolve ROTA_NAO_ENCONTRADA',
      rotaInexistente.status === 404 &&
      rotaInexistente.corpo.codigo === 'ROTA_NAO_ENCONTRADA');
    const tokenErrado = await chama('/api/interno/config',
      { headers: { 'x-painel-token': 'errado' } });
    confere('token interno errado devolve TOKEN_INVALIDO',
      tokenErrado.status === 401 && tokenErrado.corpo.codigo === 'TOKEN_INVALIDO');
    confere('DTO inválido devolve codigo VALIDACAO e campo',
      modoInvalido.corpo.codigo === 'VALIDACAO');

    // ---- anexo da mensagem + listas de promoção (21/12/2026) ----
    const PNG_TESTE = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,7,7]);
    const PDF_TESTE = Buffer.from('%PDF-1.4 catalogo ficticio');
    const anexoInvalido = await post('/api/mensagem/anexo', { anexo: {
      nome: 'arte.jpg', tipoMime: 'image/jpeg',
      base64: Buffer.from('nao e imagem').toString('base64') } });
    confere('anexo inválido é recusado nomeando o campo',
      anexoInvalido.status === 400 && anexoInvalido.corpo.campo === 'anexo');
    const anexoSalvo = await post('/api/mensagem/anexo', { anexo: {
      nome: 'arte.png', tipoMime: 'image/png',
      base64: PNG_TESTE.toString('base64') } });
    confere('anexo PNG salvo na mensagem', anexoSalvo.status === 200);
    const dadosMsgAnexo = await chama('/api/mensagem');
    confere('aba Mensagem mostra o anexo sem vazar o conteúdo',
      dadosMsgAnexo.corpo.anexo.nome === 'arte.png' &&
      !('base64' in dadosMsgAnexo.corpo.anexo));
    const cfgAnexo = await chama('/api/interno/config',
      { headers: { 'x-painel-token': 'token-interno-mock' } });
    confere('config interna entrega o anexo ao workflow (com token)',
      cfgAnexo.corpo.anexoMensagem.nome === 'arte.png' &&
      cfgAnexo.corpo.anexoMensagem.base64 === PNG_TESTE.toString('base64'));
    const midiasAntes = enviosMidiaWaha.length;
    await post('/api/acoes/testar-fluxo', { telefone: '81933332222' });
    confere('teste de fluxo envia imagem com o texto de legenda (sendImage)',
      enviosMidiaWaha.length === midiasAntes + 1 &&
      enviosMidiaWaha.at(-1).rota === '/api/sendImage' &&
      enviosMidiaWaha.at(-1).file.filename === 'arte.png' &&
      /responda SAIR/.test(enviosMidiaWaha.at(-1).caption));

    const listaCriada = await post('/api/promocoes', {
      nome: 'Clientes de dezembro',
      mensagem: 'Promoção de dezembro na CardGraf SG: cartões com desconto!',
      numeros: '81988887777\n(81) 98888-7777\n81977776666\n81922221111' });
    confere('lista criada com deduplicação ignorando o nono dígito',
      listaCriada.status === 201 &&
      listaCriada.corpo.lista.totalNumeros === 3 &&
      /duplicado/.test(listaCriada.corpo.aviso),
      JSON.stringify(listaCriada.corpo));
    const listaId = listaCriada.corpo.lista.id;
    const execPromo = await post(`/api/promocoes/${listaId}/executar`, {});
    // Fase 1: limite GLOBAL — a prospecção registrada antes (1) soma
    // com as promoções (2) no mesmo contador de 15/dia.
    confere('promoção envia, pula sem WhatsApp e conta no limite GLOBAL do dia',
      execPromo.status === 200 && execPromo.corpo.enviados === 2 &&
      execPromo.corpo.limite.enviadosHoje === 3 &&
      execPromo.corpo.limite.prospeccaoHoje === 1 &&
      execPromo.corpo.limite.promocoesHoje === 2 &&
      execPromo.corpo.limite.restantesHoje === 12 &&
      execPromo.corpo.resultados.some(r => r.resultado === 'pulado_sem_whatsapp'),
      JSON.stringify(execPromo.corpo));
    // Quem recebeu promoção e responde entra na resposta automática.
    const respPromo = await webhook(msgDe('5581977776666',
      'Oi, vi a promoção, quero saber mais', 'promo1'));
    confere('resposta a promoção entra na resposta automática',
      respPromo.corpo.acao === 'aguardando_detalhes',
      JSON.stringify(respPromo.corpo));
    // SAIR: nunca mais recebe, nem promoção.
    const sairPromo = await webhook(msgDe('5581988887777', 'SAIR', 'promo2'));
    confere('SAIR de promoção registra opt-out', sairPromo.corpo.acao === 'saiu');
    const execPromo2 = await post(`/api/promocoes/${listaId}/executar`, {});
    // Fase 2: fila idempotente — reexecutar a mesma lista no mesmo
    // dia não reenvia para quem já recebeu (antes reenviava).
    confere('quem pediu SAIR é pulado e quem já recebeu hoje não recebe de novo',
      execPromo2.corpo.resultados.some(r =>
        r.resultado === 'pulado_sair') &&
      execPromo2.corpo.resultados.some(r =>
        r.resultado === 'pulado_duplicado') &&
      execPromo2.corpo.enviados === 0,
      JSON.stringify(execPromo2.corpo));
    // Anexo da campanha recusado: não conta como enviado, para o lote.
    const listaPdf = await post('/api/promocoes', {
      nome: 'Catálogo PDF',
      mensagem: 'Segue nosso catálogo em PDF com as promoções do mês!',
      numeros: '81966665555',
      anexo: { nome: 'catalogo.pdf', tipoMime: 'application/pdf',
        base64: PDF_TESTE.toString('base64') } });
    falharAnexo = true;
    const execPdfFalha = await post(
      `/api/promocoes/${listaPdf.corpo.lista.id}/executar`, {});
    confere('anexo recusado pelo WAHA não conta como enviado e registra o motivo',
      execPdfFalha.corpo.enviados === 0 &&
      execPdfFalha.corpo.resultados[0].resultado === 'erro_envio' &&
      /anexo "catalogo.pdf"/.test(execPdfFalha.corpo.resultados[0].motivo) &&
      execPdfFalha.corpo.limite.enviadosHoje === 3 &&
      execPdfFalha.corpo.limite.promocoesHoje === 2,
      JSON.stringify(execPdfFalha.corpo));
    falharAnexo = false;
    const execPdf = await post(
      `/api/promocoes/${listaPdf.corpo.lista.id}/executar`, {});
    confere('promoção com PDF envia via sendFile com legenda',
      execPdf.corpo.enviados === 1 &&
      enviosMidiaWaha.at(-1).rota === '/api/sendFile' &&
      enviosMidiaWaha.at(-1).file.filename === 'catalogo.pdf');
    // Limite diário total: enche até 15 e a próxima execução é recusada.
    const muitos = Array.from({ length: 20 },
      (_, i) => '819100000' + String(i).padStart(2, '0')).join('\n');
    const listaGrande = await post('/api/promocoes', {
      nome: 'Lista grande',
      mensagem: 'Promoção relâmpago da CardGraf SG para clientes!',
      numeros: muitos });
    const execGrande = await post(
      `/api/promocoes/${listaGrande.corpo.lista.id}/executar`, {});
    confere('limite GLOBAL de 15/dia (prospecção + promoções) é respeitado',
      execGrande.corpo.limite.enviadosHoje === 15 &&
      execGrande.corpo.limite.restantesHoje === 0 &&
      execGrande.corpo.resultados.some(r => r.resultado === 'limite_diario'),
      JSON.stringify(execGrande.corpo.limite));
    const execAlem = await post(`/api/promocoes/${listaId}/executar`, {});
    confere('acima do limite diário a promoção é recusada com o motivo',
      execAlem.status === 409 && /Limite diário global/.test(execAlem.corpo.erro));
    await post('/api/acoes/envios-reais', { ativo: false });
    const execDesligado = await post(`/api/promocoes/${listaId}/executar`, {});
    confere('promoção com envios reais desligados não envia',
      execDesligado.status === 409 &&
      /Envios reais desligados/.test(execDesligado.corpo.erro));
    await post('/api/acoes/envios-reais', { ativo: true });
    const dadosPromo = await chama('/api/promocoes');
    confere('aba Promoções mostra listas, limite do dia e histórico',
      dadosPromo.corpo.listas.length === 3 &&
      dadosPromo.corpo.limite.enviadosHoje === 15 &&
      dadosPromo.corpo.historico.length > 0 &&
      dadosPromo.corpo.totalOptouts >= 1);
    const listaEditada = await post(`/api/promocoes/${listaPdf.corpo.lista.id}`, {
      nome: 'Catálogo PDF editado',
      mensagem: 'Segue nosso catálogo em PDF com as promoções do mês!',
      numeros: '81966665555', removerAnexo: true });
    confere('editar lista troca nome e remove anexo da campanha',
      listaEditada.status === 200 &&
      listaEditada.corpo.lista.nome === 'Catálogo PDF editado' &&
      listaEditada.corpo.lista.anexo === null);
    const listaExcluida = await post(
      `/api/promocoes/${listaGrande.corpo.lista.id}/excluir`, {});
    confere('excluir lista mantém o histórico de envios',
      listaExcluida.status === 200 &&
      (await chama('/api/promocoes')).corpo.historico.length > 0);
    const paginaPromo = await (await fetch(base + '/')).text();
    confere('tela tem aba Promoções, anexo e aviso anti-spam',
      paginaPromo.includes('aba-promocoes') &&
      paginaPromo.includes('global de 15 envios por dia') &&
      paginaPromo.includes('autorizaram receber') &&
      paginaPromo.includes('anexo-arquivo'));


    // ---- limpar banco NÃO é opção do painel (decisão 21/12/2026) ----
    const paginaSemLimpeza = await (await fetch(base + '/')).text();
    confere('tela não tem cartão nem botão de limpar banco',
      !paginaSemLimpeza.includes('Área de perigo') &&
      !paginaSemLimpeza.includes('cartao-limpar-banco') &&
      !paginaSemLimpeza.includes('botao-limpar-banco') &&
      !paginaSemLimpeza.includes('Limpar banco de dados'));
    // Frontend em módulos por aba (Etapa 4): todos servidos e nenhum
    // chama a rota removida de limpar banco.
    const modulosWeb = ['comum', 'inicio', 'fila', 'historico',
      'mensagem', 'promocoes', 'seguranca', 'navegacao'];
    const textosModulos = await Promise.all(modulosWeb.map(async (m) => {
      const r = await fetch(`${base}/js/${m}.js`);
      return { m, status: r.status, texto: await r.text() };
    }));
    confere('módulos da tela servidos (js/ por aba)',
      textosModulos.every(({ status, texto }) =>
        status === 200 && texto.length > 100),
      textosModulos.map(({ m, status }) => `${m}:${status}`).join(' '));
    const appJsSemLimpeza = textosModulos.map(({ texto }) => texto).join('\n');
    confere('tela não chama rota de limpar banco',
      !appJsSemLimpeza.includes('/api/banco/limpar') &&
      !appJsSemLimpeza.includes('botao-limpar-banco'));
    const historicoAntes = await chama('/api/historico');
    const rotaLimpeza = await post('/api/banco/limpar',
      { confirmacao: 'LIMPAR', senha: 'senha-do-painel' });
    confere('rota de limpar banco foi removida (404, mesmo logada)',
      rotaLimpeza.status === 404 &&
      rotaLimpeza.corpo.codigo === 'ROTA_NAO_ENCONTRADA',
      JSON.stringify(rotaLimpeza.corpo));
    const historicoDepois = await chama('/api/historico');
    confere('tentativa na rota removida não apagou nada',
      historicoDepois.corpo.execucoes.length ===
        historicoAntes.corpo.execucoes.length &&
      historicoDepois.corpo.respostas.length ===
        historicoAntes.corpo.respostas.length &&
      historicoDepois.corpo.respostas.length > 0);
    const promoIntacta = await chama('/api/promocoes');
    confere('listas, anexo e quem pediu SAIR continuam intactos',
      promoIntacta.corpo.listas.length === 2 &&
      promoIntacta.corpo.totalOptouts >= 1 &&
      (await chama('/api/mensagem')).corpo.anexo.nome === 'arte.png');

    // ---- fase 1: saúde, auditoria e 2FA opcional ----
    const saude = await chama('/api/saude');
    confere('saúde confere banco, WAHA, n8n e gestão',
      saude.status === 200 && saude.corpo.servicos.banco.alcancavel &&
      saude.corpo.servicos.waha.alcancavel &&
      saude.corpo.servicos.waha.status === 'WORKING' &&
      saude.corpo.servicos.n8n.alcancavel &&
      saude.corpo.servicos.gestao.alcancavel &&
      Array.isArray(saude.corpo.alertas), JSON.stringify(saude.corpo));
    confere('healthz mínimo responde sem login (healthcheck)',
      (await fetch(base + '/healthz')).status === 200);
    const auditoria = await chama('/api/auditoria');
    const acoesAuditadas = auditoria.corpo.eventos.map(e => e.acao);
    confere('auditoria registra login, comando, lista, promoção e teste',
      ['login', 'comando_painel', 'lista_promocao_criar',
       'promocao_enviar', 'teste_fluxo'].every(a => acoesAuditadas.includes(a)) &&
      !JSON.stringify(auditoria.corpo).includes('senha-do-painel'),
      acoesAuditadas.join(','));
    const historicoComAuditoria = await chama('/api/historico');
    confere('histórico traz auditoria recente para a tela',
      Array.isArray(historicoComAuditoria.corpo.auditoria) &&
      historicoComAuditoria.corpo.auditoria.length > 0);
    // ---- fases 1/2/3: fila, opt-out central, funil, alertas, menu
    const filaEnvios = await chama('/api/fila-envios');
    confere('fila idempotente lista envios marcados e uso global do dia',
      filaEnvios.corpo.itens.length >= 15 &&
      filaEnvios.corpo.itens.some(i => i.estado === 'marcado') &&
      filaEnvios.corpo.uso.totalHoje === 15 &&
      filaEnvios.corpo.uso.restantesHoje === 0,
      JSON.stringify(filaEnvios.corpo.uso));
    const optouts = await chama('/api/optouts');
    confere('opt-out central lista quem pediu SAIR (prospecção e promoção)',
      optouts.corpo.total >= 2 &&
      optouts.corpo.optouts.some(o => o.telefone.includes('98888-7777')),
      JSON.stringify(optouts.corpo));
    const reservaOptout = await chama('/api/interno/fila/reservar', {
      method: 'POST', headers: { 'x-painel-token': 'token-interno-mock' },
      body: JSON.stringify({ origem: 'prospeccao', referenciaId: 1,
        telefone: '5581988887777' }) });
    confere('reserva interna recusa quem está no opt-out central',
      reservaOptout.corpo.permitido === false &&
      reservaOptout.corpo.motivo === 'optout',
      JSON.stringify(reservaOptout.corpo));
    const reservaLimite = await chama('/api/interno/fila/reservar', {
      method: 'POST', headers: { 'x-painel-token': 'token-interno-mock' },
      body: JSON.stringify({ origem: 'prospeccao', referenciaId: 777,
        telefone: '5581944443333' }) });
    confere('reserva interna recusa acima do limite global de 15/dia',
      reservaLimite.corpo.permitido === false &&
      reservaLimite.corpo.motivo === 'limite_global',
      JSON.stringify(reservaLimite.corpo));
    const alertaTeste = await post('/api/alertas/testar', {});
    confere('testar alerta sem Brevo configurado falha fechado e nomeado',
      alertaTeste.status === 409 && alertaTeste.corpo.enviado === false &&
      /não configurados/.test(alertaTeste.corpo.aviso || ''),
      JSON.stringify(alertaTeste.corpo));
    const funil = await chama('/api/funil');
    confere('funil mede enviadas, respostas, SAIR e protocolos',
      funil.corpo.enviadas >= 15 && funil.corpo.respostas >= 1 &&
      funil.corpo.sair >= 2 && funil.corpo.protocolos >= 1 &&
      funil.corpo.taxas.sairPct !== null,
      JSON.stringify(funil.corpo));
    // Menu numerado opcional: liga, percorre opção -> detalhes ->
    // protocolo, marca orçamento/pedido no funil e desliga.
    await post('/api/acoes/resposta-automatica', { ativo: true });
    await chama('/api/interno/execucao', {
      method: 'POST', headers: { 'x-painel-token': 'token-interno-mock' },
      body: JSON.stringify({ origem: 'painel', ok: true, simulacao: false,
        limite: 1, enviadas: 1, resultados: [
          { id: 99, nome: 'Loja Menu', telefone: '5581944443333',
            resultado: 'enviado_e_marcado' }] }) });
    const cfgMenu = await post('/api/configuracao-campanha', {
      menuAtivo: true, menuTexto: '', pausaPercentual: 20,
      pausaMinimoEnvios: 10 });
    confere('menu numerado liga pela configuração da campanha',
      cfgMenu.status === 200 && /Menu numerado ligado/.test(cfgMenu.corpo.aviso));
    const respMenu = await webhook(msgDe('5581944443333', 'Oi!', 'menu1'));
    confere('com menu ligado, primeira resposta recebe as opções numeradas',
      respMenu.corpo.acao === 'aguardando_opcao_menu' &&
      /1️⃣/.test(enviosWaha.at(-1).text) &&
      /orçamento/i.test(enviosWaha.at(-1).text),
      JSON.stringify(respMenu.corpo));
    const opcaoMenu = await webhook(msgDe('5581944443333', '1', 'menu2'));
    confere('opção do menu entra como pedido e pede os detalhes',
      opcaoMenu.corpo.acao === 'aguardando_detalhes' &&
      opcaoMenu.corpo.opcaoMenu === 1 &&
      /arte pronta/i.test(enviosWaha.at(-1).text),
      JSON.stringify(opcaoMenu.corpo));
    const detMenu = await webhook(msgDe('5581944443333',
      '100 cartões, Pina, arte pronta', 'menu3'));
    confere('detalhes após o menu geram protocolo e encaminham',
      detMenu.corpo.acao === 'encaminhado' && !!detMenu.corpo.protocolo,
      JSON.stringify(detMenu.corpo));
    const marcarOrc = await post(
      `/api/funil/${detMenu.corpo.protocolo}/marcar`, { campo: 'orcamento' });
    const marcarPed = await post(
      `/api/funil/${detMenu.corpo.protocolo}/marcar`, { campo: 'pedido' });
    const funilDepois = await chama('/api/funil');
    confere('marcar protocolo como orçamento e pedido alimenta o funil',
      marcarOrc.status === 200 && marcarPed.status === 200 &&
      funilDepois.corpo.orcamentos >= 1 && funilDepois.corpo.pedidos >= 1,
      JSON.stringify(funilDepois.corpo));
    await post('/api/configuracao-campanha', {
      menuAtivo: false, menuTexto: '', pausaPercentual: 1,
      pausaMinimoEnvios: 1 });
    const sairPausa = await webhook(msgDe('5581922223333', 'SAIR', 'pausa1'));
    const resumoPausa = await chama('/api/resumo');
    confere('SAIR acima do limite pausa a campanha automaticamente',
      sairPausa.corpo.acao === 'saiu' &&
      resumoPausa.corpo.config.campanhaPausadaPorSair === true,
      JSON.stringify(resumoPausa.corpo.config));
    const retomar = await post('/api/campanha/retomar', {});
    const resumoRetomada = await chama('/api/resumo');
    confere('retomada manual desliga a pausa automática',
      retomar.status === 200 &&
      resumoRetomada.corpo.config.campanhaPausadaPorSair === false);
    await post('/api/configuracao-campanha', {
      menuAtivo: false, menuTexto: '', pausaPercentual: 20,
      pausaMinimoEnvios: 10 });
    // ---- janela de envio configurável + sessão do WhatsApp ----
    // Relógio de teste: segunda 12h Recife.
    const resumoJanelaPadrao = await chama('/api/resumo');
    confere('janela nasce no padrão seg–sáb 8h–18h e agora está dentro',
      resumoJanelaPadrao.corpo.janelaEnvio.descricao === 'seg–sáb, 8h–18h' &&
      resumoJanelaPadrao.corpo.dentroDaJanela === true &&
      resumoJanelaPadrao.corpo.config.janelaEnvio.horaInicio === 8,
      JSON.stringify(resumoJanelaPadrao.corpo.janelaEnvio));
    confere('janela sem dia é recusada nomeando o campo',
      (await post('/api/janela-envio',
        { diasSemana: [], horaInicio: 8, horaFim: 18 })).corpo.campo ===
        'diasSemana');
    confere('janela com início >= fim é recusada nomeando o campo',
      (await post('/api/janela-envio',
        { diasSemana: [1], horaInicio: 18, horaFim: 8 })).corpo.campo ===
        'horaFim');
    const janelaSalva = await post('/api/janela-envio',
      { diasSemana: [3, 2], horaInicio: 18, horaFim: 21 });
    confere('salvar janela customizada ter/qua 18h–21h',
      janelaSalva.status === 200 &&
      janelaSalva.corpo.janelaEnvio.descricao === 'ter, qua, 18h–21h' &&
      janelaSalva.corpo.janelaEnvio.dentroDaJanela === false &&
      janelaSalva.corpo.agendamentoDentroDaJanela === false,
      JSON.stringify(janelaSalva.corpo));
    const cfgJanela = await chama('/api/interno/config',
      { headers: { 'x-painel-token': 'token-interno-mock' } });
    confere('config interna expõe janela e fora dela ao workflow',
      cfgJanela.corpo.janelaEnvio.descricao === 'ter, qua, 18h–21h' &&
      cfgJanela.corpo.dentroDaJanela === false &&
      cfgJanela.corpo.dentroDoHorario === false,
      JSON.stringify(cfgJanela.corpo.janelaEnvio));
    const execForaJanela = await post('/api/acoes/executar', {});
    confere('executar envio real fora da janela é recusado nomeando a janela',
      execForaJanela.status === 409 &&
      execForaJanela.corpo.codigo === 'FORA_DA_JANELA' &&
      /ter, qua, 18h–21h/.test(execForaJanela.corpo.erro),
      JSON.stringify(execForaJanela.corpo));
    const promoForaJanela = await post(`/api/promocoes/${listaId}/executar`, {});
    confere('promoção fora da janela customizada não envia',
      promoForaJanela.status === 409 &&
      promoForaJanela.corpo.codigo === 'FORA_DA_JANELA',
      JSON.stringify(promoForaJanela.corpo));
    const reservaForaJanela = await chama('/api/interno/fila/reservar', {
      method: 'POST', headers: { 'x-painel-token': 'token-interno-mock' },
      body: JSON.stringify({ origem: 'prospeccao', referenciaId: 888,
        telefone: '5581944443333' }) });
    confere('reserva interna fora da janela é recusada (fora_da_janela)',
      reservaForaJanela.corpo.permitido === false &&
      reservaForaJanela.corpo.motivo === 'fora_da_janela',
      JSON.stringify(reservaForaJanela.corpo));
    await post('/api/janela-envio',
      { diasSemana: [1, 2, 3, 4, 5, 6], horaInicio: 8, horaFim: 18 });
    confere('voltar à janela padrão seg–sáb 8h–18h',
      (await chama('/api/janela-envio')).corpo.janelaEnvio.descricao ===
        'seg–sáb, 8h–18h');

    confere('sessão do WhatsApp sem login é recusada',
      (await fetch(base + '/api/sessao-whatsapp')).status === 401 &&
      (await fetch(base + '/api/sessao-whatsapp/qr',
        { headers: { 'x-painel': '1' } })).status === 401 &&
      (await fetch(base + '/api/sessao-whatsapp/parar',
        { method: 'POST', headers: { 'x-painel': '1' } })).status === 401);
    confere('parar sessão sem cabeçalho do painel (CSRF) é recusado',
      (await fetch(base + '/api/sessao-whatsapp/parar',
        { method: 'POST', headers: { Cookie: cookie } })).status === 403);
    const sessaoAntes = await chama('/api/sessao-whatsapp');
    confere('status da sessão: WORKING, número confere, sem chave na saída',
      sessaoAntes.corpo.sessao.status === 'WORKING' &&
      sessaoAntes.corpo.sessao.numeroConfere === true &&
      sessaoAntes.corpo.sessao.aguardandoQr === false &&
      !JSON.stringify(sessaoAntes.corpo).includes('chave-mock'),
      JSON.stringify(sessaoAntes.corpo));
    const qrSemHeader = await fetch(base + '/api/sessao-whatsapp/qr',
      { headers: { Cookie: cookie } });
    confere('QR sem cabeçalho do painel (CSRF) é recusado',
      qrSemHeader.status === 403);
    const pararSessao = await post('/api/sessao-whatsapp/parar', {});
    confere('parar sessão chama stop no WAHA e reflete STOPPED',
      pararSessao.status === 200 &&
      pararSessao.corpo.sessao.status === 'STOPPED' &&
      acoesSessaoWaha.includes('stop') &&
      !JSON.stringify(pararSessao.corpo).includes('chave-mock'),
      JSON.stringify(pararSessao.corpo));
    const qrParada = await fetch(base + '/api/sessao-whatsapp/qr',
      { headers: { Cookie: cookie, 'x-painel': '1' } });
    confere('QR com sessão parada é recusado nomeando o status',
      qrParada.status === 409 &&
      (await qrParada.json()).codigo === 'QR_INDISPONIVEL');
    const reconectar = await post('/api/sessao-whatsapp/reconectar', {});
    confere('reconectar sessão parada inicia e aguarda QR',
      reconectar.status === 200 &&
      reconectar.corpo.acaoEfetiva === 'iniciar' &&
      reconectar.corpo.sessao.status === 'SCAN_QR_CODE' &&
      reconectar.corpo.sessao.aguardandoQr === true,
      JSON.stringify(reconectar.corpo));
    const qr = await fetch(base + '/api/sessao-whatsapp/qr',
      { headers: { Cookie: cookie, 'x-painel': '1' } });
    const qrBytes = Buffer.from(await qr.arrayBuffer());
    confere('QR logado devolve imagem PNG sem vazar a chave',
      qr.status === 200 &&
      (qr.headers.get('content-type') || '').includes('image/png') &&
      qrBytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) &&
      !qrBytes.includes(Buffer.from('chave-mock')));
    const reiniciar = await post('/api/sessao-whatsapp/reiniciar', {});
    confere('reiniciar sessão chama restart no WAHA',
      reiniciar.status === 200 && acoesSessaoWaha.includes('restart'));
    const iniciar = await post('/api/sessao-whatsapp/iniciar', {});
    confere('iniciar sessão chama start no WAHA',
      iniciar.status === 200 && acoesSessaoWaha.includes('start'));
    confere('ação de sessão desconhecida é 404',
      (await post('/api/sessao-whatsapp/apagar', {})).status === 404);
    statusWahaMock = 'WORKING';
    const auditoriaJanelaSessao = await chama('/api/auditoria');
    const acoesJanelaSessao =
      auditoriaJanelaSessao.corpo.eventos.map(e => e.acao);
    confere('auditoria registra janela e ações da sessão, sem chave',
      ['janela_envio_salvar', 'sessao_whatsapp_parar',
       'sessao_whatsapp_reconectar', 'sessao_whatsapp_reiniciar',
       'sessao_whatsapp_iniciar'].every(a => acoesJanelaSessao.includes(a)) &&
      !JSON.stringify(auditoriaJanelaSessao.corpo).includes('chave-mock'),
      acoesJanelaSessao.join(','));
    const paginaJanelaSessao = await (await fetch(base + '/')).text();
    confere('tela tem cartão Janela de envio e Sessão do WhatsApp com QR',
      paginaJanelaSessao.includes('cartao-janela-envio') &&
      paginaJanelaSessao.includes('janela-hora-inicio') &&
      paginaJanelaSessao.includes('Sessão do WhatsApp') &&
      paginaJanelaSessao.includes('botao-wa-parar') &&
      paginaJanelaSessao.includes('botao-wa-reconectar') &&
      paginaJanelaSessao.includes('wa-qr'));

    const paginaFases = await (await fetch(base + '/')).text();
    confere('tela tem funil, alertas, fila, opt-outs e menu numerado',
      paginaFases.includes('cartao-funil') &&
      paginaFases.includes('cartao-alertas') &&
      paginaFases.includes('fila-envios-lista') &&
      paginaFases.includes('optouts-lista') &&
      paginaFases.includes('menu-ativo'));

    const paginaFase1 = await (await fetch(base + '/')).text();
    confere('tela tem Saúde, Segurança/2FA e Auditoria',
      paginaFase1.includes('cartao-saude') &&
      paginaFase1.includes('cartao-seguranca') &&
      paginaFase1.includes('login-codigo') &&
      paginaFase1.includes('auditoria-lista'));

    const segurancaAntes = await chama('/api/seguranca');
    confere('2FA nasce desativado e não trava o login',
      segurancaAntes.corpo.doisFatoresAtivo === false);
    confere('ativar 2FA com senha errada é recusado',
      (await post('/api/seguranca/2fa/iniciar', { senha: 'errada' })).status === 401);
    const iniciar2fa = await post('/api/seguranca/2fa/iniciar',
      { senha: 'senha-do-painel' });
    confere('iniciar 2FA devolve segredo e URI otpauth',
      iniciar2fa.status === 200 && !!iniciar2fa.corpo.segredo &&
      iniciar2fa.corpo.uri.startsWith('otpauth://totp/'));
    confere('confirmar 2FA com código errado é recusado',
      (await post('/api/seguranca/2fa/confirmar',
        { senha: 'senha-do-painel', codigo: '000000' })).status === 401);
    const confirmar2fa = await post('/api/seguranca/2fa/confirmar',
      { senha: 'senha-do-painel',
        codigo: totp.codigoTotp(iniciar2fa.corpo.segredo) });
    confere('confirmar 2FA ativa e devolve 8 códigos de recuperação',
      confirmar2fa.status === 200 &&
      confirmar2fa.corpo.codigosRecuperacao.length === 8);
    const segurancaDepois = await chama('/api/seguranca');
    confere('estado do 2FA não vaza segredo nem hashes',
      segurancaDepois.corpo.doisFatoresAtivo === true &&
      !JSON.stringify(segurancaDepois.corpo).includes(iniciar2fa.corpo.segredo));
    await post('/api/logout');
    const loginSemCodigo = await post('/api/login',
      { usuario: 'suelen', senha: 'senha-do-painel' });
    confere('login com 2FA ativo pede código (requer2fa)',
      loginSemCodigo.status === 401 &&
      loginSemCodigo.corpo.codigo === '2FA_NECESSARIO' &&
      loginSemCodigo.corpo.requer2fa === true);
    confere('login com código 2FA errado é recusado',
      (await post('/api/login', { usuario: 'suelen',
        senha: 'senha-do-painel', codigo: '000000' })).status === 401);
    const loginComCodigo = await post('/api/login',
      { usuario: 'suelen', senha: 'senha-do-painel',
        codigo: totp.codigoTotp(iniciar2fa.corpo.segredo) });
    confere('login com código 2FA certo entra', loginComCodigo.status === 200);
    await post('/api/logout');
    const loginRecuperacao = await post('/api/login',
      { usuario: 'suelen', senha: 'senha-do-painel',
        codigo: confirmar2fa.corpo.codigosRecuperacao[0] });
    confere('código de recuperação entra uma vez',
      loginRecuperacao.status === 200);
    await post('/api/logout');
    confere('código de recuperação usado não entra de novo',
      (await post('/api/login', { usuario: 'suelen',
        senha: 'senha-do-painel',
        codigo: confirmar2fa.corpo.codigosRecuperacao[0] })).status === 401);
    await post('/api/login', { usuario: 'suelen', senha: 'senha-do-painel',
      codigo: totp.codigoTotp(iniciar2fa.corpo.segredo) });
    const desativar2fa = await post('/api/seguranca/2fa/desativar',
      { senha: 'senha-do-painel',
        codigo: totp.codigoTotp(iniciar2fa.corpo.segredo) });
    confere('desativar 2FA com senha+código funciona',
      desativar2fa.status === 200 &&
      (await chama('/api/seguranca')).corpo.doisFatoresAtivo === false);
    await post('/api/logout');
    confere('sem 2FA, login volta a ser só senha',
      (await post('/api/login',
        { usuario: 'suelen', senha: 'senha-do-painel' })).status === 200);

    await post('/api/logout');
    confere('depois do logout a API volta a recusar', (await chama('/api/resumo')).status === 401);

    console.log(`\n${passou} conferências passaram.`);
  } finally {
    painel.kill();
    gestao.close(); waha.close(); n8n.close();
    fs.rmSync(dados, { recursive: true, force: true });
  }
})().catch(e => { console.error(e.message); process.exit(1); });
