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
'use strict';

// O WhatsApp guarda alguns números brasileiros sem o nono dígito
// (ex.: 558187654321 em vez de 5581987654321). Comparar sempre sem ele,
// dos dois lados — erro real de 20/12/2026, quando a trava barrou o
// número certo.
function semNono(v) {
  const d = String(v || '').replace(/\D/g, '');
  return (d.length === 13 && d[4] === '9') ? d.slice(0, 4) + d.slice(5) : d;
}

// Normaliza para 55 + DDD + número (12 ou 13 dígitos). Devolve '' se não
// for telefone brasileiro utilizável (ex.: link curto wa.me/message).
function telefoneValido(bruto) {
  let d = String(bruto || '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return ((d.length === 12 || d.length === 13) && d.startsWith('55')) ? d : '';
}

function formatarTelefone(d) {
  const s = String(d || '').replace(/\D/g, '');
  if (s.length === 13) return `(${s.slice(2, 4)}) ${s.slice(4, 9)}-${s.slice(9)}`;
  if (s.length === 12) return `(${s.slice(2, 4)}) ${s.slice(4, 8)}-${s.slice(8)}`;
  return s;
}

// Formas a testar no check-exists do WAHA: o número como veio e a forma
// alternativa com/sem o nono dígito, antes de concluir que não tem
// WhatsApp (regra 13 de docs/REGRAS.md).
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
function mascararIdentificador(de) {
  const texto = String(de || '');
  const [usuario, dominio] = texto.split('@');
  const digitos = String(usuario || '').replace(/\D/g, '');
  const fim = digitos ? `***${digitos.slice(-4)}` : '***';
  return dominio ? `${fim}@${dominio}` : fim;
}

// Extrai o telefone de um identificador do WhatsApp. @lid (identidade
// oculta), grupo, canal e broadcast não carregam telefone: devolve ''.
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
