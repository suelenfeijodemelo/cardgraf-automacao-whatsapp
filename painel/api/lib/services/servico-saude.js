// CardGraf SG — saúde/monitoramento interno do painel (fase 1).
//
// Confere banco, sessão do WAHA, n8n e sistema de gestão (Cloudflare)
// e monta alertas em linguagem simples: sessão caída, número
// divergente, encaminhamento pendente, enviada-mas-não-marcada,
// conversa travada aguardando detalhes há dias e agendamento ligado
// sem execução recente. Sem canal externo: o alerta aparece no painel
// e fica registrado na auditoria (sem repetir o mesmo alerta a cada
// abertura de tela — no máximo um registro por hora por alerta).
'use strict';

const fs = require('node:fs');
const { agoraISO, janelaEfetiva, proximaExecucao, ultimoHorarioAgendado,
  MARGEM_ALERTA_AGENDAMENTO_MS } = require('../domain/datas');

// Status do backup: vps/backup.sh grava status.json
// (sucesso/sucesso_com_aviso/falha). sucesso_com_aviso = pacote
// criado, mas a sessão demorou/pediu QR ao religar (21/12/2026:
// voltou a WORKING minutos depois e o FALHOU ficou) — não é falha
// de backup e a leitura se atualiza com a sessão atual.
// numa pasta montada somente-leitura no painel-api e também chama
// POST /api/interno/backup-status. Arquivo é a fonte que sobrevive
// ao painel fora do ar; sem arquivo, "desconhecido" (não inventa).
function lerStatusBackup(config) {
  const caminho = config?.backupStatusArquivo;
  if (!caminho) return { resultado: 'desconhecido', em: null, detalhe: null };
  try {
    const dados = JSON.parse(fs.readFileSync(caminho, 'utf8'));
    if (!['sucesso', 'sucesso_com_aviso', 'falha'].includes(dados.resultado)) {
      return { resultado: 'desconhecido', em: null, detalhe: null };
    }
    return { resultado: dados.resultado, em: dados.em || null,
      detalhe: dados.detalhe ? String(dados.detalhe).slice(0, 300) : null };
  } catch {
    return { resultado: 'desconhecido', em: null, detalhe: null };
  }
}

function criarServicoSaude({ config, repositorio, waha, n8n, gestao, resposta, alertas: servicoAlertas }) {
  const estado = () => repositorio.estado;
  const cfg = () => estado().config;
  const agora = () => config?.relogioTeste
    ? new Date(config.relogioTeste) : new Date();
  // Último registro de cada alerta nesta subida (anti-spam da auditoria).
  const ultimoRegistro = new Map();

  async function verificar({ registrarAlertas = true } = {}) {
    const [banco, statusWaha, statusN8n, statusGestao] = await Promise.all([
      repositorio.saudeBanco
        ? repositorio.saudeBanco()
        : Promise.resolve({ alcancavel: true, detalhe: 'banco em memória (testes)' }),
      waha.status(),
      n8n.saude ? n8n.saude()
        : Promise.resolve({ alcancavel: false, detalhe: 'sem conferência do n8n' }),
      gestao.saude ? gestao.saude()
        : Promise.resolve({ alcancavel: false, detalhe: 'sem conferência da gestão' }),
    ]);

    const alertas = [];
    if (!banco.alcancavel) {
      alertas.push({ nivel: 'critico', codigo: 'BANCO_FORA',
        mensagem: 'Banco de dados não respondeu. Confira o serviço banco na VPS.' });
    }
    if (!statusWaha.alcancavel) {
      alertas.push({ nivel: 'critico', codigo: 'WAHA_FORA',
        mensagem: 'Sem contato com o WAHA. Confira se ele está rodando na VPS.' });
    } else if (statusWaha.status !== 'WORKING') {
      alertas.push({ nivel: 'critico', codigo: 'SESSAO_CAIDA',
        mensagem: `Sessão do WhatsApp caída (status: ${statusWaha.status || '?'}). ` +
          'Nada será enviado até reconectar pelo QR Code.' });
    } else if (!statusWaha.numeroEsperadoConfigurado) {
      alertas.push({ nivel: 'aviso', codigo: 'NUMERO_NAO_CONFIGURADO',
        mensagem: 'NUMERO_ESPERADO não configurado: por segurança, nada é enviado.' });
    } else if (!statusWaha.numeroConfere) {
      alertas.push({ nivel: 'critico', codigo: 'NUMERO_DIVERGENTE',
        mensagem: 'O WhatsApp conectado é diferente do número esperado. Nada será enviado.' });
    }
    if (!statusN8n.alcancavel) {
      alertas.push({ nivel: 'aviso', codigo: 'N8N_FORA',
        mensagem: 'Sem contato com o n8n: o agendamento e o “Executar agora” não rodam.' });
    }
    if (!statusGestao.alcancavel && !statusGestao.naoConfigurado) {
      alertas.push({ nivel: 'aviso', codigo: 'GESTAO_FORA',
        mensagem: 'Sem contato com o sistema de gestão: fila e marcações ficam indisponíveis.' });
    }

    const pendentes = resposta ? resposta.encaminhamentosPendentes() : [];
    if (pendentes.length) {
      alertas.push({ nivel: 'aviso', codigo: 'ENCAMINHAMENTO_PENDENTE',
        mensagem: `${pendentes.length} encaminhamento(s) com protocolo aguardando reenvio (aba Histórico).` });
    }
    if (estado().execucoes.some(e =>
      e.resultados.some(r => r.resultado === 'ENVIADO_MAS_NAO_MARCADO'))) {
      alertas.push({ nivel: 'critico', codigo: 'ENVIADO_NAO_MARCADO',
        mensagem: 'Há loja com mensagem enviada mas não marcada no sistema. ' +
          'Marque manualmente para não duplicar.' });
    }
    // Tarefa/conversa travada: aguardando detalhes há mais de 7 dias.
    const limiteTravada = Date.now() - 7 * 86400000;
    const travadas = Object.values(estado().contatos).filter(c =>
      c.estado === 'aguardando_detalhes' && c.atualizadoEm &&
      new Date(c.atualizadoEm).getTime() < limiteTravada).length;
    if (travadas) {
      alertas.push({ nivel: 'aviso', codigo: 'CONVERSA_TRAVADA',
        mensagem: `${travadas} conversa(s) aguardando detalhes há mais de 7 dias.` });
    }
    // Agendamento ligado mas o disparo esperado não virou execução:
    // pode ser workflow desligado no n8n ou n8n parado. A cobrança é
    // pelo disparo devido na janela configurada (9h nos dias da
    // janela), nunca pela idade da última execução — na estreia
    // (21/12/2026 04:40) o alerta disparou ao ligar, horas antes do
    // primeiro horário agendado, porque não havia execução nas
    // últimas 26h. Período de graça: só cobra depois do primeiro
    // disparo após ligar + margem para executar e registrar.
    if (cfg().agendamentoAtivo) {
      const agoraMs = agora().getTime();
      const janela = janelaEfetiva(cfg().janelaEnvio);
      let ativadoEm = cfg().agendamentoAtivadoEm
        ? new Date(cfg().agendamentoAtivadoEm).getTime() : NaN;
      if (!Number.isFinite(ativadoEm)) {
        // Ligado antes deste campo existir (ou valor torto): a graça
        // conta desta primeira conferência, gravada para não
        // reiniciar a cada leitura nem alertar na estreia da
        // atualização.
        ativadoEm = agoraMs;
        cfg().agendamentoAtivadoEm = agoraISO(agora());
        if (repositorio.salvar) repositorio.salvar();
      }
      const primeiroDisparo = proximaExecucao(new Date(ativadoEm), janela);
      const emGraca = !primeiroDisparo ||
        agoraMs <= new Date(primeiroDisparo).getTime() +
          MARGEM_ALERTA_AGENDAMENTO_MS;
      if (!emGraca) {
        const esperado = ultimoHorarioAgendado(
          new Date(agoraMs - MARGEM_ALERTA_AGENDAMENTO_MS), janela);
        // Execução registrada a partir do disparo esperado (a margem
        // acima já cobre o tempo de rodar e registrar).
        const rodou = esperado && estado().execucoes.some(e =>
          new Date(e.registradaEm).getTime() >=
            new Date(esperado).getTime());
        if (esperado && !rodou) {
          const quando = new Intl.DateTimeFormat('pt-BR', {
            timeZone: 'America/Recife', day: '2-digit', month: '2-digit',
            hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
          }).format(new Date(esperado));
          alertas.push({ nivel: 'aviso', codigo: 'AGENDAMENTO_SEM_EXECUCAO',
            mensagem: 'Agendamento ligado, mas nenhuma execução ' +
              `registrada após o horário agendado de ${quando} ` +
              '(America/Recife). Confira se o workflow está Active no n8n.' });
        }
      }
    }

    const backup = lerStatusBackup(config);
    // Backup criado com sessão demorada: se a sessão já voltou a
    // WORKING, o aviso se resolve sozinho nesta leitura.
    const backupSessaoRecuperada = backup.resultado === 'sucesso_com_aviso' &&
      statusWaha.alcancavel && statusWaha.status === 'WORKING';
    if (backup.resultado === 'sucesso_com_aviso' && !backupSessaoRecuperada) {
      alertas.push({ nivel: 'aviso', codigo: 'BACKUP_SESSAO_DEMOROU',
        mensagem: 'O último backup foi criado, mas a sessão do WhatsApp ' +
          'demorou para voltar' +
          (backup.detalhe ? `: ${backup.detalhe}` : '') +
          '. Confira a sessão no painel/WAHA.' });
    }
    if (backup.resultado === 'falha') {
      alertas.push({ nivel: 'critico', codigo: 'BACKUP_FALHOU',
        mensagem: 'O último backup falhou' +
          (backup.em ? ` (${backup.em})` : '') +
          (backup.detalhe ? `: ${backup.detalhe}` : '') +
          '. Rode ./backup.sh na VPS e confira a chave/destino.' });
    }

    // Alertas por e-mail (Brevo): sessão caída, agendamento que não
    // rodou, backup que falhou, encaminhamento pendente. Anti-spam
    // de 1/hora/tipo e auditoria moram no serviço de alertas; sem
    // Brevo configurado, fica no painel/auditoria.
    if (servicoAlertas) {
      const mapa = {
        SESSAO_CAIDA: 'sessao_caida', WAHA_FORA: 'sessao_caida',
        NUMERO_DIVERGENTE: 'sessao_caida',
        AGENDAMENTO_SEM_EXECUCAO: 'agendamento_nao_rodou',
        BACKUP_FALHOU: 'backup_falhou',
        ENCAMINHAMENTO_PENDENTE: 'encaminhamento_pendente',
      };
      const vistos = new Set();
      for (const alerta of alertas) {
        const tipo = mapa[alerta.codigo];
        if (!tipo || vistos.has(tipo)) continue;
        vistos.add(tipo);
        await servicoAlertas.notificar(tipo, alerta.mensagem).catch(() => {});
      }
    }

    if (registrarAlertas && repositorio.registrarAuditoria) {
      for (const alerta of alertas) {
        const ultimo = ultimoRegistro.get(alerta.codigo) || 0;
        if (Date.now() - ultimo < 3600000) continue;
        ultimoRegistro.set(alerta.codigo, Date.now());
        await repositorio.registrarAuditoria({
          ator: 'sistema', acao: 'saude_alerta', resultado: alerta.nivel,
          detalhe: `${alerta.codigo}: ${alerta.mensagem}`,
        }).catch(() => {});
      }
    }

    return {
      verificadoEm: agoraISO(),
      ok: !alertas.some(a => a.nivel === 'critico'),
      servicos: {
        banco: { alcancavel: !!banco.alcancavel, detalhe: banco.detalhe },
        waha: { alcancavel: !!statusWaha.alcancavel,
          status: statusWaha.status || null,
          numeroConfere: !!statusWaha.numeroConfere,
          detalhe: statusWaha.alcancavel
            ? `sessão ${statusWaha.status || '?'}`
            : 'sem contato com o WAHA' },
        n8n: { alcancavel: !!statusN8n.alcancavel, detalhe: statusN8n.detalhe },
        gestao: { alcancavel: !!statusGestao.alcancavel,
          detalhe: statusGestao.detalhe },
        backup: { resultado: backupSessaoRecuperada
            ? 'sucesso' : backup.resultado, em: backup.em,
          detalhe: backup.resultado === 'sucesso' || backupSessaoRecuperada
            ? `último backup ok${backup.em ? ` em ${backup.em}` : ''}` +
              (backupSessaoRecuperada
                ? ' (a sessão demorou, mas já voltou)' : '')
            : backup.resultado === 'sucesso_com_aviso'
              ? 'backup criado; sessão demorou para voltar'
              : backup.resultado === 'falha'
                ? 'último backup FALHOU'
                : 'sem registro de backup ainda (rode ./backup.sh)' },
        alertasEmail: servicoAlertas ? servicoAlertas.estado() : null,
      },
      alertas,
    };
  }

  return { verificar };
}

module.exports = { criarServicoSaude, lerStatusBackup };
