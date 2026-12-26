// CardGraf SG — alertas operacionais por e-mail (Brevo), fase 1.
// Tipos: sessao_caida, agendamento_nao_rodou, backup_falhou,
// encaminhamento_pendente e teste (botão logado no painel).
//
// Regras: no máximo 1 e-mail por hora por tipo (anti-spam persistido
// no PostgreSQL); sem Brevo configurado, o alerta fica no painel e na
// auditoria com o motivo nomeado (falha fechada, nunca some); toda
// tentativa é auditada sem conteúdo sensível. O e-mail NÃO leva
// telefone de cliente, conversa nem segredo — só o fato operacional.
// --- Guia de estudo (Lote 2, services) ---
// Para que serve: avisar por e-mail quando algo operacional quebra
// (sessão caída, backup falhou etc.), sem virar spam e sem vazar dado.
// Quem chama: server.js monta; servico-saude.js avisa os problemas que
// encontra, servico-resposta-automatica.js avisa encaminhamento pendente,
// rotas/interno.js avisa backup falhou e rotas/painel.js expõe o botão
// de teste e o estado para a tela.
// O que ele chama: cliente-brevo.js (quem fala com a Brevo) e o
// repositório (anti-spam, resultado do alerta e auditoria no banco).
// Ele NÃO decide se há problema: quem detecta é quem chama; aqui só
// decide se o e-mail pode sair agora e registra o que aconteceu.
'use strict';

const { logInfo, logErro } = require('../http/log');

// TITULOS: nome legível de cada tipo de alerta, para o assunto do
// e-mail. Tipo fora da lista usa o próprio código como título (ver
// notificar), então um tipo novo nunca quebra o envio.
const TITULOS = {
  sessao_caida: 'Sessão do WhatsApp caída',
  agendamento_nao_rodou: 'Execução agendada não rodou',
  backup_falhou: 'Backup falhou',
  encaminhamento_pendente: 'Encaminhamento com protocolo pendente',
  teste: 'Teste de alerta do painel',
};

// criarServicoAlertas({ config, repositorio, brevo })
// Recebe: as peças já montadas pelo server.js (injeção de dependência:
// o serviço não cria cliente nem banco, recebe pronto — é isso que
// permite ao teste trocar a Brevo por uma de mentira).
// Devolve: { notificar, testar, estado, TITULOS }. Exemplo: o
// server.js chama uma vez na subida e entrega o resultado às rotas.
function criarServicoAlertas({ config, repositorio, brevo }) {
  // auditar(tipo, resultado, detalhe) — uso interno.
  // Recebe o tipo do alerta, como terminou e um detalhe curto;
  // devolve nada (só grava na auditoria). Exemplo: auditar('teste',
  // 'enviado', '...') deixa o rastro que a aba Histórico mostra.
  // Cuidados: detalhe cortado em 500 letras e erro de auditoria é
  // engolido (.catch vazio) — registrar nunca pode derrubar o alerta.
  async function auditar(tipo, resultado, detalhe) {
    if (!repositorio.registrarAuditoria) return;
    await repositorio.registrarAuditoria({
      ator: 'sistema', acao: 'alerta_email', resultado,
      detalhe: `${tipo}: ${detalhe}`.slice(0, 500),
    }).catch(() => {});
  }

  // notificar(tipo, mensagem, { forcar })
  // Recebe: o tipo (ex.: 'sessao_caida'), a mensagem em linguagem
  // simples e, opcional, forcar=true para ignorar o anti-spam.
  // Devolve: { enviado, motivo, aviso } — nunca lança erro, porque
  // quem chamou já está tratando um problema; o alerta falhar não
  // pode virar um segundo problema. Exemplo: sessão caída chama
  // notificar('sessao_caida', '...') e segue a vida com a resposta.
  // Ordem das conferências (porquê): 1) sem Brevo, registra e avisa
  // que ficou só no painel (falha fechada, nunca some em silêncio);
  // 2) anti-spam reivindicado no banco ANTES de enviar, para duas
  // conferências ao mesmo tempo não mandarem dois e-mails; 3) só
  // então envia. O texto fixo lembra que o e-mail não leva dado de
  // cliente e que nada foi ligado/desligado por causa do alerta.
  // Notifica (se devido). Nunca lança: alerta não pode derrubar a
  // operação que o gerou. Devolve { enviado, motivo }.
  async function notificar(tipo, mensagem, { forcar = false } = {}) {
    const titulo = TITULOS[tipo] || tipo;
    if (!brevo.configurado()) {
      await repositorio.registrarResultadoAlerta?.(
        tipo, 'nao_configurado',
        'Brevo não configurado no .env da VPS; alerta só no painel/auditoria.')
        .catch(() => {});
      await auditar(tipo, 'nao_configurado', mensagem);
      return { enviado: false, motivo: 'nao_configurado',
        aviso: 'Alertas por e-mail não configurados (Brevo). ' +
          'O alerta ficou no painel e na auditoria.' };
    }
    if (!forcar) {
      const devido = await repositorio.reivindicarAlerta(tipo, 3600000)
        .catch(() => false);
      if (!devido) {
        return { enviado: false, motivo: 'anti_spam',
          aviso: 'Já houve alerta deste tipo na última hora (anti-spam).' };
      }
    }
    try {
      await brevo.enviarEmail({
        assunto: `[CardGraf SG] ${titulo}`,
        texto: `${mensagem}\n\n` +
          'Abra o painel da automação para conferir (aba Início, ' +
          'cartão Saúde dos serviços). Este e-mail não leva dados de ' +
          'clientes. Envios reais e agendamento continuam como você ' +
          'deixou no painel.',
      });
      await repositorio.registrarResultadoAlerta?.(tipo, 'enviado', mensagem)
        .catch(() => {});
      await auditar(tipo, 'enviado', mensagem);
      logInfo('alertas', `alerta ${tipo} enviado por e-mail.`);
      return { enviado: true, motivo: 'enviado',
        aviso: 'E-mail de alerta enviado para o destinatário configurado.' };
    } catch (e) {
      await repositorio.registrarResultadoAlerta?.(tipo, 'falha', e.message)
        .catch(() => {});
      await auditar(tipo, 'falha', e.message);
      logErro('alertas', `alerta ${tipo} não saiu por e-mail: ${e.message}`);
      return { enviado: false, motivo: 'falha', erro: e.message,
        aviso: `Não consegui enviar o e-mail de alerta: ${e.message}` };
    }
  }

  // testar() — Recebe: nada. Devolve o mesmo formato de notificar.
  // Exemplo: botão 'Testar alerta' na tela; se o e-mail chegar,
  // chave, remetente e destinatário estão certos. Força o envio
  // porque teste que o anti-spam barra não prova nada.
  // Botão "Testar alerta" (logada): força o envio, ignorando o
  // anti-spam, para ela conferir chave/remetente/destinatário.
  async function testar() {
    return notificar('teste',
      'Este é o teste de alerta do painel da automação CardGraf SG. ' +
      'Se você recebeu, os alertas por e-mail estão funcionando.',
      { forcar: true });
  }

  // estado() — Recebe: nada. Devolve { configurado, detalhe } para
  // a tela mostrar se o e-mail está ligado e como ligar se não
  // estiver. Exemplo: resumo do painel e cartão de saúde usam isto.
  // Cuidado: só diz SIM/NÃO configurado; chave e endereços nunca
  // vão para a tela (segredo não sai do servidor).
  function estado() {
    return {
      configurado: brevo.configurado(),
      // Só diz se está configurado; endereço/chave nunca vão à tela.
      detalhe: brevo.configurado()
        ? 'Brevo configurado: alertas de sessão caída, agendamento ' +
          'que não rodou, backup que falhou e encaminhamento pendente ' +
          'vão por e-mail (no máx. 1/hora por tipo).'
        : 'Brevo não configurado: alertas ficam só no painel e na ' +
          'auditoria. Para ligar, defina BREVO_API_KEY e ' +
          'ALERTA_EMAIL_REMETENTE no .env da VPS (destinatário padrão ' +
          'já definido; trocável com ALERTA_EMAIL_DESTINO).',
    };
  }

  return { notificar, testar, estado, TITULOS };
}

// Exporta a fábrica do serviço e os títulos (outros módulos e os
// testes usam TITULOS para saber os tipos válidos sem copiar a lista).
module.exports = { criarServicoAlertas, TITULOS };
