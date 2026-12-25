// CardGraf SG — cliente de e-mail transacional (Brevo) para os
// alertas operacionais do painel (fase 1, 21/12/2026). É o mesmo
// provedor já usado pelo Sistema de Pedidos; aqui é uma integração
// NOVA e separada, com chave própria só em variável de ambiente na
// VPS (BREVO_API_KEY) — nunca no repositório, nunca no chat, nunca
// reaproveitar a chave do outro sistema sem decisão da dona.
//
// Falha fechada e documentada: sem chave/remetente/destinatário, o
// alerta NÃO some — fica no painel e na auditoria, e este cliente
// devolve o erro nomeado ALERTA_EMAIL_NAO_CONFIGURADO.
'use strict';

const { ErroAplicacao } = require('../http/erros');

const URL_BREVO = 'https://api.brevo.com/v3/smtp/email';

function criarClienteBrevo(config, { buscar = fetch } = {}) {
  const configurado = () => !!(
    config.brevoApiKey && config.alertaEmailRemetente &&
    config.alertaEmailDestinatario);

  async function enviarEmail({ assunto, texto }) {
    if (!configurado()) {
      throw new ErroAplicacao(
        'Alertas por e-mail não configurados (faltam BREVO_API_KEY, ' +
        'ALERTA_EMAIL_REMETENTE no .env ' +
        'da VPS). O alerta ficou registrado no painel e na auditoria.',
        409, 'ALERTA_EMAIL_NAO_CONFIGURADO');
    }
    let resposta;
    try {
      resposta = await buscar(config.brevoUrl || URL_BREVO, {
        method: 'POST',
        headers: {
          'api-key': config.brevoApiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: {
            email: config.alertaEmailRemetente,
            name: config.alertaEmailRemetenteNome || 'CardGraf SG — automação',
          },
          to: [{ email: config.alertaEmailDestinatario }],
          subject: String(assunto).slice(0, 200),
          textContent: String(texto).slice(0, 4000),
        }),
        signal: AbortSignal.timeout(15000),
      });
    } catch (e) {
      throw new ErroAplicacao(
        `Não consegui falar com o Brevo para enviar o alerta (${e.message}).`,
        502, 'SERVICO_EXTERNO_INDISPONIVEL');
    }
    if (!resposta.ok) {
      // Corpo do erro do provedor não é repassado (pode trazer detalhe
      // da conta); só o status, que já nomeia a causa provável.
      throw new ErroAplicacao(
        `Brevo recusou o e-mail de alerta (HTTP ${resposta.status}). ` +
        'Confira a chave e o remetente verificados na conta Brevo.',
        502, 'SERVICO_EXTERNO_INDISPONIVEL');
    }
    return { ok: true };
  }

  return { configurado, enviarEmail };
}

module.exports = { criarClienteBrevo, URL_BREVO };
