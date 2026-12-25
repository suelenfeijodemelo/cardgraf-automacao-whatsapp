// CardGraf SG — testes unitários dos módulos puros de painel/api/lib/.
//
// Rodam sem rede e sem subir o painel: node painel/testes/unitarios.js
// Regra da casa (docs/REGRAS.md): erro corrigido ganha teste — vários
// casos abaixo nasceram de erros reais de 20/12/2026, marcados no nome.
'use strict';

const assert = require('node:assert');
const telefones = require('../api/lib/domain/telefones');
const senha = require('../api/lib/seguranca/senha');
const datas = require('../api/lib/domain/datas');
const textos = require('../api/lib/domain/textos');
const conversa = require('../api/lib/domain/conversa');
const dto = require('../api/lib/dto/dto');
const anexos = require('../api/lib/domain/anexos');
const promocoes = require('../api/lib/domain/promocoes');
const totp = require('../api/lib/seguranca/totp');
const filaEnvios = require('../api/lib/domain/fila-envios');
const { criarClienteBrevo } = require('../api/lib/clientes/cliente-brevo');
const { ErroAplicacao, ErroValidacao } = require('../api/lib/http/erros');
const { carregarConfiguracao } = require('../api/lib/http/configuracao');
const { migrarEstado, criarRepositorioEstado, VERSAO_ATUAL } =
  require('../api/lib/repositories/repositorio-estado');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let total = 0;
function ok(nome, fn) {
  fn();
  total++;
  console.log(`ok ${total} - ${nome}`);
}

// ---- telefones
ok('semNono remove o nono dígito (erro real: trava barrou o número certo)', () => {
  assert.strictEqual(telefones.semNono('5581987654321'), '558187654321');
  assert.strictEqual(telefones.semNono('558187654321'), '558187654321');
  assert.strictEqual(telefones.semNono(''), '');
});
ok('telefoneValido normaliza com DDD e recusa link curto/inválido', () => {
  assert.strictEqual(telefones.telefoneValido('(81) 99624-3106'), '5581996243106');
  assert.strictEqual(telefones.telefoneValido('81996243106'), '5581996243106');
  assert.strictEqual(telefones.telefoneValido('wa.me/message/ABC'), '');
  assert.strictEqual(telefones.telefoneValido('123'), '');
});
ok('formatarTelefone com e sem nono dígito', () => {
  assert.strictEqual(telefones.formatarTelefone('5581996243106'), '(81) 99624-3106');
  assert.strictEqual(telefones.formatarTelefone('558196243106'), '(81) 9624-3106');
});
ok('formasComSemNono testa as duas formas antes de concluir sem WhatsApp', () => {
  assert.deepStrictEqual(telefones.formasComSemNono('5581996243106'),
    ['5581996243106', '558196243106']);
  assert.deepStrictEqual(telefones.formasComSemNono('558196243106'),
    ['558196243106', '5581996243106']);
});
ok('mascararIdentificador não expõe telefone/@lid inteiro no log', () => {
  assert.strictEqual(telefones.mascararIdentificador('5581996243106@c.us'), '***3106@c.us');
  assert.strictEqual(telefones.mascararIdentificador('123456789012345@lid'), '***2345@lid');
});
ok('telefoneDeIdentificador: @lid/grupo/canal não carregam telefone (erro real @lid)', () => {
  assert.strictEqual(telefones.telefoneDeIdentificador('123456789012345@lid'), '');
  assert.strictEqual(telefones.telefoneDeIdentificador('120363000000000000@g.us'), '');
  assert.strictEqual(telefones.telefoneDeIdentificador('5581996243106@c.us'), '5581996243106');
  assert.strictEqual(telefones.telefoneDeIdentificador('5581996243106@s.whatsapp.net'), '5581996243106');
});
ok('telefoneDosCamposAlternativos acha o telefone real atrás do @lid', () => {
  assert.strictEqual(telefones.telefoneDosCamposAlternativos(
    { _data: { key: { remoteJidAlt: '5581996243106@s.whatsapp.net' } } }), '5581996243106');
  assert.strictEqual(telefones.telefoneDosCamposAlternativos(
    { _data: { Info: { SenderAlt: '5581996243106@s.whatsapp.net' } } }), '5581996243106');
  assert.strictEqual(telefones.telefoneDosCamposAlternativos({}), '');
  assert.strictEqual(telefones.telefoneDosCamposAlternativos(null), '');
});

// ---- senha
ok('hash gerado confere, senha errada não, formato sem $ (erro real do Compose)', () => {
  const hash = senha.gerarHashSenha('senha-de-teste-123');
  assert.match(hash, /^scrypt:[0-9a-f]+:[0-9a-f]+$/);
  assert.ok(!hash.includes('$'));
  assert.strictEqual(senha.conferirSenha('senha-de-teste-123', hash), true);
  assert.strictEqual(senha.conferirSenha('outra-senha', hash), false);
  assert.strictEqual(senha.conferirSenha('senha-de-teste-123', 'lixo'), false);
});
ok('hash antigo com $ continua aceito na leitura', () => {
  const hash = senha.gerarHashSenha('senha-de-teste-123').replaceAll(':', '$');
  assert.strictEqual(senha.conferirSenha('senha-de-teste-123', hash), true);
});
ok('comparacaoSegura: vazio nunca casa', () => {
  assert.strictEqual(senha.comparacaoSegura('abc', 'abc'), true);
  assert.strictEqual(senha.comparacaoSegura('abc', 'abd'), false);
  assert.strictEqual(senha.comparacaoSegura('', ''), false);
  assert.strictEqual(senha.comparacaoSegura(null, 'abc'), false);
});

// ---- datas (America/Recife, UTC-3)
ok('hojeRecife usa o fuso de Recife, não o do servidor', () => {
  // 2026-12-21T02:30Z ainda é 20/12 às 23:30 em Recife.
  assert.strictEqual(datas.hojeRecife(new Date('2026-12-21T02:30:00Z')), '2026-12-20');
});
ok('dentroDoHorario: seg–sáb 8h–18h, domingo fora', () => {
  assert.strictEqual(datas.dentroDoHorario(new Date('2026-12-21T12:00:00Z')), true); // seg 9h
  assert.strictEqual(datas.dentroDoHorario(new Date('2026-12-21T23:00:00Z')), false); // seg 20h
  assert.strictEqual(datas.dentroDoHorario(new Date('2026-12-20T15:00:00Z')), false); // dom 12h
});
ok('proximaExecucao: seg–sáb às 9h, pula domingo e o dia já passado', () => {
  assert.strictEqual(datas.proximaExecucao(new Date('2026-12-21T11:00:00Z')),
    '2026-12-21T09:00:00-03:00'); // seg 8h -> hoje 9h
  assert.strictEqual(datas.proximaExecucao(new Date('2026-12-20T15:00:00Z')),
    '2026-12-21T09:00:00-03:00'); // dom -> seg
  assert.strictEqual(datas.proximaExecucao(new Date('2026-12-26T15:00:00Z')),
    '2026-12-28T09:00:00-03:00'); // sáb 12h -> seg
});

ok('janela de envio: padrão seg–sáb 8h–18h preservado', () => {
  assert.deepStrictEqual(datas.janelaEfetiva(undefined),
    { diasSemana: [1, 2, 3, 4, 5, 6], horaInicio: 8, horaFim: 18 });
  assert.strictEqual(datas.descreverJanela(undefined), 'seg–sáb, 8h–18h');
  // Configuração guardada inválida cai no padrão (falha fechada).
  assert.deepStrictEqual(datas.janelaEfetiva(
    { diasSemana: [], horaInicio: 0, horaFim: 24 }),
    { diasSemana: [1, 2, 3, 4, 5, 6], horaInicio: 8, horaFim: 18 });
  assert.strictEqual(datas.normalizarJanela(
    { diasSemana: [1], horaInicio: 18, horaFim: 18 }), null);
});
ok('janela customizada: dentro/fora em dias e horas escolhidos', () => {
  // ter/qua/sex, 18h–21h (ex.: só depois do expediente).
  const janela = { diasSemana: [5, 2, 3, 2], horaInicio: 18, horaFim: 21 };
  assert.deepStrictEqual(datas.normalizarJanela(janela).diasSemana, [2, 3, 5]);
  // 2026-12-22 é terça; 22h UTC = 19h Recife -> dentro.
  assert.strictEqual(datas.dentroDaJanela(
    new Date('2026-12-22T22:00:00Z'), janela), true);
  // Terça 12h Recife: dia certo, hora fora.
  assert.strictEqual(datas.dentroDaJanela(
    new Date('2026-12-22T15:00:00Z'), janela), false);
  // Segunda 19h Recife: hora certa, dia fora.
  assert.strictEqual(datas.dentroDaJanela(
    new Date('2026-12-21T22:00:00Z'), janela), false);
  // Fim é exclusivo: terça 21h Recife já está fora; 18h está dentro.
  assert.strictEqual(datas.dentroDaJanela(
    new Date('2026-12-23T00:00:00Z'), janela), false);
  assert.strictEqual(datas.dentroDaJanela(
    new Date('2026-12-22T21:00:00Z'), janela), true);
  assert.strictEqual(datas.descreverJanela(janela), 'ter, qua, sex, 18h–21h');
  // Domingo pode entrar na janela se ela escolher.
  assert.strictEqual(datas.dentroDaJanela(new Date('2026-12-20T15:00:00Z'),
    { diasSemana: [0], horaInicio: 8, horaFim: 18 }), true);
});
ok('agendamento 9h respeita a janela: próxima execução e fora dela', () => {
  const terQua = { diasSemana: [2, 3], horaInicio: 8, horaFim: 18 };
  // Segunda 8h Recife -> terça 9h (segunda não está na janela).
  assert.strictEqual(datas.proximaExecucao(
    new Date('2026-12-21T11:00:00Z'), terQua), '2026-12-22T09:00:00-03:00');
  assert.strictEqual(datas.agendamentoDentroDaJanela(terQua), true);
  // Janela que começa às 10h: 9h fora -> agendamento não promete data.
  const tarde = { diasSemana: [1, 2, 3, 4, 5], horaInicio: 10, horaFim: 20 };
  assert.strictEqual(datas.agendamentoDentroDaJanela(tarde), false);
  assert.strictEqual(datas.proximaExecucao(
    new Date('2026-12-21T11:00:00Z'), tarde), null);
  // Último disparo devido: domingo no padrão seg–sáb cobra o sábado,
  // não inventa disparo de domingo; antes das 9h cobra o dia anterior.
  assert.strictEqual(datas.ultimoHorarioAgendado(
    new Date('2026-12-20T15:00:00Z')), '2026-12-19T09:00:00-03:00');
  assert.strictEqual(datas.ultimoHorarioAgendado(
    new Date('2026-12-21T07:40:00Z')), '2026-12-19T09:00:00-03:00');
  assert.strictEqual(datas.ultimoHorarioAgendado(
    new Date('2026-12-21T12:00:00Z')), '2026-12-21T09:00:00-03:00');
  assert.strictEqual(datas.ultimoHorarioAgendado(
    new Date('2026-12-21T12:00:00Z'), tarde), null);
});
ok('DTO janela de envio: valida dias, horas e início < fim nomeando o campo', () => {
  assert.deepStrictEqual(dto.janelaEnvioDTO(
    { diasSemana: [6, 1, 1], horaInicio: 9, horaFim: 20 }),
    { diasSemana: [1, 6], horaInicio: 9, horaFim: 20 });
  assert.throws(() => dto.janelaEnvioDTO(
    { diasSemana: [], horaInicio: 8, horaFim: 18 }),
    e => e.campo === 'diasSemana');
  assert.throws(() => dto.janelaEnvioDTO(
    { diasSemana: [7], horaInicio: 8, horaFim: 18 }),
    e => e.campo === 'diasSemana');
  assert.throws(() => dto.janelaEnvioDTO(
    { diasSemana: [1], horaInicio: 18, horaFim: 18 }),
    e => e.campo === 'horaFim');
  assert.throws(() => dto.janelaEnvioDTO(
    { diasSemana: [1], horaInicio: 20, horaFim: 9 }),
    e => e.campo === 'horaFim');
  assert.throws(() => dto.janelaEnvioDTO(
    { diasSemana: [1], horaInicio: 8.5, horaFim: 18 }),
    e => e.campo === 'horaInicio');
  assert.throws(() => dto.janelaEnvioDTO(
    { diasSemana: [1], horaInicio: 8, horaFim: 25 }),
    e => e.campo === 'horaFim');
  const saida = dto.janelaEnvioSaidaDTO(null, true);
  assert.strictEqual(saida.descricao, 'seg–sáb, 8h–18h');
  assert.strictEqual(saida.dentroDaJanela, true);
});
ok('DTO sessão WhatsApp: ação conhecida e saída sem chave/identificador cru', () => {
  assert.deepStrictEqual(dto.sessaoWhatsappDTO('parar'), { acao: 'parar' });
  assert.strictEqual(dto.sessaoWhatsappDTO('apagar'), null);
  const saida = dto.sessaoWhatsappSaidaDTO({
    alcancavel: true, status: 'SCAN_QR_CODE', numeroConectado: null,
    numeroEsperado: '(81) 99999-0000', numeroEsperadoConfigurado: true,
    numeroConfere: false,
    chave: 'segredo', chatId: '123@lid', meId: '5581999990000@c.us',
  });
  assert.strictEqual(saida.aguardandoQr, true);
  assert.ok(!JSON.stringify(saida).includes('segredo'));
  assert.ok(!JSON.stringify(saida).includes('@lid'));
  assert.ok(!('meId' in saida) && !('chatId' in saida));
});

// ---- textos
ok('aplicarNome troca {nome} e limpa quando não há nome', () => {
  assert.strictEqual(textos.aplicarNome('Olá, {nome}!', 'Loja X'), 'Olá, Loja X!');
  assert.strictEqual(textos.aplicarNome('Olá, {nome}!', ''), 'Olá, !');
});
ok('garantirOpcaoSair acrescenta uma vez só (regra 18)', () => {
  const com = textos.garantirOpcaoSair('Mensagem de teste');
  assert.ok(com.endsWith(textos.FRASE_SAIR));
  assert.strictEqual(textos.garantirOpcaoSair(com), com);
});
ok('montarAvisoEncaminhamento traz protocolo, WhatsApp e detalhes', () => {
  const aviso = textos.montarAvisoEncaminhamento({
    teste: true, protocolo: 'CG-0007', nome: 'Loja X',
    telefone: '5581996243106', primeiraResposta: 'Oi', detalhes: '100 cartões',
  }, '');
  assert.match(aviso, /TESTE do painel/);
  assert.match(aviso, /protocolo CG-0007/);
  assert.match(aviso, /\(81\) 99624-3106/);
  assert.match(aviso, /100 cartões/);
});
ok('texto padrão da resposta automática não menciona cálculo de entrega', () => {
  assert.ok(!/entrega|frete/i.test(textos.MENSAGEM_RESPOSTA_PADRAO));
  assert.match(textos.MENSAGEM_RESPOSTA_PADRAO, /arte pronta/);
});

// ---- conversa (máquina de estados)
ok('decidirProximaAcao segue aguardando_resposta -> detalhes -> encaminhado', () => {
  assert.strictEqual(conversa.decidirProximaAcao('aguardando_resposta', 'Oi'), 'primeira_resposta');
  assert.strictEqual(conversa.decidirProximaAcao('aguardando_detalhes', '100 cartões'), 'encaminhar');
  assert.strictEqual(conversa.decidirProximaAcao('encaminhado', 'e aí?'), 'ignorar');
  assert.strictEqual(conversa.decidirProximaAcao('saiu', 'Oi'), 'ignorar');
});
ok('SAIR encerra antes do encaminhamento, não depois', () => {
  assert.strictEqual(conversa.decidirProximaAcao('aguardando_resposta', 'SAIR'), 'sair');
  assert.strictEqual(conversa.decidirProximaAcao('aguardando_detalhes', 'sair por favor'), 'sair');
  assert.strictEqual(conversa.decidirProximaAcao('encaminhado', 'SAIR'), 'ignorar');
});
ok('motivoParaIgnorarRemetente: grupo/canal/status fora, @lid dentro (erro real @lid)', () => {
  assert.strictEqual(conversa.motivoParaIgnorarRemetente('120363000000000000@g.us'), 'grupo');
  assert.strictEqual(conversa.motivoParaIgnorarRemetente('123@newsletter'), 'canal');
  assert.strictEqual(conversa.motivoParaIgnorarRemetente('status@broadcast'), 'status/broadcast');
  assert.strictEqual(conversa.motivoParaIgnorarRemetente('123456789012345@lid'), null);
  assert.strictEqual(conversa.motivoParaIgnorarRemetente('5581996243106@c.us'), null);
  assert.strictEqual(conversa.motivoParaIgnorarRemetente('qualquer-coisa'),
    'remetente em formato não reconhecido');
});
ok('formatarProtocolo sequencial com zeros', () => {
  assert.strictEqual(conversa.formatarProtocolo(1), 'CG-0001');
  assert.strictEqual(conversa.formatarProtocolo(123), 'CG-0123');
});

// ---- DTOs (validação nas fronteiras, rodada 2 de arquitetura)
ok('DTO de login/comando nomeia o campo errado, sem erro genérico', () => {
  assert.deepStrictEqual(dto.loginDTO({ usuario: 'admin', senha: 'x', codigo: '' }),
    { usuario: 'admin', senha: 'x', codigo: '' });
  assert.throws(() => dto.loginDTO({ usuario: 'admin' }),
    e => e instanceof ErroValidacao && e.campo === 'senha' && e.status === 400);
  assert.throws(() => dto.comandoDTO('modo', { modo: 'turbo' }),
    e => e.campo === 'modo' && /Modo inválido/.test(e.message));
  assert.throws(() => dto.comandoDTO('envios-reais', { ativo: 'sim' }),
    e => e.campo === 'ativo');
  assert.strictEqual(dto.comandoDTO('acao-que-nao-existe', {}), null);
});
ok('DTO de mensagem/encaminhamento/teste valida telefone e tamanho', () => {
  assert.throws(() => dto.mensagemDTO({ texto: 'curta' }),
    e => e.campo === 'texto');
  assert.throws(() => dto.respostaAutomaticaDTO(
    { texto: '', numeroEncaminhamento: '123' }),
    e => e.campo === 'numeroEncaminhamento');
  assert.strictEqual(dto.respostaAutomaticaDTO(
    { texto: '', numeroEncaminhamento: '(81) 99624-3106' })
    .numeroEncaminhamento, '5581996243106');
  assert.strictEqual(dto.comandoDTO('testar-fluxo',
    { telefone: '81933332222' }).telefone, '5581933332222');
  assert.throws(() => dto.aplicarTodasDTO({ confirmacao: 'sim' }),
    e => e.campo === 'confirmacao' && /TROCAR/.test(e.message));
});
ok('DTO da execução do workflow converte e limita, campo errado nomeado', () => {
  const execucao = dto.execucaoDTO({ origem: 'agendamento', simulacao: false,
    limite: 15, enviadas: 1, resultados: [
      { id: 1, nome: 'Loja Um', telefone: '5581988887777',
        resultado: 'enviado_e_marcado' }] });
  assert.strictEqual(execucao.resultados[0].telefone, '(81) 98888-7777');
  assert.strictEqual(execucao.resultados[0].telefoneDigitos, '5581988887777');
  assert.throws(() => dto.execucaoDTO({ resultados: 'não-é-lista' }),
    e => e.campo === 'resultados');
  assert.throws(() => dto.execucaoDTO({ enviadas: -1 }),
    e => e.campo === 'enviadas');
});
ok('DTO do webhook do WAHA separa evento/mensagem e mantém campos @lid', () => {
  const evento = dto.webhookWahaDTO({ event: 'message', payload: {
    id: 'm1', from: '123456789012345@lid', fromMe: false, body: ' Oi ',
    _data: { key: { remoteJidAlt: '5581996243106@s.whatsapp.net' } } } });
  assert.strictEqual(evento.evento, 'message');
  assert.strictEqual(evento.mensagem.de, '123456789012345@lid');
  assert.strictEqual(evento.mensagem.texto, 'Oi');
  assert.strictEqual(telefones.telefoneDosCamposAlternativos(evento.mensagem.bruto),
    '5581996243106');
  assert.throws(() => dto.webhookWahaDTO('texto-solto'),
    e => e.campo === 'webhook');
});
ok('DTOs de resposta externa: sessão/check-exists/lid/lojas da gestão', () => {
  assert.deepStrictEqual(dto.sessaoWahaDTO(
    { status: 'WORKING', me: { id: '558199990000@c.us' } }),
    { status: 'WORKING', meId: '558199990000@c.us' });
  // chatId aceito pode não ser o telefone digitado (erro real HTTP 500)
  assert.deepStrictEqual(dto.conferenciaWhatsAppDTO(
    { numberExists: true, chatId: '558199991111@c.us' }, '5581999991111'),
    { existe: true, chatId: '558199991111@c.us' });
  assert.deepStrictEqual(dto.conferenciaWhatsAppDTO(
    { numberExists: false, chatId: null }, '5581999991111'),
    { existe: false, chatId: null });
  assert.strictEqual(dto.lidDTO({ pn: '5581996243106@c.us' }).pn,
    '5581996243106@c.us');
  const lista = dto.listaLojasGestaoDTO({ data: { paginas: 2, itens: [
    { id: 1, nome: 'Loja', telefone: null, mensagem: null }] } });
  assert.strictEqual(lista.paginas, 2);
  assert.strictEqual(lista.itens[0].telefone, '');
  assert.strictEqual(lista.itens[0].observacoes, '');
});

// ---- configuração validada na subida
ok('configuração avisa o que falta pelo nome da variável, sem segredo', () => {
  const { avisos, erros } = carregarConfiguracao({}, '/tmp');
  // Sem DATABASE_URL o painel não sobe com arquivo: erro nomeado.
  assert.strictEqual(erros.length, 1);
  assert.ok(erros[0].includes('DATABASE_URL'));
  assert.ok(erros[0].includes('atualizar-banco.sh'));
  assert.ok(avisos.some(a => a.includes('PAINEL_SENHA_HASH')));
  assert.ok(avisos.some(a => a.includes('NUMERO_ESPERADO')));
  assert.ok(avisos.some(a => a.includes('falha fechada')));
});
ok('configuração do banco: URL válida entra, inválida é nomeada', () => {
  const boa = carregarConfiguracao(
    { DATABASE_URL: 'postgres://cardgraf:segredo@banco:5432/cardgraf_painel' },
    '/tmp');
  assert.ok(!boa.erros.some(e => e.includes('DATABASE_URL')));
  assert.ok(!JSON.stringify(boa.avisos).includes('segredo'));
  const ruim = carregarConfiguracao({ DATABASE_URL: 'arquivo.json' }, '/tmp');
  assert.ok(ruim.erros.some(e => e.includes('DATABASE_URL')));
});
ok('configuração inválida vira erro nomeado e falha fechada', () => {
  const { config, erros } = carregarConfiguracao({
    PORT: 'abc', NUMERO_ESPERADO: '123', WAHA_URL: 'não-é-url',
    PAINEL_SENHA_HASH: 'formato-errado', PAINEL_TOKEN: 'segredo-que-nao-vaza',
  }, '/tmp');
  assert.strictEqual(config.porta, 8080);
  assert.strictEqual(config.numeroEsperado, '');
  assert.ok(erros.some(e => e.includes('PORT')));
  assert.ok(erros.some(e => e.includes('NUMERO_ESPERADO')));
  assert.ok(erros.some(e => e.includes('WAHA_URL')));
  assert.ok(erros.some(e => e.includes('PAINEL_SENHA_HASH')));
  assert.ok(!erros.join(' ').includes('segredo-que-nao-vaza'));
});

// ---- migrations do estado (estado.json versionado)
ok('migration de estado antigo completa interruptores desligados e protocolo', () => {
  const antigo = { config: { modo: 'teste1' }, execucoes: [],
    contatos: { '558188887777': { telefone: '5581988887777',
      estado: 'encaminhado', protocolo: 'CG-0007' } },
    proximoProtocolo: 1 };
  const { estado, versaoOrigem, aplicadas } = migrarEstado(antigo);
  assert.strictEqual(versaoOrigem, 1);
  assert.deepStrictEqual(aplicadas.map(m => m.versao), [2, 3, 4]);
  assert.strictEqual(estado.versaoSchema, VERSAO_ATUAL);
  assert.strictEqual(estado.config.modo, 'teste1'); // preserva o que havia
  assert.strictEqual(estado.config.enviosReaisAtivos, false); // falha fechada
  assert.strictEqual(estado.config.respostaAutomaticaAtiva, false);
  assert.deepStrictEqual(estado.respostas, []);
  assert.strictEqual(estado.contatos['558188887777'].encaminhamentoPendente, false);
  assert.strictEqual(estado.proximoProtocolo, 8); // nunca repete CG-0007
});
ok('migration é idempotente e versão futura não é rebaixada', () => {
  const { estado } = migrarEstado({ config: {} });
  const deNovo = migrarEstado(estado);
  assert.deepStrictEqual(deNovo.aplicadas, []);
  assert.deepStrictEqual(deNovo.estado, estado);
  const futuro = migrarEstado({ versaoSchema: VERSAO_ATUAL + 1, config: {} });
  assert.strictEqual(futuro.futura, true);
  assert.strictEqual(futuro.estado.versaoSchema, VERSAO_ATUAL + 1);
});
ok('repositório migra com backup automático e não migra de novo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-estado-'));
  try {
    fs.writeFileSync(path.join(dir, 'estado.json'),
      JSON.stringify({ config: { modo: 'quinze' }, contatos: {} }));
    const repo = criarRepositorioEstado(dir);
    repo.carregar();
    assert.strictEqual(repo.estado.versaoSchema, VERSAO_ATUAL);
    assert.strictEqual(repo.estado.config.modo, 'quinze');
    const backups = fs.readdirSync(dir)
      .filter(f => f.includes('antes-migracao-v1-para-v' + VERSAO_ATUAL));
    assert.strictEqual(backups.length, 1);
    assert.strictEqual(
      JSON.parse(fs.readFileSync(path.join(dir, backups[0]), 'utf8'))
        .config.modo, 'quinze');
    // segunda subida: já migrado, nenhum backup novo
    criarRepositorioEstado(dir).carregar();
    assert.strictEqual(fs.readdirSync(dir)
      .filter(f => f.includes('antes-migracao')).length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
ok('estado corrompido vai para backup e painel nasce no padrão seguro', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-estado-'));
  try {
    fs.writeFileSync(path.join(dir, 'estado.json'), '{quebrado');
    const repo = criarRepositorioEstado(dir);
    repo.carregar();
    assert.strictEqual(repo.estado.config.modo, 'simulacao');
    assert.strictEqual(repo.estado.config.enviosReaisAtivos, false);
    assert.ok(fs.readdirSync(dir).some(f => f.includes('.corrompido-')));
    assert.strictEqual(JSON.parse(
      fs.readFileSync(path.join(dir, 'estado.json'), 'utf8')).versaoSchema,
      VERSAO_ATUAL);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});


// ---- envelope de erro: código estável (padrão do Sistema de Pedidos)
ok('ErroAplicacao carrega codigo estável, padrão por status ou explícito', () => {
  assert.strictEqual(new ErroAplicacao('x', 401).codigo, 'NAO_AUTENTICADO');
  assert.strictEqual(new ErroAplicacao('x', 403).codigo, 'SEM_PERMISSAO');
  assert.strictEqual(new ErroAplicacao('x', 404).codigo, 'ROTA_NAO_ENCONTRADA');
  assert.strictEqual(new ErroAplicacao('x', 502).codigo,
    'SERVICO_EXTERNO_INDISPONIVEL');
  assert.strictEqual(new ErroAplicacao('x', 500).codigo, 'ERRO_INTERNO');
  const senha = new ErroAplicacao('x', 403, 'SEM_PERMISSAO', 'senha');
  assert.strictEqual(senha.codigo, 'SEM_PERMISSAO');
  assert.strictEqual(senha.campo, 'senha');
  const validacao = new ErroValidacao('modo', 'Modo inválido.');
  assert.strictEqual(validacao.codigo, 'VALIDACAO');
  assert.strictEqual(validacao.status, 400);
});

// ---- confirmação digitada continua só para TROCAR; limpar banco
// não tem DTO, botão nem rota (decisão da Suelen em 21/12/2026)
ok('DTO de confirmação nomeia campo errado, com código', () => {
  assert.deepStrictEqual(
    dto.aplicarTodasDTO({ confirmacao: 'TROCAR' }),
    { confirmacao: 'TROCAR' });
  assert.throws(() => dto.aplicarTodasDTO({ confirmacao: 'sim' }),
    e => e.codigo === 'CONFIRMACAO_INVALIDA' && e.campo === 'confirmacao');
  assert.strictEqual(dto.limparBancoDTO, undefined);
});

// ---- DTOs de saída: campo interno não vaza para a tela
ok('DTOs de saída são lista branca (sem hash, chatId/@lid, telefoneDigitos)', () => {
  const config = dto.configSaidaDTO({ modo: 'teste1', enviosReaisAtivos: true,
    tokenInterno: 'nao-vaza', painelSenhaHash: 'nao-vaza' });
  assert.strictEqual(config.modo, 'teste1');
  assert.ok(!('tokenInterno' in config) && !('painelSenhaHash' in config));
  const execucao = dto.execucaoSaidaDTO({ id: 'e1', origem: 'painel',
    resultados: [{ id: 1, nome: 'Loja', telefone: '(81) 98888-7777',
      telefoneDigitos: '5581988887777', chatId: '5581988887777@c.us',
      resultado: 'enviado_e_marcado' }],
    selecionadas: [{ id: 1, nome: 'Loja', telefone: '5581988887777' }] });
  assert.deepStrictEqual(Object.keys(execucao.resultados[0]).sort(),
    ['id', 'motivo', 'nome', 'resultado', 'telefone']);
  assert.deepStrictEqual(execucao.selecionadas, [{ id: 1, nome: 'Loja' }]);
  const resposta = dto.respostaSaidaDTO({ tipo: 'encaminhado',
    protocolo: 'CG-0001', chatIdResposta: '123@lid', lid: '123@lid',
    tokenHash: 'nao-vaza', detalhe: 'ok' });
  assert.deepStrictEqual(Object.keys(resposta).sort(),
    ['detalhe', 'nome', 'protocolo', 'registradaEm', 'telefone', 'tipo']);
});

// ---- separação web/api: tela e dados são pastas irmãs da api/
ok('configuração aponta a tela para ../web e os dados para ../data', () => {
  const base = path.join('/repo', 'painel', 'api');
  const { config } = carregarConfiguracao({}, base);
  assert.strictEqual(config.diretorioPublico,
    path.join('/repo', 'painel', 'web'));
  assert.strictEqual(config.diretorioDados,
    path.join('/repo', 'painel', 'data'));
  const container = carregarConfiguracao(
    { PAINEL_DATA_DIR: '/data' }, '/app/api').config;
  assert.strictEqual(container.diretorioPublico, path.join('/app', 'web'));
  assert.strictEqual(container.diretorioDados, '/data');
});


// ---- anexo da mensagem (imagem/PDF validado por conteúdo)
const PNG_1PX = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3]);
const PDF_MIN = Buffer.from('%PDF-1.4 conteudo ficticio');
ok('anexo válido: PNG e PDF detectados pelo conteúdo, nome seguro', () => {
  const png = anexos.validarAnexo({ nome: '../arte final.png',
    tipoMime: 'image/png', base64: PNG_1PX.toString('base64') });
  assert.strictEqual(png.tipo, 'imagem');
  assert.strictEqual(png.nome, 'arte final.png');
  const pdf = anexos.validarAnexo({ nome: 'catalogo.pdf',
    tipoMime: 'application/pdf', base64: PDF_MIN.toString('base64') });
  assert.strictEqual(pdf.tipo, 'pdf');
  assert.ok(!('base64' in anexos.anexoSaidaDTO({ id: 'a1', ...png })));
});
ok('anexo inválido é recusado nomeando o campo (renomeado, tipo, tamanho)', () => {
  assert.throws(() => anexos.validarAnexo({ nome: 'x.jpg',
    tipoMime: 'image/jpeg',
    base64: Buffer.from('nao e imagem').toString('base64') }),
    e => e.campo === 'anexo' && /Formato não aceito/.test(e.message));
  assert.throws(() => anexos.validarAnexo({ nome: 'x.jpg',
    tipoMime: 'image/jpeg', base64: PNG_1PX.toString('base64') }),
    e => e.campo === 'anexo' && /conteúdo é image\/png/.test(e.message));
  const grande = Buffer.concat([PDF_MIN,
    Buffer.alloc(anexos.LIMITE_ANEXO_BYTES)]);
  assert.throws(() => anexos.validarAnexo({ nome: 'x.pdf',
    tipoMime: 'application/pdf', base64: grande.toString('base64') }),
    e => e.campo === 'anexo' && /limite é 5 MB/.test(e.message));
  assert.throws(() => dto.anexoMensagemDTO({ anexo: null }),
    e => e.campo === 'anexo');
});

// ---- listas de promoção: números, deduplicação e limite diário
ok('interpretarNumeros: colado e CSV, dedup ignorando o nono dígito', () => {
  const r = promocoes.interpretarNumeros(
    '81988887777\n(81) 98888-7777\nMaria;81977776666\nnome,telefone\n12345678');
  assert.deepStrictEqual(r.numeros, ['5581988887777', '5581977776666']);
  assert.strictEqual(r.duplicados, 1);
  assert.deepStrictEqual(r.invalidos, ['12345678']);
  const csv = promocoes.interpretarNumeros('Ana,81966665555\nBeto;5581955554444');
  assert.deepStrictEqual(csv.numeros, ['5581966665555', '5581955554444']);
});
ok('limite diário de promoções: só enviado conta, por data de Recife', () => {
  const historico = [
    ...Array.from({ length: 14 }, () => ({ dataRecife: '2026-12-21', resultado: 'enviado' })),
    { dataRecife: '2026-12-21', resultado: 'pulado_sair' },
    { dataRecife: '2026-12-21', resultado: 'erro_envio' },
    { dataRecife: '2026-12-20', resultado: 'enviado' },
  ];
  assert.deepStrictEqual(promocoes.resumoLimiteDiario(historico, '2026-12-21'),
    { limite: 15, enviadosHoje: 14, restantesHoje: 1 });
});
ok('DTO de lista de promoção valida nome/mensagem/números e anexo', () => {
  const lista = dto.listaPromocaoDTO({ nome: 'Dezembro',
    mensagem: 'Promoção de dezembro na CardGraf SG, aproveite!',
    numeros: '81988887777\n81988887777',
    anexo: { nome: 'arte.png', tipoMime: 'image/png',
      base64: PNG_1PX.toString('base64') } });
  assert.deepStrictEqual(lista.numeros, ['5581988887777']);
  assert.strictEqual(lista.duplicados, 1);
  assert.strictEqual(lista.anexo.tipo, 'imagem');
  assert.throws(() => dto.listaPromocaoDTO({ nome: '', mensagem: 'x'.repeat(30),
    numeros: '81988887777' }), e => e.campo === 'nome');
  assert.throws(() => dto.listaPromocaoDTO({ nome: 'L',
    mensagem: 'x'.repeat(30), numeros: 'sem numero' }),
    e => e.campo === 'numeros');
  const saida = dto.listaPromocaoSaidaDTO(
    { id: 'l1', nome: 'L', mensagem: 'm', numeros: ['5581988887777'] },
    { id: 'a1', nome: 'arte.png', tipoMime: 'image/png', tipo: 'imagem',
      tamanho: 11, base64: 'nao-vaza' });
  assert.ok(!JSON.stringify(saida).includes('nao-vaza'));
});
ok('migration v4: anexos/listas/optouts nascem e quem saiu entra no opt-out', () => {
  const { estado, aplicadas } = migrarEstado({ versaoSchema: 3, config: {},
    contatos: { '558188887777': { telefone: '5581988887777', estado: 'saiu' } } });
  assert.deepStrictEqual(aplicadas.map(m => m.versao), [4]);
  assert.deepStrictEqual(estado.optouts, ['558188887777']);
  assert.deepStrictEqual(estado.listasPromocao, []);
  assert.strictEqual(estado.config.anexoMensagemId, null);
});

// ---- 2FA TOTP (fase 1): vetor conhecido RFC 6238 + janela + recuperação
ok('TOTP: base32 ida e volta e vetor RFC 6238 (SHA1)', () => {
  assert.strictEqual(totp.codificarBase32(Buffer.from('12345678901234567890')),
    'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  // RFC 6238: T=59s -> 94287082 (8 dígitos); 6 dígitos = 287082.
  const segredo = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.strictEqual(totp.codigoTotp(segredo, new Date(59000)), '287082');
  assert.strictEqual(totp.decodificarBase32('não é base32!'), null);
});
ok('TOTP: janela ±1 passo aceita, fora da janela e formato errado recusam', () => {
  const segredo = totp.gerarSegredoTotp();
  const agora = new Date('2026-12-21T12:00:00Z');
  const codigo = totp.codigoTotp(segredo, agora);
  assert.ok(totp.verificarTotp(segredo, codigo, { agora }));
  assert.ok(totp.verificarTotp(segredo, codigo,
    { agora: new Date(agora.getTime() + 30000) }));
  assert.ok(!totp.verificarTotp(segredo, codigo,
    { agora: new Date(agora.getTime() + 120000) }));
  assert.ok(!totp.verificarTotp(segredo, '12345', { agora }));
  assert.ok(!totp.verificarTotp(segredo, 'abcdef', { agora }));
  assert.ok(totp.uriOtpauth(segredo, 'admin').startsWith('otpauth://totp/'));
});
ok('códigos de recuperação: hash guardado, uso único por índice', () => {
  const { codigos, hashes } = totp.gerarCodigosRecuperacao(8);
  assert.strictEqual(codigos.length, 8);
  assert.ok(hashes.every(h => /^[0-9a-f]{64}$/.test(h)));
  assert.ok(!JSON.stringify(hashes).includes(codigos[0].replace('-', '')));
  assert.strictEqual(totp.indiceCodigoRecuperacao(hashes, codigos[3]), 3);
  assert.strictEqual(totp.indiceCodigoRecuperacao(hashes,
    codigos[3].toLowerCase().replace('-', ' ')), 3);
  assert.strictEqual(totp.indiceCodigoRecuperacao(hashes, 'XXXX-XXXX'), -1);
});
ok('DTO login/2FA/auditoria: código opcional e saída sem dado sensível', () => {
  assert.strictEqual(dto.loginDTO({ usuario: 'a', senha: 'b' }).codigo, '');
  assert.strictEqual(dto.loginDTO({ usuario: 'a', senha: 'b', codigo: '123456' }).codigo,
    '123456');
  assert.throws(() => dto.doisFatoresDTO({ codigo: '123456' }),
    e => e.campo === 'senha');
  const saida = dto.auditoriaSaidaDTO({ registradaEm: 'x', ator: 'admin',
    acao: 'login', resultado: 'sucesso', detalhe: 'ok', ip: '10.0.0.1' });
  assert.ok(!('ip' in saida));
});
ok('configuração: API não serve estático por padrão (painel-web serve)', () => {
  const padrao = carregarConfiguracao(
    { DATABASE_URL: 'postgres://u:s@banco:5432/base' }, '/tmp');
  assert.strictEqual(padrao.config.servirEstatico, false);
  const fallback = carregarConfiguracao(
    { DATABASE_URL: 'postgres://u:s@banco:5432/base',
      PAINEL_SERVIR_ESTATICO: 'true' }, '/tmp');
  assert.strictEqual(fallback.config.servirEstatico, true);
});


ok('fila: transições validadas e incerto só sai por resolução manual', () => {
  assert.ok(filaEnvios.transicaoValida('pendente', 'enviando'));
  assert.ok(filaEnvios.transicaoValida('enviando', 'aceito'));
  assert.ok(filaEnvios.transicaoValida('aceito', 'marcado'));
  assert.ok(filaEnvios.transicaoValida('aceito', 'incerto'));
  assert.ok(filaEnvios.transicaoValida('incerto', 'falhou'));
  assert.ok(!filaEnvios.transicaoValida('marcado', 'pendente'));
  assert.ok(!filaEnvios.transicaoValida('pendente', 'marcado'));
  assert.ok(!filaEnvios.transicaoValida('incerto', 'enviando'));
});
ok('fila: chave de idempotência ignora o nono dígito', () => {
  const a = filaEnvios.chaveIdempotencia({ origem: 'promocao',
    referenciaId: 'lista-1', telefone: '5581988887777',
    dataRecife: '2026-12-21' });
  const b = filaEnvios.chaveIdempotencia({ origem: 'promocao',
    referenciaId: 'lista-1', telefone: '558188887777',
    dataRecife: '2026-12-21' });
  assert.strictEqual(a, b);
});
ok('limite global: resumo soma prospecção + promoções', () => {
  const r = filaEnvios.resumoUsoDiario(
    { prospeccao: 10, promocoes: 5 }, '2026-12-21');
  assert.strictEqual(r.totalHoje, 15);
  assert.strictEqual(r.restantesHoje, 0);
});
ok('pausa por SAIR: percentual e mínimo de envios', () => {
  assert.ok(filaEnvios.devePausarPorSair(
    { enviadas: 20, sair: 5, percentual: 20, minimoEnvios: 10 }));
  assert.ok(!filaEnvios.devePausarPorSair(
    { enviadas: 4, sair: 2, percentual: 20, minimoEnvios: 10 }));
  assert.ok(!filaEnvios.devePausarPorSair(
    { enviadas: 20, sair: 4, percentual: 20, minimoEnvios: 10 }));
});
ok('funil: taxas sem divisão por zero enganosa', () => {
  const t = filaEnvios.taxasFunil({ enviadas: 0, respostas: 0, sair: 0,
    protocolos: 0, orcamentos: 0, pedidos: 0 });
  assert.strictEqual(t.respostaPct, null);
  const t2 = filaEnvios.taxasFunil({ enviadas: 100, respostas: 10,
    sair: 5, protocolos: 5, orcamentos: 2, pedidos: 1 });
  assert.strictEqual(t2.respostaPct, 10);
  assert.strictEqual(t2.pedidoPct, 50);
});
ok('menu numerado: desligado mantém 3 perguntas, ligado pede opção', () => {
  assert.strictEqual(conversa.decidirProximaAcao(
    'aguardando_resposta', 'oi'), 'primeira_resposta');
  assert.strictEqual(conversa.decidirProximaAcao(
    'aguardando_resposta', 'oi', { menuAtivo: true }), 'menu');
  assert.strictEqual(conversa.decidirProximaAcao(
    'aguardando_detalhes', '1',
    { menuAtivo: true, menuEtapa: 'aguardando_opcao' }), 'menu_opcao');
  assert.strictEqual(conversa.decidirProximaAcao(
    'aguardando_detalhes', 'quero 100 cartões',
    { menuAtivo: true, menuEtapa: 'aguardando_opcao' }), 'encaminhar');
  assert.strictEqual(conversa.interpretarOpcaoMenu('2.'), 2);
  assert.strictEqual(conversa.interpretarOpcaoMenu('quero'), null);
});
ok('DTOs fases 1/2/3: reserva, transição, resolução, funil, campanha', () => {
  assert.strictEqual(dto.filaReservaDTO({ origem: 'promocao',
    telefone: '81988887777' }).telefone, '5581988887777');
  assert.throws(() => dto.filaReservaDTO({ origem: 'x',
    telefone: '81988887777' }), e => e.campo === 'origem');
  assert.throws(() => dto.filaTransicaoDTO({ para: 'voando' }),
    e => e.campo === 'para');
  assert.throws(() => dto.resolverIncertoDTO({ resolucao: 'reenviar' }),
    e => e.campo === 'resolucao');
  assert.throws(() => dto.marcarProtocoloDTO({ campo: 'venda' }),
    e => e.campo === 'campo');
  assert.throws(() => dto.configuracaoCampanhaDTO(
    { pausaPercentual: 101 }), e => e.campo === 'pausaPercentual');
  assert.strictEqual(dto.backupStatusDTO(
    { resultado: 'falha' }).resultado, 'falha');
});
ok('configuração: alerta Brevo incompleto avisa sem vazar chave', () => {
  const { avisos } = carregarConfiguracao(
    { DATABASE_URL: 'postgres://u:s@banco:5432/base',
      BREVO_API_KEY: 'chave-secreta-de-teste' }, '/tmp');
  assert.ok(avisos.some(a => /Alertas por e-mail incompletos/.test(a)));
  assert.ok(!avisos.join(' ').includes('chave-secreta-de-teste'));
});
ok('Brevo: sem configuração não está configurado (falha fechada)', () => {
  assert.strictEqual(criarClienteBrevo({}).configurado(), false);
  assert.strictEqual(criarClienteBrevo({ brevoApiKey: 'x',
    alertaEmailRemetente: 'a@exemplo.com',
    alertaEmailDestinatario: 'b@exemplo.com' }).configurado(), true);
});

ok('alertas: destinatário padrão da dona, trocável por variável', () => {
  const padrao = carregarConfiguracao(
    { DATABASE_URL: 'postgres://u:s@banco:5432/base' }, '/tmp');
  assert.strictEqual(padrao.config.alertaEmailDestinatario,
    'suelenfeijodesigner@gmail.com');
  const trocado = carregarConfiguracao(
    { DATABASE_URL: 'postgres://u:s@banco:5432/base',
      ALERTA_EMAIL_DESTINO: 'outro@exemplo.com' }, '/tmp');
  assert.strictEqual(trocado.config.alertaEmailDestinatario,
    'outro@exemplo.com');
});

console.log(`\n${total} testes unitários passaram.`);

