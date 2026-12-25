// CardGraf SG — erros com causa nomeada e código estável (padrão do
// Sistema de Pedidos).
//
// Erro que chega na tela ou no log precisa dizer O QUE falhou e, quando é
// campo de entrada, QUAL campo — nunca só "algo deu errado". Cada erro
// carrega o status HTTP que a rota deve devolver e um `codigo` estável em
// pt-BR maiúsculas (ex.: NAO_AUTENTICADO, VALIDACAO, SEM_PERMISSAO),
// para a tela/testes distinguirem o motivo sem depender do texto da
// mensagem, que pode mudar. A fachada (api/server.js) monta o envelope
// { erro, codigo, campo? } a partir daqui.
'use strict';

// Código padrão por status, para quem lança sem nomear um código próprio.
// Quem conhece o motivo exato passa o código explícito no construtor.
const CODIGO_POR_STATUS = {
  400: 'VALIDACAO',
  401: 'NAO_AUTENTICADO',
  403: 'SEM_PERMISSAO',
  404: 'ROTA_NAO_ENCONTRADA',
  409: 'CONFLITO',
  413: 'CORPO_MUITO_GRANDE',
  429: 'MUITAS_TENTATIVAS',
  502: 'SERVICO_EXTERNO_INDISPONIVEL',
  503: 'SERVICO_INDISPONIVEL',
};

class ErroAplicacao extends Error {
  constructor(mensagem, status = 400, codigo = null, campo = null) {
    super(mensagem);
    this.name = 'ErroAplicacao';
    this.status = status;
    this.codigo = codigo || CODIGO_POR_STATUS[status] || 'ERRO_INTERNO';
    if (campo) this.campo = campo;
  }
}

// Erro de validação de entrada (DTO): nomeia o campo que veio errado.
// Confirmação digitada errada (TROCAR) usa CONFIRMACAO_INVALIDA:
// é campo errado, mas com motivo próprio para a tela destacar.
class ErroValidacao extends ErroAplicacao {
  constructor(campo, mensagem, codigo = 'VALIDACAO') {
    super(mensagem, 400, codigo, campo);
    this.name = 'ErroValidacao';
  }
}

// Resume o corpo de erro de uma API externa (WAHA/gestão/n8n) para log e
// diagnóstico, sem vazar segredo: remove valores de chave/token/senha,
// mascara sequências longas de dígitos (telefones/@lid) e corta o tamanho.
// Nasceu do erro real de 20/12/2026 23:59, quando o log só dizia
// "HTTP 500" e o motivo devolvido pelo WAHA era descartado.
function resumirErroExterno(corpo, segredos = []) {
  let texto = '';
  if (corpo && typeof corpo === 'object') {
    texto = String(corpo.message || corpo.error || corpo.exception ||
      corpo.bruto || JSON.stringify(corpo));
  } else texto = String(corpo || '');
  for (const segredo of segredos) {
    if (segredo) texto = texto.split(segredo).join('[segredo removido]');
  }
  return texto
    .replace(/((?:x-)?api[-_ ]?key|token|password|senha|authorization)\s*[:=]\s*["']?[^\s"',}]+/gi,
      '$1=[segredo removido]')
    .replace(/\d{8,}/g, d => `***${d.slice(-4)}`)
    .replace(/\s+/g, ' ').trim().slice(0, 300);
}

module.exports = { ErroAplicacao, ErroValidacao, resumirErroExterno };
