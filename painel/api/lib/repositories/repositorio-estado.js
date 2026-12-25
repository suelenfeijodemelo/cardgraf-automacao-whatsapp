// CardGraf SG — formato do estado do painel e migrations do arquivo
// antigo (estado.json). LEGADO desde 21/12/2026: por decisão da Suelen,
// os dados moram no PostgreSQL (lib/repositories/repositorio-banco.js + lib/repositories/banco/,
// migrations SQL em painel/api/migrations/). Este módulo continua existindo
// só para (1) definir o estado padrão/configuração padrão e (2) migrar
// o estado.json antigo para o formato atual na importação única para o
// banco. criarRepositorioEstado (arquivo) não é mais usado em produção.
//
// O estado guarda configuração viva, histórico, contatos da resposta
// automática e sessões do painel. Como o formato evolui, o arquivo tem
// `versaoSchema` e cada mudança de formato é uma migration numerada,
// aplicada na subida, em ordem, uma única vez:
//
// - migration aplicada NÃO se edita: formato novo = migration nova
//   (mesma regra das migrations do banco do Sistema de Pedidos);
// - antes de migrar, backup automático do arquivo como estava
//   (estado.json.antes-migracao-vX-para-vY-<data>), permissão 600;
// - migration é idempotente: rodar de novo não muda nada;
// - estado de versão MAIOR que a do código (voltar versão do painel)
//   não é rebaixado nem apagado: sobe como está e avisa no log;
// - arquivo corrompido não é sobrescrito em silêncio: vai para
//   estado.json.corrompido-<data> e o painel nasce no padrão seguro
//   (simulação, interruptores desligados).
//
// Quem usa o estado (serviços) não sabe onde ele mora: pede ao
// repositório e manda salvar. Trocar JSON por banco um dia é trocar
// este arquivo, não o painel inteiro.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { logInfo, logErro } = require('../http/log');

const VERSAO_ATUAL = 4;

function configPadrao() {
  return {
    modo: 'simulacao', // simulacao | teste1 | quinze (limite da execução)
    enviosReaisAtivos: false, // interruptor: desligado = tudo vira simulação
    pausado: false,
    agendamentoAtivo: false,
    // Quando o agendamento foi ligado (período de graça do alerta
    // "execução agendada não rodou": na estreia ainda não houve
    // disparo, então ausência de execução não é falha). null =
    // desligado ou ligado antes deste campo existir.
    agendamentoAtivadoEm: null,
    mensagemPadrao: '',
    respostaAutomaticaAtiva: false, // interruptor da resposta automática
    mensagemRespostaAutomatica: '', // vazio = texto padrão do código
    numeroEncaminhamento: '', // vazio = ENCAMINHAMENTO_NUMERO do .env
    anexoMensagemId: null, // anexo (imagem/PDF) da mensagem de prospecção
    seguranca2fa: null, // 2FA TOTP opcional (segredo+hashes; nunca vai à tela)
    // Fase 3 (21/12/2026): menu numerado opcional da resposta
    // automática (desligado = fluxo atual de 3 perguntas, intacto) e
    // pausa automática de campanha se SAIR passar do limite.
    menuNumeradoAtivo: false,
    menuNumeradoTexto: '', // vazio = texto padrão do código
    pausaSairPercentual: 20, // % de SAIR sobre enviadas que pausa
    pausaSairMinimoEnvios: 10, // mínimo de envios p/ a pausa valer
    campanhaPausadaPorSair: false,
    campanhaPausaMotivo: null,
    campanhaPausadaEm: null,
    // Janela de envio configurável (dias 0=dom..6=sáb + horas inteiras
    // America/Recife). Nasce no padrão histórico seg–sáb 8h–18h; mora
    // na tabela configuracao (chave/valor JSONB), sem migration nova.
    janelaEnvio: { diasSemana: [1, 2, 3, 4, 5, 6], horaInicio: 8, horaFim: 18 },
    atualizadoEm: null,
  };
}

function estadoPadrao() {
  return {
    versaoSchema: VERSAO_ATUAL,
    config: configPadrao(),
    execucoes: [], // mais recente primeiro
    // Resposta automática: contatos por telefone (sem nono dígito) e o
    // histórico das conversas conduzidas. Estados: aguardando_resposta ->
    // aguardando_detalhes -> encaminhado (ou saiu, se responder SAIR).
    contatos: {},
    respostas: [], // mais recente primeiro
    proximoProtocolo: 1,
    mensagensProcessadas: [], // ids do WAHA já tratados (anti-duplicação)
    sessoes: {}, // tokenHash -> {criadaEm, expiraEm}
    // Anexo da mensagem e promoções (21/12/2026): arquivos por id
    // (conteúdo em base64 aqui; BYTEA no PostgreSQL), listas nomeadas,
    // histórico de envios de promoção e quem pediu SAIR (opt-out).
    anexos: {},
    listasPromocao: [],
    promocoesHistorico: [], // mais recente primeiro
    optouts: [], // chaves sem nono dígito de quem respondeu SAIR
  };
}

const ehObjeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Migrations em ordem. Cada uma recebe o estado da versão anterior e
// devolve o da sua versão. NÃO editar migration já aplicada em alguma
// VPS: corrigir formato é migration nova, com número seguinte.
const MIGRACOES = [
  {
    versao: 2,
    nome: 'configuracao-e-colecoes',
    // Estado antigo (sem versaoSchema) podia não ter os interruptores
    // novos nem as coleções da resposta automática. Completa com o
    // padrão seguro: interruptor que falta nasce DESLIGADO (falha
    // fechada), nunca ligado por omissão.
    aplicar(estado) {
      estado.config = { ...configPadrao(),
        ...(ehObjeto(estado.config) ? estado.config : {}) };
      if (!Array.isArray(estado.execucoes)) estado.execucoes = [];
      if (!Array.isArray(estado.respostas)) estado.respostas = [];
      if (!Array.isArray(estado.mensagensProcessadas)) {
        estado.mensagensProcessadas = [];
      }
      if (!ehObjeto(estado.contatos)) estado.contatos = {};
      if (!ehObjeto(estado.sessoes)) estado.sessoes = {};
      return estado;
    },
  },
  {
    versao: 3,
    nome: 'contatos-e-protocolo',
    // Contatos ganharam avisoEncaminhamento/encaminhamentoPendente/
    // erroEncaminhamento (reenvio após falha). Normaliza os antigos e
    // garante que o próximo protocolo nunca repete um já emitido.
    aplicar(estado) {
      let maiorProtocolo = 0;
      for (const contato of Object.values(estado.contatos || {})) {
        if (!ehObjeto(contato)) continue;
        contato.encaminhamentoPendente = !!contato.encaminhamentoPendente;
        if (contato.erroEncaminhamento === undefined) {
          contato.erroEncaminhamento = null;
        }
        const m = /^CG-(\d+)$/.exec(String(contato.protocolo || ''));
        if (m) maiorProtocolo = Math.max(maiorProtocolo, Number(m[1]));
      }
      const atual = Number(estado.proximoProtocolo);
      estado.proximoProtocolo = Math.max(
        Number.isInteger(atual) && atual > 0 ? atual : 1, maiorProtocolo + 1);
      estado.execucoes = (estado.execucoes || []).slice(0, 200);
      estado.respostas = (estado.respostas || []).slice(0, 200);
      estado.mensagensProcessadas =
        (estado.mensagensProcessadas || []).slice(-500);
      return estado;
    },
  },
  {
    versao: 4,
    nome: 'anexos-e-promocoes',
    // Anexo da mensagem, listas de promoção, histórico delas e
    // opt-outs nascem vazios; contato que já estava em 'saiu' entra
    // no opt-out para nunca mais receber, nem promoção.
    aplicar(estado) {
      estado.config = { ...configPadrao(),
        ...(ehObjeto(estado.config) ? estado.config : {}) };
      if (!ehObjeto(estado.anexos)) estado.anexos = {};
      if (!Array.isArray(estado.listasPromocao)) estado.listasPromocao = [];
      if (!Array.isArray(estado.promocoesHistorico)) {
        estado.promocoesHistorico = [];
      }
      if (!Array.isArray(estado.optouts)) estado.optouts = [];
      for (const [chave, contato] of Object.entries(estado.contatos || {})) {
        if (contato && contato.estado === 'saiu' &&
            !estado.optouts.includes(chave)) estado.optouts.push(chave);
      }
      return estado;
    },
  },
];

// Aplica as migrations que faltam. Função pura (não toca disco) para
// ser testável: devolve { estado, versaoOrigem, aplicadas, futura }.
function migrarEstado(bruto) {
  const estado = JSON.parse(JSON.stringify(ehObjeto(bruto) ? bruto : {}));
  const versaoOrigem = Number.isInteger(estado.versaoSchema)
    ? estado.versaoSchema : 1;
  if (versaoOrigem > VERSAO_ATUAL) {
    return { estado, versaoOrigem, aplicadas: [], futura: true };
  }
  const aplicadas = [];
  for (const migracao of MIGRACOES) {
    if (migracao.versao <= versaoOrigem) continue;
    migracao.aplicar(estado);
    estado.versaoSchema = migracao.versao;
    aplicadas.push(migracao);
  }
  if (!aplicadas.length) estado.versaoSchema = VERSAO_ATUAL;
  return { estado, versaoOrigem, aplicadas, futura: false };
}

function carimboArquivo(agora = new Date()) {
  return agora.toISOString().replace(/[:.]/g, '-');
}

// Repositório: carrega (migrando se preciso), guarda em memória e salva
// de forma atômica (arquivo temporário + rename, permissão 600).
function criarRepositorioEstado(diretorioDados) {
  const caminhoEstado = path.join(diretorioDados, 'estado.json');
  let estado = estadoPadrao();

  function salvar() {
    fs.mkdirSync(diretorioDados, { recursive: true });
    const temporario = caminhoEstado + '.tmp';
    fs.writeFileSync(temporario, JSON.stringify(estado, null, 2),
      { mode: 0o600 });
    fs.renameSync(temporario, caminhoEstado);
  }

  function copiarParaBackup(sufixo) {
    const destino = `${caminhoEstado}.${sufixo}`;
    fs.copyFileSync(caminhoEstado, destino);
    fs.chmodSync(destino, 0o600);
    return destino;
  }

  function carregar() {
    let brutoTexto;
    try {
      brutoTexto = fs.readFileSync(caminhoEstado, 'utf8');
    } catch {
      estado = estadoPadrao(); // primeira vez: padrão seguro
      return estado;
    }
    let bruto;
    try {
      bruto = JSON.parse(brutoTexto);
      if (!ehObjeto(bruto)) throw new Error('estado não é um objeto');
    } catch (e) {
      const backup = copiarParaBackup(
        `corrompido-${carimboArquivo()}`);
      logErro('estado', 'estado.json ilegível (' + e.message + '); ' +
        `arquivo original guardado em ${path.basename(backup)} e painel ` +
        'iniciado no padrão seguro (simulação, interruptores desligados).');
      estado = estadoPadrao();
      salvar();
      return estado;
    }
    const { estado: migrado, versaoOrigem, aplicadas, futura } =
      migrarEstado(bruto);
    estado = migrado;
    if (futura) {
      logErro('estado', `estado.json é da versão ${versaoOrigem}, maior ` +
        `que a deste painel (${VERSAO_ATUAL}). Nada foi rebaixado nem ` +
        'apagado; atualize o painel para a versão que gerou esse estado.');
      return estado;
    }
    if (aplicadas.length) {
      const backup = copiarParaBackup(
        `antes-migracao-v${versaoOrigem}-para-v${VERSAO_ATUAL}-` +
        carimboArquivo());
      salvar();
      logInfo('estado', 'migration do estado aplicada: ' +
        aplicadas.map(m => `v${m.versao} (${m.nome})`).join(', ') +
        `. Backup do estado anterior em ${path.basename(backup)}.`);
    } else {
      // Versão atual: só completa chave de configuração que falte, em
      // memória, sem reescrever o arquivo à toa.
      estado.config = { ...configPadrao(), ...(estado.config || {}) };
    }
    return estado;
  }

  // Backup das mensagens antigas das lojas antes da troca em massa
  // (aba Mensagem). Fica no volume de dados, nunca no repositório.
  function salvarBackupMensagens(lojas, hoje) {
    fs.mkdirSync(diretorioDados, { recursive: true });
    const arquivo = path.join(diretorioDados,
      `backup-mensagens-${hoje}-${Date.now()}.json`);
    fs.writeFileSync(arquivo, JSON.stringify(
      lojas.map(l => ({ id: l.id, nome: l.nome, mensagem: l.mensagem })),
      null, 2), { mode: 0o600 });
    return path.basename(arquivo);
  }

  return {
    get estado() { return estado; },
    carregar,
    salvar,
    salvarBackupMensagens,
    caminhoEstado,
    diretorioDados,
  };
}

module.exports = {
  VERSAO_ATUAL, MIGRACOES, configPadrao, estadoPadrao, migrarEstado,
  criarRepositorioEstado,
};
