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
//
// Para que serve: decidir, sem efeito colateral, o que a resposta
// automática faz com cada mensagem recebida (SAIR, primeira resposta,
// menu, encaminhar ou ignorar) e formatar o protocolo do atendimento.
// Quem chama: só lib/services/servico-resposta-automatica.js, que
// executa a decisão (envia pelo WAHA, salva estado, avisa a CardGraf).
// O que ele chama: nada — sem rede, sem banco, sem relógio. Estado e
// texto entram por parâmetro, a ação sai como texto; é isso que deixa
// testar o fluxo inteiro sem WhatsApp de verdade.
'use strict';

// Os 4 estados do contato na conversa. 'encaminhado' e 'saiu' são
// finais para a automação: depois deles só humano atende, para o robô
// não atropelar o atendente nem insistir com quem pediu para sair.
const ESTADOS = {
  AGUARDANDO_RESPOSTA: 'aguardando_resposta',
  AGUARDANDO_DETALHES: 'aguardando_detalhes',
  ENCAMINHADO: 'encaminhado',
  SAIU: 'saiu',
};

// Recebe: o texto recebido (pode vir vazio/nulo).
// Devolve: true se a mensagem COMEÇA com "sair" (maiúsculas ou não,
// pode ter complemento depois: "SAIR por favor" conta). Começo, não
// meio: "quero sair do grupo" no meio da conversa não é opt-out.
// Exemplo: ehSair('SAIR') -> true; ehSair('não quero sair') -> false.
const ehSair = (texto) => /^sair\b/i.test(String(texto || '').trim());

// Classifica o remetente do webhook: devolve o motivo para ignorar, ou
// null se é conversa individual que pode entrar na máquina de estados.
// Anti-loop (regra 28): grupo, canal e status nunca entram.
// Recebe: o identificador do remetente do webhook ('...@c.us',
// '...@lid', '...@g.us' etc.).
// Devolve: o motivo para ignorar ('grupo', 'canal', 'status/broadcast'
// ou formato não reconhecido) ou null se é conversa individual. O
// motivo vai para o log mascarado: mensagem ignorada em silêncio já
// escondeu bug real (@lid, 20/12/2026). @lid NÃO é ignorado aqui —
// é pessoa com identidade oculta; resolver o telefone é do serviço.
// Exemplo: motivoParaIgnorarRemetente('123@g.us') -> 'grupo';
// motivoParaIgnorarRemetente('55DDD9XXXXXXXX@c.us') -> null.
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
// Recebe: o texto recebido com o menu ligado.
// Devolve: 1, 2 ou 3 se a mensagem é só o dígito (aceita '1', '1.',
// ' 2) '), ou null para qualquer outra coisa — texto livre não é
// opção e segue como detalhe, para ninguém ficar preso no menu.
// Exemplo: interpretarOpcaoMenu('2.') -> 2;
// interpretarOpcaoMenu('quero 2 cartões') -> null.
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
// Recebe: o estado atual do contato, o texto recebido e as opções do
// menu ({ menuAtivo, menuEtapa }).
// Devolve: a ação como texto — 'sair', 'primeira_resposta', 'menu',
// 'menu_opcao', 'encaminhar' ou 'ignorar'. SAIR é conferido primeiro
// (quem pediu para sair não recebe menu), mas depois de 'encaminhado'
// nem SAIR muda o estado aqui: o atendente já assumiu e o opt-out
// dessa conversa é tratado pelo serviço, sem a máquina regredir.
// Exemplo: decidirProximaAcao('aguardando_resposta', 'oi') ->
// 'primeira_resposta'; com 'SAIR' no mesmo estado -> 'sair'.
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
// Recebe: o número sequencial do atendimento (inteiro do banco).
// Devolve: 'CG-0001', 'CG-0002', ... com 4 dígitos no mínimo — o
// código que vai no aviso interno e que a dona cita para achar a
// conversa. Acima de 9999 ele só cresce ('CG-10000'), nunca corta.
// Exemplo: formatarProtocolo(7) -> 'CG-0007'.
function formatarProtocolo(numero) {
  return 'CG-' + String(numero).padStart(4, '0');
}

module.exports = {
  ESTADOS, ehSair, motivoParaIgnorarRemetente, decidirProximaAcao,
  interpretarOpcaoMenu,
  formatarProtocolo,
};
