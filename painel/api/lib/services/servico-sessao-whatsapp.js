// CardGraf SG — serviço da sessão do WhatsApp (cartão Sessão, aba
// Início): status, iniciar/parar/reiniciar/reconectar a sessão
// `default` do WAHA e QR Code quando ela aguarda leitura.
//
// A tela só pede; quem fala com o WAHA é lib/clientes/cliente-waha.js (a chave
// nunca sai do servidor) e quem decide é este serviço. Parar exige
// confirmação na tela (a rota audita); reconectar escolhe iniciar
// (sessão parada) ou reiniciar (sessão viva aguardando QR/FAILED).
// O QR Code é credencial de pareamento: passa em memória da rota
// logada para a tela, sem log e sem gravar em banco/arquivo.
'use strict';

const { ErroAplicacao } = require('../http/erros');
const { sessaoWhatsappSaidaDTO } = require('../dto/dto');
const { logInfo } = require('../http/log');

const AVISOS = {
  iniciar: 'Sessão iniciada no WAHA. Se aparecer o QR Code, leia com ' +
    'o WhatsApp do número da automação (Aparelhos conectados).',
  parar: 'Sessão parada no WAHA. Nada será enviado nem respondido ' +
    'até iniciar de novo e o status voltar a WORKING.',
  reiniciar: 'Sessão reiniciada no WAHA. Aguarde alguns segundos e ' +
    'confira o status; se pedir QR Code, leia com o celular.',
  reconectar: 'Reconexão pedida ao WAHA. Se aparecer o QR Code, leia ' +
    'com o WhatsApp do número da automação (Aparelhos conectados).',
};

function criarServicoSessaoWhatsapp({ waha }) {
  async function status() {
    return sessaoWhatsappSaidaDTO(await waha.status());
  }

  async function controlar(acao) {
    let acaoEfetiva = acao;
    if (acao === 'reconectar') {
      const atual = await waha.status();
      if (!atual.alcancavel) {
        throw new ErroAplicacao(
          'WAHA fora do ar: não consegui reconectar a sessão. ' +
          'Confira se o container do WAHA está rodando na VPS.',
          502, 'WAHA_INDISPONIVEL');
      }
      // Parada/inexistente: iniciar. Viva (SCAN_QR_CODE, FAILED,
      // STARTING, WORKING): reiniciar para gerar QR novo/conectar.
      acaoEfetiva = (!atual.status || atual.status === 'STOPPED')
        ? 'iniciar' : 'reiniciar';
    }
    await waha.controlarSessao(acaoEfetiva);
    logInfo('sessao-whatsapp', `ação ${acao} executada (${acaoEfetiva})`);
    return { ok: true, acao, acaoEfetiva, aviso: AVISOS[acao],
      sessao: await status() };
  }

  // QR só quando a sessão aguarda leitura; fora disso, erro nomeado
  // com o status atual em vez de imagem vazia/quebrada na tela.
  async function qrCode() {
    const atual = await waha.status();
    if (!atual.alcancavel) {
      throw new ErroAplicacao(
        'WAHA fora do ar: não consegui buscar o QR Code. ' +
        'Confira se o container do WAHA está rodando na VPS.',
        502, 'WAHA_INDISPONIVEL');
    }
    if (atual.status !== 'SCAN_QR_CODE') {
      throw new ErroAplicacao(
        'A sessão não está aguardando leitura de QR Code ' +
        `(status atual: ${atual.status || 'desconhecido'}). ` +
        'Use Reconectar para gerar um QR Code novo.',
        409, 'QR_INDISPONIVEL');
    }
    return waha.obterQrCode();
  }

  return { status, controlar, qrCode };
}

module.exports = { criarServicoSessaoWhatsapp };
