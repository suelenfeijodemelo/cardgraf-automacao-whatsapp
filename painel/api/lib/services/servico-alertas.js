// CardGraf SG — alertas operacionais por e-mail (Brevo), fase 1.
// Tipos: sessao_caida, agendamento_nao_rodou, backup_falhou,
// encaminhamento_pendente e teste (botão logado no painel).
//
// Regras: no máximo 1 e-mail por hora por tipo (anti-spam persistido
// no PostgreSQL); sem Brevo configurado, o alerta fica no painel e na
// auditoria com o motivo nomeado (falha fechada, nunca some); toda
// tentativa é auditada sem conteúdo sensível. O e-mail NÃO leva
// telefone de cliente, conversa nem segredo — só o fato operacional.
'use strict';

const { logInfo, logErro } = require('../http/log');

const TITULOS = {
  sessao_caida: 'Sessão do WhatsApp caída',
  agendamento_nao_rodou: 'Execução agendada não rodou',
  backup_falhou: 'Backup falhou',
  encaminhamento_pendente: 'Encaminhamento com protocolo pendente',
  teste: 'Teste de alerta do painel',
};

function criarServicoAlertas({ config, repositorio, brevo }) {
  async function auditar(tipo, resultado, detalhe) {
    if (!repositorio.registrarAuditoria) return;
    await repositorio.registrarAuditoria({
      ator: 'sistema', acao: 'alerta_email', resultado,
      detalhe: `${tipo}: ${detalhe}`.slice(0, 500),
    }).catch(() => {});
  }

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

  // Botão "Testar alerta" (logada): força o envio, ignorando o
  // anti-spam, para ela conferir chave/remetente/destinatário.
  async function testar() {
    return notificar('teste',
      'Este é o teste de alerta do painel da automação CardGraf SG. ' +
      'Se você recebeu, os alertas por e-mail estão funcionando.',
      { forcar: true });
  }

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

module.exports = { criarServicoAlertas, TITULOS };
