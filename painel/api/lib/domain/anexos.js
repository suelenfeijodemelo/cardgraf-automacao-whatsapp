// CardGraf SG — regra pura de anexo da mensagem (imagem ou PDF).
//
// Pedido da Suelen em 21/12/2026: adicionar imagem ou PDF à mensagem
// de prospecção e às promoções. A validação é por CONTEÚDO (assinatura
// dos primeiros bytes), não só pela extensão/tipo declarado: arquivo
// renomeado para .jpg que não é imagem é recusado aqui, antes de
// guardar no banco ou tentar enviar pelo WAHA.
//
// Para que serve: decidir se um anexo (imagem ou PDF) pode entrar na
// mensagem de prospecção/promoção e normalizar o que foi aceito.
// Quem chama: lib/dto/dto.js, na entrada da tela (mensagem e promoção)
// e na saída (o que a tela pode ver do anexo guardado).
// O que ele chama: só ErroValidacao de ../http/erros.js, para recusar
// nomeando o campo. Sem rede e sem banco: recebe o base64 que a tela
// mandou, devolve o anexo limpo ou lança o erro — quem guarda/envia
// é o serviço, depois desta conferência.
'use strict';

const { ErroValidacao } = require('../http/erros');

// 5 MB: folga para arte de divulgação e catálogo em PDF, sem pesar no
// banco, no backup nem no envio (o WhatsApp aceita mais, mas anexo
// grande é o que mais falha em rede móvel do cliente).
const LIMITE_ANEXO_BYTES = 5 * 1024 * 1024;

// Formatos aceitos e a extensão canônica de cada um. WebP entra porque
// arte de divulgação costuma vir nele; GIF/vídeo/áudio ficam fora de
// propósito (prospecção é imagem ou PDF, nada além do pedido).
const TIPOS = {
  'image/jpeg': { extensoes: ['jpg', 'jpeg'], tipo: 'imagem' },
  'image/png': { extensoes: ['png'], tipo: 'imagem' },
  'image/webp': { extensoes: ['webp'], tipo: 'imagem' },
  'application/pdf': { extensoes: ['pdf'], tipo: 'pdf' },
};

// Recebe: os bytes do arquivo (Buffer).
// Devolve: o tipo real pela assinatura dos primeiros bytes
// ('image/jpeg', 'image/png', 'image/webp', 'application/pdf') ou ''
// se não for nenhum deles. É a prova de conteúdo: extensão e tipo
// declarado mentem (arquivo renomeado), a assinatura não.
// Exemplo: detectarTipoMime(Buffer.from('%PDF-1.7')) ->
// 'application/pdf'; detectarTipoMime(Buffer.from('oi')) -> ''.
function detectarTipoMime(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 &&
      bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 &&
      bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 12 &&
      bytes.toString('ascii', 0, 4) === 'RIFF' &&
      bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (bytes.length >= 5 && bytes.toString('ascii', 0, 5) === '%PDF-') {
    return 'application/pdf';
  }
  return '';
}

// Nome seguro para guardar/mostrar/enviar: sem caminho, sem caractere
// estranho, com a extensão certa para o tipo detectado.
// Recebe: o nome que veio do computador da dona e o tipo detectado.
// Devolve: nome curto e seguro para guardar/mostrar/enviar — sem
// caminho (nada de '../../'), sem caractere estranho, com a extensão
// certa para o conteúdo (renomeou .png para .jpg? volta .png).
// Exemplo: nomeSeguro('arte final!!.JPG', 'image/png') ->
// 'arte final.png'.
function nomeSeguro(nomeBruto, tipoMime) {
  const base = String(nomeBruto || 'anexo').split(/[\\/]/).pop()
    .replace(/[^\wÀ-ÿ .()-]/g, '').trim().slice(0, 80) || 'anexo';
  const semExtensao = base.replace(/\.[a-z0-9]{2,5}$/i, '') || 'anexo';
  return `${semExtensao}.${TIPOS[tipoMime].extensoes[0]}`;
}

// Valida { nome, tipoMime, base64 } e devolve o anexo normalizado
// { nome, tipoMime, tipo: 'imagem'|'pdf', tamanho, base64 }.
// Erro nomeia o campo "anexo" e o motivo (tipo, tamanho, conteúdo).
// Recebe: { nome, tipoMime, base64 } como a tela mandou (base64 pode
// vir com o prefixo data:...;base64,) e o nome do campo para o erro.
// Devolve: { nome, tipoMime, tipo: 'imagem'|'pdf', tamanho, base64 }
// já normalizado (tipo pelo conteúdo, base64 recodificado dos bytes).
// Recusa com ErroValidacao nomeando o campo quando: não é objeto,
// base64 inválido/vazio, passa de 5 MB, conteúdo não é imagem/PDF
// aceito, ou o tipo declarado discorda do conteúdo (image/jpg vale
// como jpeg). Recusar aqui, antes do banco/WAHA, é o que faz a tela
// mostrar o motivo em vez de o envio falhar depois em silêncio.
// Exemplo: validarAnexo({ nome: 'arte.png', tipoMime: 'image/png',
// base64: '<PNG em base64>' }) -> { nome: 'arte.png', tipo: 'imagem',
// ... }; o mesmo com um PDF dentro -> erro nomeando 'anexo'.
function validarAnexo(entrada, campo = 'anexo') {
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) {
    throw new ErroValidacao(campo, 'Anexo inválido: escolha uma imagem ' +
      '(JPG, PNG ou WebP) ou um PDF.');
  }
  const base64 = String(entrada.base64 || '').replace(/^data:[^;]+;base64,/, '');
  if (!base64 || !/^[A-Za-z0-9+/=\s]+$/.test(base64)) {
    throw new ErroValidacao(campo, 'Anexo inválido: o arquivo não foi ' +
      'recebido direito. Escolha o arquivo de novo.');
  }
  const bytes = Buffer.from(base64, 'base64');
  if (!bytes.length) {
    throw new ErroValidacao(campo, 'Anexo vazio: escolha um arquivo com conteúdo.');
  }
  if (bytes.length > LIMITE_ANEXO_BYTES) {
    throw new ErroValidacao(campo,
      `Anexo grande demais: ${(bytes.length / 1024 / 1024).toFixed(1)} MB. ` +
      'O limite é 5 MB — reduza a imagem ou comprima o PDF e tente de novo.');
  }
  const detectado = detectarTipoMime(bytes);
  if (!detectado) {
    throw new ErroValidacao(campo, 'Formato não aceito: envie imagem ' +
      'JPG, PNG ou WebP, ou PDF. O conteúdo do arquivo não corresponde ' +
      'a nenhum desses formatos.');
  }
  const declarado = String(entrada.tipoMime || '').toLowerCase();
  if (declarado && declarado !== detectado &&
      !(declarado === 'image/jpg' && detectado === 'image/jpeg')) {
    throw new ErroValidacao(campo,
      `O arquivo foi declarado como ${declarado}, mas o conteúdo é ` +
      `${detectado}. Envie o arquivo original, sem renomear a extensão.`);
  }
  return {
    nome: nomeSeguro(entrada.nome, detectado),
    tipoMime: detectado,
    tipo: TIPOS[detectado].tipo,
    tamanho: bytes.length,
    base64: bytes.toString('base64'),
  };
}

// O que a tela pode ver do anexo: nunca o conteúdo em base64.
// Recebe: o anexo guardado (com base64) ou null.
// Devolve: só o que a tela pode ver — id, nome, tipo, tamanho —
// NUNCA o conteúdo em base64: devolver o arquivo em toda leitura do
// painel pesaria a tela e espalharia o anexo sem necessidade.
// Exemplo: anexoSaidaDTO(null) -> null; com anexo -> { id, nome:
// 'arte.png', tipoMime: 'image/png', tipo: 'imagem', tamanho: 12345 }.
function anexoSaidaDTO(anexo) {
  if (!anexo) return null;
  return {
    id: anexo.id || null, nome: anexo.nome, tipoMime: anexo.tipoMime,
    tipo: anexo.tipo || TIPOS[anexo.tipoMime]?.tipo || 'pdf',
    tamanho: anexo.tamanho || 0,
  };
}

module.exports = {
  LIMITE_ANEXO_BYTES, TIPOS, detectarTipoMime, validarAnexo, anexoSaidaDTO,
};
