// CardGraf SG — textos padrão e montagem de mensagens.
//
// Texto que o cliente lê mora aqui (ou na configuração viva do painel,
// quando a Suelen edita na aba Mensagem) — nunca espalhado em rotas.
//
// Para que serve: guardar os textos padrão que o cliente lê (resposta
// automática, prospecção, menu, frase do SAIR) e montar as mensagens
// derivadas, num lugar só — texto espalhado em rota/serviço diverge.
// Quem chama: os serviços de resposta automática (resposta/menu/aviso
// de encaminhamento), painel (mensagem editável e prospecção) e
// promoções (nome + SAIR).
// O que ele chama: só formatarTelefone de ./telefones.js, para o aviso
// interno mostrar o WhatsApp legível. Sem rede e sem estado: os textos
// editáveis da aba Mensagem vivem na configuração, estes são o padrão
// de nascimento e a reserva quando nada foi editado.
'use strict';

const { formatarTelefone } = require('./telefones');

// Primeira resposta automática (menu desligado): acolhe e pede as 3
// informações que o atendente precisa (pedido, cidade/bairro, arte).
const MENSAGEM_RESPOSTA_PADRAO = 'Olá! Obrigado pelo retorno 😊\n' +
  'Aguarde um momento, os nossos atendentes já irão lhe responder.\n\n' +
  'Enquanto isso, deixe aqui:\n' +
  '1️⃣ Qual seria o seu pedido?\n' +
  '2️⃣ De onde você é? (cidade/bairro)\n' +
  '3️⃣ Você já possui a arte pronta?';

// Mensagem de prospecção padrão para as lojas. A frase do SAIR não
// mora aqui dentro: quem envia chama garantirOpcaoSair() por cima, para
// valer também quando a dona edita o texto no painel.
const MENSAGEM_PROSPECCAO_PADRAO = 'Olá! Tudo bem? 😊\n' +
  'Meu nome é Suelen, sou atendente da CARDGRAF.\n\n' +
  'Estamos entrando em contato para apresentar nossas soluções em ' +
  'comunicação visual e gráfica rápida: cartões de visita, panfletos, ' +
  'banners, adesivos, sacolas e materiais de divulgação para a sua empresa.\n\n' +
  '📲 Solicite seu orçamento sem compromisso!\n\n' +
  'CARDGRAF – Sua marca merece destaque!\n' +
  'instagram: @cardgrafsg';

// Frase única da saída (regra 18): toda prospecção/promoção oferece
// responder SAIR, e quem responde entra no opt-out e não recebe mais.
const FRASE_SAIR = 'Se não quiser receber mensagens da CardGraf SG, responda SAIR.';

// {nome} é o único marcador suportado nas mensagens editáveis do painel.
// Recebe: o texto editável e o nome da loja/contato (pode vir vazio).
// Devolve: o texto com todo {nome} trocado pelo nome (ou por nada,
// sem deixar marcador cru na mensagem do cliente). Só {nome} existe:
// marcador inventado na tela sai literal, de propósito, para a dona
// ver o erro em vez de a automação adivinhar.
// Exemplo: aplicarNome('Olá, {nome}!', 'Loja X') -> 'Olá, Loja X!'.
function aplicarNome(texto, nome) {
  return String(texto || '').replaceAll('{nome}', nome || '');
}

// Regra 18: a prospecção sempre oferece a saída, sem duplicar a frase se
// o texto editado já a trouxer.
// Recebe: a mensagem pronta para enviar (prospecção ou promoção).
// Devolve: a mesma mensagem com a FRASE_SAIR no fim, se ela ainda não
// oferecer a saída; se já oferece, devolve intacta — duplicar a frase
// passaria impressão de robô e a regra é oferecer, não repetir.
// Exemplo: garantirOpcaoSair('Olá!') -> 'Olá!' + linha em branco +
// 'Se não quiser receber mensagens da CardGraf SG, responda SAIR.'.
function garantirOpcaoSair(texto) {
  const t = String(texto || '');
  return /responda sair|não quiser receber/i.test(t) ? t : `${t}\n\n${FRASE_SAIR}`;
}

// Aviso que chega no WhatsApp da CardGraf quando a loja manda os detalhes:
// protocolo, loja, WhatsApp do cliente, primeira resposta e o pedido.
// Recebe: o contato (protocolo, nome, telefone, primeira resposta,
// detalhes, marca de teste) e o telefone resolvido do remetente.
// Devolve: o texto do aviso interno para o WhatsApp da CardGraf, uma
// informação por linha, pulando o que estiver vazio. O telefone do
// contato manda; o parâmetro é a reserva quando o contato ainda não
// tinha número (ex.: veio de @lid e foi resolvido depois).
// Exemplo: montarAvisoEncaminhamento({ protocolo: 'CG-0001',
// telefone: '55DDD9XXXXXXXX', detalhes: '100 cartões' }) -> linhas com
// protocolo CG-0001, WhatsApp (DDD) 9XXXX-XXXX e o pedido.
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
// Menu numerado opcional (fase 3), só com o menu ligado no painel: a
// resposta 1/2/3 é interpretada por domain/conversa.js. Desligado,
// vale a MENSAGEM_RESPOSTA_PADRAO das 3 perguntas, sem mudança.
const MENSAGEM_MENU_PADRAO = 'Olá! Obrigado pelo retorno 😊\n' +
  'Aguarde um momento, os nossos atendentes já irão lhe responder.\n\n' +
  'Para adiantar, responda com o número:\n' +
  '1️⃣ Quero um orçamento\n' +
  '2️⃣ Já tenho um pedido\n' +
  '3️⃣ Outra dúvida';
// Rótulo de cada opção do menu, para o aviso interno dizer o que a
// pessoa escolheu em palavras, não só o dígito.
const ROTULOS_MENU = {
  1: 'Quero um orçamento', 2: 'Já tenho um pedido', 3: 'Outra dúvida',
};
// Depois da opção do menu, pede os mesmos 3 detalhes da resposta
// clássica — o atendente recebe o pedido completo do mesmo jeito.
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
