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
// --- Guia de estudo (Lote 3, clientes) ---
// Para que serve: é a única peça do painel que fala com a Brevo (o
// serviço de e-mail): manda o e-mail de alerta operacional
// (sessão caída, backup falhou etc.) quando o serviço de alertas
// decide que pode sair. Não decide anti-spam nem o que é problema.
// Quem chama: server.js monta (criarClienteBrevo(config)) e
// entrega pronto a servico-alertas.js, o único chamador. A tela
// nunca fala com a Brevo e a chave nunca desce para o navegador.
// O que ele chama: a API pública da Brevo por fetch direto e
// http/erros.js (erro nomeado com código estável).
// Porquê fetch direto, sem buscarJSON: aqui a chamada sai para a
// internet (não é container vizinho) e o formato de erro da Brevo
// é tratado na mão, sem repassar o corpo do provedor.
'use strict';

const { ErroAplicacao } = require('../http/erros');

// Endereço oficial de envio transacional da Brevo. config.brevoUrl
// pode trocar nos testes (servidor de mentira); em produção fica
// este. Exportado para o teste conferir sem repetir a URL na mão.
const URL_BREVO = 'https://api.brevo.com/v3/smtp/email';

// criarClienteBrevo(config, { buscar })
// Recebe: config (chave, remetente e destinatário do .env) e,
// opcional, a função de busca — o padrão é o fetch do Node; o
// teste injeta uma de mentira e nenhum e-mail real sai. Isso se
// chama injeção de dependência, igual aos serviços receberem os
// clientes prontos do server.js.
// Devolve: { configurado, enviarEmail }. Exemplo:
// const brevo = criarClienteBrevo(config); brevo.configurado().
function criarClienteBrevo(config, { buscar = fetch } = {}) {
  // configurado()
  // Recebe: nada. Devolve: true só se chave, remetente E
  // destinatário existirem; faltando qualquer um, false. Exemplo:
  // o cartão de Saúde mostra se o alerta por e-mail está ligado.
  // Porquê conferir os três juntos: chave sem remetente verificado
  // ou sem destinatário também não envia — 'quase configurado' é
  // tratado como não configurado (falha fechada e nomeada).
  const configurado = () => !!(
    config.brevoApiKey && config.alertaEmailRemetente &&
    config.alertaEmailDestinatario);

  // enviarEmail({ assunto, texto })
  // Recebe: assunto e texto puro do alerta, já montados pelo
  // serviço de alertas (sem telefone de cliente, conversa nem
  // segredo). Devolve: { ok: true } quando a Brevo aceita.
  // Exemplo: enviarEmail({ assunto: 'Sessão caída', texto: '...' }).
  // Sem configuração lança 409 ALERTA_EMAIL_NAO_CONFIGURADO antes
  // de qualquer rede: o alerta não some, fica no painel/auditoria
  // com o motivo — nunca finge que enviou. Assunto e texto são
  // cortados (200/4.000 caracteres) para um texto gigante não
  // virar recusa do provedor nem e-mail ilegível. Timeout de 15s
  // via AbortSignal.timeout: alerta preso não pode travar quem
  // chamou (ex.: o webhook do WAHA esperando resposta). Falha de
  // rede e recusa da Brevo viram 502 SERVICO_EXTERNO_INDISPONIVEL,
  // código estável para teste/tela; a chave só vai no cabeçalho
  // api-key para a Brevo, nunca em log nem na mensagem de erro.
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

// Exporta a fábrica e a URL oficial (para o teste). A chave fica
// dentro do fechamento do cliente criado, fora de quem importa.
module.exports = { criarClienteBrevo, URL_BREVO };
