// CardGraf SG — textos padrão e montagem de mensagens.
//
// Texto que o cliente lê mora aqui (ou na configuração viva do painel,
// quando a Suelen edita na aba Mensagem) — nunca espalhado em rotas.
'use strict';

const { formatarTelefone } = require('./telefones');

const MENSAGEM_RESPOSTA_PADRAO = 'Olá! Obrigado pelo retorno 😊\n' +
  'Aguarde um momento, os nossos atendentes já irão lhe responder.\n\n' +
  'Enquanto isso, deixe aqui:\n' +
  '1️⃣ Qual seria o seu pedido?\n' +
  '2️⃣ De onde você é? (cidade/bairro)\n' +
  '3️⃣ Você já possui a arte pronta?';

const MENSAGEM_PROSPECCAO_PADRAO = 'Olá! Tudo bem? 😊\n' +
  'Meu nome é Suelen, sou atendente da CARDGRAF.\n\n' +
  'Estamos entrando em contato para apresentar nossas soluções em ' +
  'comunicação visual e gráfica rápida: cartões de visita, panfletos, ' +
  'banners, adesivos, sacolas e materiais de divulgação para a sua empresa.\n\n' +
  '📲 Solicite seu orçamento sem compromisso!\n\n' +
  'CARDGRAF – Sua marca merece destaque!\n' +
  'instagram: @cardgrafsg';

const FRASE_SAIR = 'Se não quiser receber mensagens da CardGraf SG, responda SAIR.';

// {nome} é o único marcador suportado nas mensagens editáveis do painel.
function aplicarNome(texto, nome) {
  return String(texto || '').replaceAll('{nome}', nome || '');
}

// Regra 18: a prospecção sempre oferece a saída, sem duplicar a frase se
// o texto editado já a trouxer.
function garantirOpcaoSair(texto) {
  const t = String(texto || '');
  return /responda sair|não quiser receber/i.test(t) ? t : `${t}\n\n${FRASE_SAIR}`;
}

// Aviso que chega no WhatsApp da CardGraf quando a loja manda os detalhes:
// protocolo, loja, WhatsApp do cliente, primeira resposta e o pedido.
function montarAvisoEncaminhamento(contato, telefone) {
  return [
    contato.teste ? '🧪 TESTE do painel (número digitado para testar o fluxo)' : null,
    `🔔 Novo retorno da prospecção — protocolo ${contato.protocolo}`,
    contato.nome ? `Loja/cliente: ${contato.nome}` : null,
    `WhatsApp: ${formatarTelefone(contato.telefone || telefone)}`,
    contato.primeiraResposta ? `Primeira resposta: ${contato.primeiraResposta}` : null,
    `Pedido/detalhes: ${contato.detalhes}`,
  ].filter(Boolean).join('\n');
}

// Menu numerado opcional (fase 3): só aparece se a dona ligar no
// painel. Desligado, vale MENSAGEM_RESPOSTA_PADRAO (3 perguntas).
const MENSAGEM_MENU_PADRAO = 'Olá! Obrigado pelo retorno 😊\n' +
  'Aguarde um momento, os nossos atendentes já irão lhe responder.\n\n' +
  'Para adiantar, responda com o número:\n' +
  '1️⃣ Quero um orçamento\n' +
  '2️⃣ Já tenho um pedido\n' +
  '3️⃣ Outra dúvida';
const ROTULOS_MENU = {
  1: 'Quero um orçamento', 2: 'Já tenho um pedido', 3: 'Outra dúvida',
};
const MENSAGEM_DETALHES_APOS_MENU = 'Perfeito! Enquanto o atendente ' +
  'não chega, deixe aqui:\n' +
  '1️⃣ Qual seria o seu pedido?\n' +
  '2️⃣ De onde você é? (cidade/bairro)\n' +
  '3️⃣ Você já possui a arte pronta?';

module.exports = {
  MENSAGEM_RESPOSTA_PADRAO, MENSAGEM_PROSPECCAO_PADRAO, FRASE_SAIR,
  MENSAGEM_MENU_PADRAO, ROTULOS_MENU, MENSAGEM_DETALHES_APOS_MENU,
  aplicarNome, garantirOpcaoSair, montarAvisoEncaminhamento,
};
