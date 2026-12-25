// CardGraf SG — máquina de estados da resposta automática (regra pura).
//
// Aqui mora só a DECISÃO: dado o estado do contato e o texto recebido,
// qual é a próxima ação. Quem executa (enviar pelo WAHA, salvar estado,
// marcar loja na gestão) é o server.js. Separar decisão de efeito é o
// que permite testar a regra sem rede, igual às regras de negócio
// isoladas do Sistema de Pedidos.
//
// Estados: aguardando_resposta -> aguardando_detalhes -> encaminhado
//          qualquer um (antes de encaminhado) --"SAIR"--> saiu
// Depois de encaminhado/saiu, só humano atende: a automação não interfere.
'use strict';

const ESTADOS = {
  AGUARDANDO_RESPOSTA: 'aguardando_resposta',
  AGUARDANDO_DETALHES: 'aguardando_detalhes',
  ENCAMINHADO: 'encaminhado',
  SAIU: 'saiu',
};

const ehSair = (texto) => /^sair\b/i.test(String(texto || '').trim());

// Classifica o remetente do webhook: devolve o motivo para ignorar, ou
// null se é conversa individual que pode entrar na máquina de estados.
// Anti-loop (regra 28): grupo, canal e status nunca entram.
function motivoParaIgnorarRemetente(de) {
  const texto = String(de || '');
  if (texto.endsWith('@g.us')) return 'grupo';
  if (texto.endsWith('@newsletter')) return 'canal';
  if (texto.endsWith('@broadcast') || texto === 'status@broadcast') {
    return 'status/broadcast';
  }
  if (!texto.endsWith('@lid') && !texto.endsWith('@c.us') &&
      !texto.endsWith('@s.whatsapp.net')) {
    return 'remetente em formato não reconhecido';
  }
  return null;
}

// Opção do menu numerado: só o dígito (1, 2 ou 3), com ou sem ponto.
function interpretarOpcaoMenu(texto) {
  const m = /^\s*([123])\s*[.)]?\s*$/.exec(String(texto || ''));
  return m ? Number(m[1]) : null;
}

// Decisão da máquina de estados. Retorna uma destas ações:
// 'sair' | 'primeira_resposta' | 'menu' | 'menu_opcao' |
// 'encaminhar' | 'ignorar'
// Menu desligado (padrão): fluxo clássico das 3 perguntas, intacto.
// Menu ligado: primeira resposta recebe o menu ('menu'); a opção
// numerada entra como pedido e pede os detalhes ('menu_opcao');
// texto livre no lugar da opção já é tratado como detalhe
// ('encaminhar'), para ninguém ficar preso no menu.
function decidirProximaAcao(estadoContato, texto,
    { menuAtivo = false, menuEtapa = null } = {}) {
  if (ehSair(texto) && estadoContato !== ESTADOS.ENCAMINHADO) return 'sair';
  if (estadoContato === ESTADOS.AGUARDANDO_RESPOSTA) {
    return menuAtivo ? 'menu' : 'primeira_resposta';
  }
  if (estadoContato === ESTADOS.AGUARDANDO_DETALHES) {
    if (menuAtivo && menuEtapa === 'aguardando_opcao' &&
        interpretarOpcaoMenu(texto)) return 'menu_opcao';
    return 'encaminhar';
  }
  return 'ignorar';
}

// Protocolo sequencial do atendimento: CG-0001, CG-0002, ...
function formatarProtocolo(numero) {
  return 'CG-' + String(numero).padStart(4, '0');
}

module.exports = {
  ESTADOS, ehSair, motivoParaIgnorarRemetente, decidirProximaAcao,
  interpretarOpcaoMenu,
  formatarProtocolo,
};
