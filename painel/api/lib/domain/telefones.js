// CardGraf SG — regra única de telefones e identificadores do WhatsApp.
//
// Este módulo é a FONTE CANÔNICA da regra de telefone do painel: toda
// comparação, validação e formatação passa por aqui, nunca por cópia
// solta em outra função (mesmo princípio do Sistema de Pedidos, onde
// dinheiro/datas têm regra única centralizada). Módulo puro: sem rede,
// sem estado, testável isolado (painel/testes/unitarios.js).
//
// Atenção: os workflows do n8n (notebook/ e vps/) repetem telefoneValido
// e semNono dentro do Code node porque o n8n não importa módulos deste
// repositório. Se a regra mudar aqui, mudar lá também — ver
// docs/ARQUITETURA.md, "exceções conhecidas".
//
// Para que serve: normalizar, comparar, formatar e mascarar telefone
// brasileiro e identificador do WhatsApp (@c.us, @lid etc.), sempre do
// mesmo jeito em todo o painel.
// Quem chama: lib/http/configuracao.js (número da sessão), lib/dto/dto.js
// (entrada/saída da tela), lib/clientes/cliente-waha.js (check-exists e
// destino do envio), os serviços de resposta automática, painel,
// promoções e envios, e os vizinhos de domain (promocoes, fila-envios,
// textos).
// O que ele chama: nada — sem rede, sem banco, sem relógio. Recebe texto,
// devolve texto; quem decide o que fazer com o resultado é quem chamou.
'use strict';

// O WhatsApp guarda alguns números brasileiros sem o nono dígito
// (ex.: 55DDDXXXXXXXX em vez de 55DDD9XXXXXXXX). Comparar sempre sem ele,
// dos dois lados — erro real de 20/12/2026, quando a trava barrou o
// número certo.
// Recebe: telefone em qualquer formato (com máscara, @c.us, vazio).
// Devolve: só os dígitos, sem o nono dígito quando é celular brasileiro
// completo (55+DDD+9+8 dígitos). É a forma de COMPARAR dois números:
// semNono('55DDD9XXXXXXXX') e semNono('55DDDXXXXXXXX') dão o mesmo
// resultado, então a mesma pessoa não vira dois contatos.
// Exemplo: semNono('(DDD) 9XXXX-XXXX') -> 'DDDXXXXXXXX' (sem o 55 aqui,
// porque a entrada não tinha; a função não inventa código de país).
function semNono(v) {
  const d = String(v || '').replace(/\D/g, '');
  return (d.length === 13 && d[4] === '9') ? d.slice(0, 4) + d.slice(5) : d;
}

// Normaliza para 55 + DDD + número (12 ou 13 dígitos). Devolve '' se não
// for telefone brasileiro utilizável (ex.: link curto wa.me/message).
// Recebe: o que a pessoa digitou/colou (pode ter máscara e espaços).
// Devolve: '55DDD9XXXXXXXX' ou '55DDDXXXXXXXX' (só dígitos, com país),
// ou '' quando não dá para usar — '' é o sinal de "recusar nomeando o
// campo", nunca de tentar enviar mesmo assim. Sem DDD não completa:
// número curto demais pode ser link/ramal, não telefone.
// Exemplo: telefoneValido('(DDD) 9XXXX-XXXX') -> '55DDD9XXXXXXXX'.
function telefoneValido(bruto) {
  let d = String(bruto || '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return ((d.length === 12 || d.length === 13) && d.startsWith('55')) ? d : '';
}

// Recebe: dígitos normalizados (12 ou 13, com 55).
// Devolve: o número legível para tela/aviso, '(DDD) 9XXXX-XXXX' ou
// '(DDD) XXXX-XXXX'. Fora desses tamanhos devolve os dígitos como
// vieram: formatar nunca pode esconder nem inventar dígito.
// Exemplo: formatarTelefone('55DDD9XXXXXXXX') -> '(DDD) 9XXXX-XXXX'.
function formatarTelefone(d) {
  const s = String(d || '').replace(/\D/g, '');
  if (s.length === 13) return `(${s.slice(2, 4)}) ${s.slice(4, 9)}-${s.slice(9)}`;
  if (s.length === 12) return `(${s.slice(2, 4)}) ${s.slice(4, 8)}-${s.slice(8)}`;
  return s;
}

// Formas a testar no check-exists do WAHA: o número como veio e a forma
// alternativa com/sem o nono dígito, antes de concluir que não tem
// WhatsApp (regra 13 de docs/REGRAS.md).
// Recebe: telefone já normalizado por telefoneValido().
// Devolve: lista com a forma recebida e a alternativa (com/sem nono
// dígito), para o cliente WAHA testar as duas no check-exists antes de
// concluir "sem WhatsApp" — o WhatsApp guarda alguns números sem o
// nono, e testar uma forma só já pulou loja certa (20/12/2026).
// Exemplo: formasComSemNono('55DDD9XXXXXXXX') ->
// ['55DDD9XXXXXXXX', '55DDDXXXXXXXX'].
function formasComSemNono(telefone) {
  const formas = [telefone];
  if (telefone.length === 13 && telefone[4] === '9') {
    formas.push(telefone.slice(0, 4) + telefone.slice(5));
  } else if (telefone.length === 12) {
    formas.push(telefone.slice(0, 4) + '9' + telefone.slice(4));
  }
  return formas;
}

// Mascara identificador para log: só os últimos 4 dígitos + domínio,
// nunca o telefone/@lid inteiro e nunca o conteúdo da mensagem.
// Recebe: identificador do WhatsApp ('55DDD9XXXXXXXX@c.us',
// '...@lid', grupo etc.) ou texto vazio.
// Devolve: '***XXXX@c.us' (só os 4 últimos dígitos + domínio), para o
// log dizer QUEM foi ignorado/encaminhado sem gravar o telefone
// inteiro — log não é lugar de dado pessoal completo.
// Exemplo: mascararIdentificador('55DDD9XXXXXXXX@c.us') -> '***XXXX@c.us'.
function mascararIdentificador(de) {
  const texto = String(de || '');
  const [usuario, dominio] = texto.split('@');
  const digitos = String(usuario || '').replace(/\D/g, '');
  const fim = digitos ? `***${digitos.slice(-4)}` : '***';
  return dominio ? `${fim}@${dominio}` : fim;
}

// Extrai o telefone de um identificador do WhatsApp. @lid (identidade
// oculta), grupo, canal e broadcast não carregam telefone: devolve ''.
// Recebe: identificador cru do webhook ou campo alternativo do WAHA.
// Devolve: os dígitos do telefone quando ele está no identificador
// (@c.us/@s.whatsapp.net ou número brasileiro completo), ou '' para
// @lid/grupo/canal/broadcast — nesses casos o telefone NÃO está ali e
// inventar um a partir do @lid mandaria a resposta para a pessoa errada.
// Exemplo: telefoneDeIdentificador('55DDD9XXXXXXXX@c.us') ->
// '55DDD9XXXXXXXX'; telefoneDeIdentificador('123@lid') -> ''.
function telefoneDeIdentificador(valor) {
  const texto = String(valor || '').trim();
  if (!texto || texto.endsWith('@lid') || texto.endsWith('@g.us') ||
      texto.endsWith('@newsletter') || texto.endsWith('@broadcast')) return '';
  const digitos = texto.replace(/\D/g, '');
  // Telefone brasileiro completo (55 + DDD + número, com ou sem nono dígito)
  // ou identificador @c.us/@s.whatsapp.net com os dígitos do telefone.
  if ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith('55')) return digitos;
  if (texto.endsWith('@c.us') || texto.endsWith('@s.whatsapp.net')) return digitos;
  return '';
}

// O telefone real pode vir nos campos alternativos do payload do WAHA
// (dependem da engine), mesmo quando o remetente é @lid. Erro real de
// 20/12/2026: ignorar @lid fazia a resposta automática não disparar.
// Recebe: o payload inteiro do webhook do WAHA (objeto, pode vir torto).
// Devolve: o primeiro telefone válido achado nos campos alternativos
// (remoteJidAlt, senderPn etc., que variam por engine do WAHA), ou ''
// se nenhum campo trouxer telefone. É assim que a resposta automática
// descobre o número real mesmo quando o remetente vem como @lid.
// Exemplo: telefoneDosCamposAlternativos({ senderPn:
// '55DDD9XXXXXXXX@c.us' }) -> '55DDD9XXXXXXXX'.
function telefoneDosCamposAlternativos(payload) {
  const candidatos = [
    payload?._data?.key?.remoteJidAlt,
    payload?._data?.key?.senderPn,
    payload?._data?.Info?.SenderAlt,
    payload?._data?.Info?.SenderPn,
    payload?.participantPn,
    payload?.senderPn,
    payload?.fromAlt,
  ];
  for (const candidato of candidatos) {
    const telefone = telefoneDeIdentificador(candidato);
    if (telefone) return telefone;
  }
  return '';
}

module.exports = {
  semNono, telefoneValido, formatarTelefone, formasComSemNono,
  mascararIdentificador, telefoneDeIdentificador,
  telefoneDosCamposAlternativos,
};
