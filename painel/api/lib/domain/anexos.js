// CardGraf SG — regra pura de anexo da mensagem (imagem ou PDF).
//
// Pedido da Suelen em 21/12/2026: adicionar imagem ou PDF à mensagem
// de prospecção e às promoções. A validação é por CONTEÚDO (assinatura
// dos primeiros bytes), não só pela extensão/tipo declarado: arquivo
// renomeado para .jpg que não é imagem é recusado aqui, antes de
// guardar no banco ou tentar enviar pelo WAHA.
'use strict';

const { ErroValidacao } = require('../http/erros');

// 5 MB: folga para arte de divulgação e catálogo em PDF, sem pesar no
// banco, no backup nem no envio (o WhatsApp aceita mais, mas anexo
// grande é o que mais falha em rede móvel do cliente).
const LIMITE_ANEXO_BYTES = 5 * 1024 * 1024;

const TIPOS = {
  'image/jpeg': { extensoes: ['jpg', 'jpeg'], tipo: 'imagem' },
  'image/png': { extensoes: ['png'], tipo: 'imagem' },
  'image/webp': { extensoes: ['webp'], tipo: 'imagem' },
  'application/pdf': { extensoes: ['pdf'], tipo: 'pdf' },
};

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
function nomeSeguro(nomeBruto, tipoMime) {
  const base = String(nomeBruto || 'anexo').split(/[\\/]/).pop()
    .replace(/[^\wÀ-ÿ .()-]/g, '').trim().slice(0, 80) || 'anexo';
  const semExtensao = base.replace(/\.[a-z0-9]{2,5}$/i, '') || 'anexo';
  return `${semExtensao}.${TIPOS[tipoMime].extensoes[0]}`;
}

// Valida { nome, tipoMime, base64 } e devolve o anexo normalizado
// { nome, tipoMime, tipo: 'imagem'|'pdf', tamanho, base64 }.
// Erro nomeia o campo "anexo" e o motivo (tipo, tamanho, conteúdo).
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
