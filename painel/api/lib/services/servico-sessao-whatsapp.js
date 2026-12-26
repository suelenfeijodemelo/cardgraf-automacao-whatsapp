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
// --- Guia de estudo (Lote 2, services) ---
// Para que serve: comandar a sessão 'default' do WAHA pelo cartão
// Sessão do WhatsApp (aba Início), sem a tela falar com o WAHA.
// Quem chama: rotas/sessao.js (só logada; QR e comandos ainda exigem
// o cabeçalho do painel contra CSRF — essa trava mora na rota).
// O que ele chama: cliente-waha.js (status/controle/QR; a chave do
// WAHA fica lá dentro) e o DTO de saída, que filtra o que a tela vê.
'use strict';

const { ErroAplicacao } = require('../http/erros');
const { sessaoWhatsappSaidaDTO } = require('../dto/dto');
const { logInfo } = require('../http/log');

// AVISOS: texto que a tela mostra depois de cada ação, já dizendo o
// próximo passo (ler QR, aguardar WORKING). Fica aqui, e não na tela,
// para a mensagem acompanhar a regra: quem executa explica o efeito.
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

// criarServicoSessaoWhatsapp({ waha })
// Recebe: só o cliente do WAHA pronto. Devolve { status, controlar,
// qrCode }. Exemplo: server.js monta uma vez e entrega a rotas/sessao.js.
// Não recebe banco porque sessão é estado do WAHA, não do painel:
// guardar cópia aqui só criaria uma segunda verdade desatualizada.
function criarServicoSessaoWhatsapp({ waha }) {
  // status() — Recebe: nada. Devolve o status já filtrado pelo DTO
  // (alcançável, status, se o número confere), sem chave nem dado
  // interno do WAHA. Exemplo: cartão da aba Início ao abrir a tela.
  async function status() {
    return sessaoWhatsappSaidaDTO(await waha.status());
  }

  // controlar(acao)
  // Recebe: 'iniciar', 'parar', 'reiniciar' ou 'reconectar' (a rota
  // já validou pelo DTO). Devolve { ok, acao, acaoEfetiva, aviso,
  // sessao } com o status relido depois do comando, para a tela não
  // mostrar o estado velho. Exemplo: controlar('parar') para a sessão
  // e devolve o aviso de que nada sai até voltar a WORKING.
  // Porquê do 'reconectar' inteligente: a dona não precisa saber se
  // a sessão está parada (aí é iniciar) ou viva aguardando QR/FAILED
  // (aí é reiniciar para gerar QR novo). WAHA fora do ar vira erro
  // 502 nomeado, em vez de comando enviado para o vazio. O log grava
  // a ação pedida E a efetiva, para o diagnóstico não se perder.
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

  // qrCode() — Recebe: nada. Devolve a imagem do QR (via cliente
  // WAHA) só em SCAN_QR_CODE; fora disso lança erro nomeado com o
  // status atual. Exemplo: sessão WORKING pede QR e recebe 409
  // explicando, em vez de imagem quebrada. Cuidado: QR é credencial
  // de pareamento — passa em memória para a tela logada, sem log,
  // sem banco e sem arquivo; quem lê o QR conecta o número.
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

// Só a fábrica é exportada: AVISOS é detalhe interno deste arquivo.
module.exports = { criarServicoSessaoWhatsapp };
