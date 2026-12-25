// CardGraf SG — DTOs: validação e conversão nas fronteiras do painel.
//
// Mesmo padrão do Sistema de Pedidos: tudo que entra (tela, webhook do
// WAHA, workflow do n8n) e tudo que vem de API externa (WAHA, sistema de
// gestão) é validado e convertido NUM LUGAR SÓ, aqui. Dentro do painel
// só circulam objetos já conferidos, com tipos certos e tamanhos
// limitados. Campo errado gera ErroValidacao nomeando o campo — nunca
// erro genérico, nunca valor torto seguindo para a regra de negócio.
//
// DTO não decide regra de negócio (quem decide é lib/domain/conversa.js e os
// serviços); DTO só garante formato. Na saída para a tela, os DTOs de
// saída são lista branca: campo interno (hash, chatId/@lid) não vaza.
'use strict';

const { ErroValidacao } = require('../http/erros');
const { telefoneValido, formatarTelefone } = require('../domain/telefones');
const { validarAnexo, anexoSaidaDTO } = require('../domain/anexos');
const { interpretarNumeros } = require('../domain/promocoes');
const { normalizarJanela, janelaEfetiva, descreverJanela } = require('../domain/datas');

// ------------------------------------------------------------------ base
function objeto(valor, campo) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) {
    throw new ErroValidacao(campo, `Campo "${campo}" deve ser um objeto.`);
  }
  return valor;
}
function texto(valor, campo, { obrigatorio = false, maximo = 1000 } = {}) {
  if (valor === undefined || valor === null) {
    if (obrigatorio) throw new ErroValidacao(campo, `Campo "${campo}" é obrigatório.`);
    return '';
  }
  if (typeof valor !== 'string') {
    throw new ErroValidacao(campo, `Campo "${campo}" deve ser texto.`);
  }
  return valor.slice(0, maximo);
}
function booleano(valor, campo, padrao = false) {
  if (valor === undefined || valor === null) return padrao;
  if (typeof valor !== 'boolean') {
    throw new ErroValidacao(campo, `Campo "${campo}" deve ser verdadeiro ou falso.`);
  }
  return valor;
}
function numero(valor, campo, { padrao = null, minimo = null, maximo = null } = {}) {
  if (valor === undefined || valor === null) return padrao;
  const n = Number(valor);
  if (!Number.isFinite(n) || (minimo !== null && n < minimo) ||
      (maximo !== null && n > maximo)) {
    throw new ErroValidacao(campo, `Campo "${campo}" deve ser um número válido.`);
  }
  return n;
}
function lista(valor, campo, maximo = 100) {
  if (valor === undefined || valor === null) return [];
  if (!Array.isArray(valor)) {
    throw new ErroValidacao(campo, `Campo "${campo}" deve ser uma lista.`);
  }
  return valor.slice(0, maximo);
}

// ------------------------------------------------------- entradas da tela
function loginDTO(corpo) {
  objeto(corpo, 'login');
  return {
    usuario: texto(corpo.usuario, 'usuario', { obrigatorio: true, maximo: 120 }),
    senha: texto(corpo.senha, 'senha', { obrigatorio: true, maximo: 500 }),
    // Código 2FA (aplicativo ou recuperação): opcional no DTO; quem
    // exige é o serviço de segurança, só se o 2FA estiver ativado.
    codigo: texto(corpo.codigo, 'codigo', { maximo: 40 }).trim(),
  };
}

// Ativar/desativar 2FA logada: senha atual + código (na confirmação e
// na desativação). O segredo TOTP nunca entra por DTO.
function doisFatoresDTO(corpo) {
  objeto(corpo, 'doisFatores');
  return {
    senha: texto(corpo.senha, 'senha', { obrigatorio: true, maximo: 500 }),
    codigo: texto(corpo.codigo, 'codigo', { maximo: 40 }).trim(),
  };
}

const ACOES_CONHECIDAS = ['pausar', 'retomar', 'envios-reais', 'agendamento',
  'resposta-automatica', 'modo', 'testar-fluxo', 'reenviar-encaminhamento',
  'executar'];
const MODOS = ['simulacao', 'teste1', 'quinze'];

// Comando da tela inicial: ação conhecida + campos dela já convertidos.
function comandoDTO(acao, corpo) {
  if (!ACOES_CONHECIDAS.includes(acao)) return null; // rota devolve 404
  objeto(corpo ?? {}, 'comando');
  const dto = { acao };
  if (['envios-reais', 'agendamento', 'resposta-automatica'].includes(acao)) {
    dto.ativo = booleano(corpo.ativo, 'ativo', false);
  }
  if (acao === 'modo') {
    dto.modo = texto(corpo.modo, 'modo', { obrigatorio: true, maximo: 20 });
    if (!MODOS.includes(dto.modo)) {
      throw new ErroValidacao('modo',
        'Modo inválido. Use "simulacao", "teste1" ou "quinze".');
    }
  }
  if (acao === 'testar-fluxo') {
    dto.telefone = telefoneValido(texto(corpo.telefone, 'telefone',
      { obrigatorio: true, maximo: 30 }));
    if (!dto.telefone) {
      throw new ErroValidacao('telefone',
        'Número inválido. Informe DDD + número, só dígitos.');
    }
  }
  if (acao === 'reenviar-encaminhamento') {
    dto.protocolo = texto(corpo.protocolo, 'protocolo',
      { obrigatorio: true, maximo: 30 }).trim();
    if (!dto.protocolo) {
      throw new ErroValidacao('protocolo', 'Campo "protocolo" é obrigatório.');
    }
  }
  return dto;
}

// Mensagem padrão da prospecção (aba Mensagem). Vazia = voltar às
// mensagens cadastradas por loja.
function mensagemDTO(corpo) {
  objeto(corpo, 'mensagem');
  const textoMensagem = texto(corpo.texto, 'texto', { maximo: 4000 }).trim();
  if (textoMensagem && textoMensagem.length < 20) {
    throw new ErroValidacao('texto', 'Mensagem curta demais.');
  }
  return { texto: textoMensagem };
}

// Texto da resposta automática + número de encaminhamento (aba Mensagem).
function respostaAutomaticaDTO(corpo) {
  objeto(corpo, 'respostaAutomatica');
  const textoMensagem = texto(corpo.texto, 'texto', { maximo: 4000 }).trim();
  if (textoMensagem && textoMensagem.length < 20) {
    throw new ErroValidacao('texto', 'Mensagem curta demais.');
  }
  const numeroBruto = texto(corpo.numeroEncaminhamento,
    'numeroEncaminhamento', { maximo: 30 }).trim();
  const numeroEncaminhamento = numeroBruto ? telefoneValido(numeroBruto) : '';
  if (numeroBruto && !numeroEncaminhamento) {
    throw new ErroValidacao('numeroEncaminhamento',
      'Número de encaminhamento inválido. Use DDD + número.');
  }
  return { texto: textoMensagem, numeroEncaminhamento };
}

// Anexo da mensagem de prospecção (aba Mensagem): imagem JPG/PNG/WebP
// ou PDF até 5 MB, validado por conteúdo em lib/domain/anexos.js.
function anexoMensagemDTO(corpo) {
  objeto(corpo, 'anexoMensagem');
  return { anexo: validarAnexo(corpo.anexo, 'anexo') };
}

// Lista de promoção: nome, mensagem própria, números colados ou CSV
// simples (interpretados/deduplicados em lib/domain/promocoes.js) e anexo
// opcional da campanha. `removerAnexo` limpa o anexo ao editar.
function listaPromocaoDTO(corpo) {
  objeto(corpo, 'listaPromocao');
  const nome = texto(corpo.nome, 'nome', { obrigatorio: true, maximo: 80 }).trim();
  if (!nome) throw new ErroValidacao('nome', 'Dê um nome para a lista (ex.: Clientes de dezembro).');
  const mensagem = texto(corpo.mensagem, 'mensagem',
    { obrigatorio: true, maximo: 4000 }).trim();
  if (mensagem.length < 20) {
    throw new ErroValidacao('mensagem', 'Mensagem da promoção curta demais.');
  }
  const interpretados = interpretarNumeros(
    typeof corpo.numeros === 'string' || Array.isArray(corpo.numeros)
      ? corpo.numeros : '');
  if (!interpretados.numeros.length) {
    throw new ErroValidacao('numeros',
      'Nenhum número válido na lista. Cole um número por linha (DDD + número) ou importe um CSV simples.');
  }
  if (interpretados.excedeu) {
    throw new ErroValidacao('numeros',
      'Lista grande demais: no máximo 500 números por lista.');
  }
  return {
    nome, mensagem,
    numeros: interpretados.numeros,
    invalidos: interpretados.invalidos,
    duplicados: interpretados.duplicados,
    anexo: corpo.anexo ? validarAnexo(corpo.anexo, 'anexo') : null,
    removerAnexo: corpo.removerAnexo === true,
  };
}

// Troca da mensagem em todas as lojas: confirmação digitada continua
// sendo a única exigida (decisão da Suelen em 20/12/2026).
function aplicarTodasDTO(corpo) {
  objeto(corpo ?? {}, 'aplicarTodas');
  if (corpo.confirmacao !== 'TROCAR') {
    throw new ErroValidacao('confirmacao',
      'Digite TROCAR para confirmar a troca em todas as lojas.',
      'CONFIRMACAO_INVALIDA');
  }
  return { confirmacao: 'TROCAR' };
}

// ------------------------------------------- entrada interna (workflow)
// Resultado de uma execução do workflow de prospecção, já convertido
// para o formato do histórico (telefone formatado, tamanhos limitados).
function execucaoDTO(corpo) {
  objeto(corpo, 'execucao');
  return {
    origem: texto(corpo.origem, 'origem', { maximo: 30 }) || 'desconhecida',
    ok: corpo.ok !== false,
    simulacao: booleano(corpo.simulacao, 'simulacao', false),
    limite: numero(corpo.limite, 'limite', { padrao: null, minimo: 0 }),
    enviadas: numero(corpo.enviadas, 'enviadas', { padrao: 0, minimo: 0 }),
    motivo: texto(corpo.motivo, 'motivo', { maximo: 500 }) || null,
    aviso: texto(corpo.aviso, 'aviso', { maximo: 500 }) || null,
    resultados: lista(corpo.resultados, 'resultados').map((r, i) => {
      objeto(r, `resultados[${i}]`);
      return {
        id: r.id ?? null,
        nome: texto(r.nome, 'nome', { maximo: 120 }),
        telefone: r.telefone ? formatarTelefone(r.telefone) : null,
        telefoneDigitos: r.telefone ? telefoneValido(r.telefone) : '',
        resultado: texto(r.resultado, 'resultado', { maximo: 40 }),
        motivo: texto(r.motivo || r.detalhe, 'motivo', { maximo: 300 }) || null,
      };
    }),
    selecionadas: lista(corpo.selecionadas, 'selecionadas').map((l, i) => {
      objeto(l, `selecionadas[${i}]`);
      return { id: l.id ?? null, nome: texto(l.nome, 'nome', { maximo: 120 }) };
    }),
  };
}

// ------------------------------------------------- entrada do WAHA
// Webhook de mensagem recebida. O payload bruto segue junto porque os
// campos alternativos do telefone (remoteJidAlt etc., conforme a engine
// do WAHA) são lidos por lib/domain/telefones.js — erro real do @lid em
// 20/12/2026. O restante já vem conferido.
function webhookWahaDTO(corpo) {
  objeto(corpo, 'webhook');
  const evento = texto(corpo.event, 'event', { maximo: 60 }) || 'message';
  const payload = objeto(corpo.payload || corpo, 'payload');
  return {
    evento,
    mensagem: {
      id: texto(payload.id, 'id', { maximo: 200 }),
      de: texto(payload.from, 'from', { maximo: 120 }),
      propria: payload.fromMe === true,
      texto: texto(payload.body, 'body', { maximo: 4000 }).trim(),
      bruto: payload,
    },
  };
}

// ------------------------------------------- respostas de APIs externas
// Sessão do WAHA: status + identificador do número conectado.
function sessaoWahaDTO(corpo) {
  const dados = (corpo && typeof corpo === 'object' && corpo.data) || corpo || {};
  const me = dados.me && typeof dados.me === 'object' ? dados.me.id : dados.me;
  return {
    status: typeof dados.status === 'string' ? dados.status : null,
    meId: typeof me === 'string' ? me : '',
  };
}

// check-exists do WAHA: existe ou não, e o chatId aceito pelo WhatsApp
// (nem sempre é "telefone@c.us" — erro real do encaminhamento HTTP 500).
function conferenciaWhatsAppDTO(corpo, formaTestada) {
  const existe = corpo?.numberExists ?? corpo?.exists;
  return {
    existe: existe === true,
    chatId: existe === true
      ? (typeof corpo?.chatId === 'string' && corpo.chatId
          ? corpo.chatId : `${formaTestada}@c.us`)
      : null,
  };
}

// Lids API do WAHA: @lid -> telefone.
function lidDTO(corpo) {
  return {
    pn: corpo?.pn || corpo?.phoneNumber || corpo?.number || '',
  };
}

// Loja do sistema de gestão: só os campos que a automação usa, com
// texto garantido (a gestão pode devolver null em campo vazio).
function lojaGestaoDTO(loja) {
  const l = loja && typeof loja === 'object' ? loja : {};
  return {
    id: l.id ?? null,
    nome: typeof l.nome === 'string' ? l.nome : '',
    telefone: typeof l.telefone === 'string' ? l.telefone : '',
    mensagem: typeof l.mensagem === 'string' ? l.mensagem : '',
    observacoes: typeof l.observacoes === 'string' ? l.observacoes : '',
    status: typeof l.status === 'string' ? l.status : '',
  };
}
function listaLojasGestaoDTO(corpo) {
  const dados = (corpo && typeof corpo === 'object' && corpo.data) || {};
  return {
    itens: Array.isArray(dados.itens) ? dados.itens.map(lojaGestaoDTO) : [],
    paginas: Number.isInteger(dados.paginas) && dados.paginas > 0
      ? dados.paginas : 1,
  };
}


// Janela de envio configurável (aba Início): dias da semana
// (0=domingo..6=sábado) + hora início/fim inteiras (America/Recife).
// Erro nomeia o campo: sem dia, dia fora de 0–6, hora torta ou
// início >= fim não salvam.
function janelaEnvioDTO(corpo) {
  objeto(corpo, 'janelaEnvio');
  if (!Array.isArray(corpo.diasSemana) || !corpo.diasSemana.length) {
    throw new ErroValidacao('diasSemana',
      'Escolha pelo menos um dia da semana para a janela de envio.');
  }
  if (corpo.diasSemana.some(d => !Number.isInteger(d) || d < 0 || d > 6)) {
    throw new ErroValidacao('diasSemana',
      'Dia da semana inválido. Use 0 (domingo) a 6 (sábado).');
  }
  if (!Number.isInteger(corpo.horaInicio) ||
      corpo.horaInicio < 0 || corpo.horaInicio > 23) {
    throw new ErroValidacao('horaInicio',
      'Hora de início inválida. Use uma hora inteira de 0 a 23.');
  }
  if (!Number.isInteger(corpo.horaFim) ||
      corpo.horaFim < 1 || corpo.horaFim > 24) {
    throw new ErroValidacao('horaFim',
      'Hora de fim inválida. Use uma hora inteira de 1 a 24.');
  }
  if (corpo.horaInicio >= corpo.horaFim) {
    throw new ErroValidacao('horaFim',
      'A hora de fim precisa ser maior que a hora de início.');
  }
  return normalizarJanela(corpo);
}

// Saída da janela para tela/workflow: já normalizada (configuração
// guardada inválida vira o padrão seg–sáb 8h–18h) + descrição pronta.
function janelaEnvioSaidaDTO(valor, dentro = null) {
  const janela = janelaEfetiva(valor);
  return { ...janela, descricao: descreverJanela(janela),
    ...(dentro === null ? {} : { dentroDaJanela: !!dentro }) };
}

// Comando da sessão do WhatsApp (cartão Sessão, aba Início). A tela
// confirma antes de parar; aqui só a ação conhecida passa.
const ACOES_SESSAO_WHATSAPP = ['iniciar', 'parar', 'reiniciar', 'reconectar'];
function sessaoWhatsappDTO(acao) {
  if (!ACOES_SESSAO_WHATSAPP.includes(acao)) return null; // rota devolve 404
  return { acao };
}

// Saída da sessão para a tela: lista branca, sem chave do WAHA nem
// identificador cru (@lid/chatId) — só status e número formatado.
function sessaoWhatsappSaidaDTO(status) {
  const s = status && typeof status === 'object' ? status : {};
  return {
    alcancavel: !!s.alcancavel,
    status: s.status || null,
    aguardandoQr: s.status === 'SCAN_QR_CODE',
    numeroConectado: s.numeroConectado || null,
    numeroEsperado: s.numeroEsperado || null,
    numeroEsperadoConfigurado: !!s.numeroEsperadoConfigurado,
    numeroConfere: !!s.numeroConfere,
  };
}

// Fase 3: menu numerado + pausa automática por SAIR (aba Mensagem).
function configuracaoCampanhaDTO(corpo) {
  objeto(corpo, 'configuracaoCampanha');
  const menuTexto = texto(corpo.menuTexto, 'menuTexto', { maximo: 2000 }).trim();
  if (menuTexto && menuTexto.length < 10) {
    throw new ErroValidacao('menuTexto', 'Texto do menu curto demais.');
  }
  return {
    menuAtivo: booleano(corpo.menuAtivo, 'menuAtivo', false),
    menuTexto,
    pausaPercentual: numero(corpo.pausaPercentual, 'pausaPercentual',
      { padrao: 20, minimo: 1, maximo: 100 }),
    pausaMinimoEnvios: Math.round(numero(corpo.pausaMinimoEnvios,
      'pausaMinimoEnvios', { padrao: 10, minimo: 1, maximo: 1000 })),
  };
}

// Fase 1/2 interna (workflow): reservar envio na fila/limite global.
function filaReservaDTO(corpo) {
  objeto(corpo, 'filaReserva');
  const origem = texto(corpo.origem, 'origem', { obrigatorio: true, maximo: 20 });
  if (!['prospeccao', 'promocao'].includes(origem)) {
    throw new ErroValidacao('origem', 'Origem deve ser "prospeccao" ou "promocao".');
  }
  const telefone = telefoneValido(texto(corpo.telefone, 'telefone',
    { obrigatorio: true, maximo: 30 }));
  if (!telefone) {
    throw new ErroValidacao('telefone', 'Telefone inválido na reserva da fila.');
  }
  return {
    origem,
    referenciaId: corpo.referenciaId ?? null,
    referenciaNome: texto(corpo.referenciaNome, 'referenciaNome', { maximo: 120 }) || null,
    telefone,
    simulacao: booleano(corpo.simulacao, 'simulacao', false),
  };
}

const ESTADOS_FILA_DTO = ['pendente', 'enviando', 'aceito', 'marcado',
  'falhou', 'incerto'];
function filaTransicaoDTO(corpo) {
  objeto(corpo, 'filaTransicao');
  const para = texto(corpo.para, 'para', { obrigatorio: true, maximo: 20 });
  if (!ESTADOS_FILA_DTO.includes(para)) {
    throw new ErroValidacao('para',
      `Estado inválido. Use: ${ESTADOS_FILA_DTO.join(', ')}.`);
  }
  return { para, motivo: texto(corpo.motivo, 'motivo', { maximo: 500 }) || null };
}

// Resolução manual de item incerto no painel (nunca reenvia sozinho).
function resolverIncertoDTO(corpo) {
  objeto(corpo, 'resolverIncerto');
  const resolucao = texto(corpo.resolucao, 'resolucao',
    { obrigatorio: true, maximo: 30 });
  if (!['confirmado_enviado', 'confirmado_marcado', 'nao_enviado']
      .includes(resolucao)) {
    throw new ErroValidacao('resolucao',
      'Resolução inválida. Use confirmado_enviado, confirmado_marcado ou nao_enviado.');
  }
  return { resolucao };
}

// Funil: marcar protocolo como orçamento ou pedido (registro manual).
function marcarProtocoloDTO(corpo) {
  objeto(corpo, 'marcarProtocolo');
  const campo = texto(corpo.campo, 'campo', { obrigatorio: true, maximo: 20 });
  if (!['orcamento', 'pedido'].includes(campo)) {
    throw new ErroValidacao('campo', 'Campo deve ser "orcamento" ou "pedido".');
  }
  return { campo };
}

// Status do backup sinalizado por vps/backup.sh (arquivo + chamada
// interna). Sem caminho de arquivo nem detalhe com segredo.
function backupStatusDTO(corpo) {
  objeto(corpo, 'backupStatus');
  const resultado = texto(corpo.resultado, 'resultado',
    { obrigatorio: true, maximo: 20 });
  if (!['sucesso', 'sucesso_com_aviso', 'falha'].includes(resultado)) {
    throw new ErroValidacao('resultado',
      'Resultado deve ser "sucesso", "sucesso_com_aviso" ou "falha".');
  }
  return {
    resultado,
    em: texto(corpo.em, 'em', { maximo: 40 }) || null,
    detalhe: texto(corpo.detalhe, 'detalhe', { maximo: 300 }) || null,
  };
}

function filaSaidaDTO(item) {
  const i = item && typeof item === 'object' ? item : {};
  return {
    id: i.id || null, origem: i.origem || '',
    referenciaId: i.referenciaId ?? null,
    referenciaNome: i.referenciaNome || null,
    telefone: i.telefone ? formatarTelefone(i.telefone) : null,
    dataRecife: i.dataRecife || null, estado: i.estado || '',
    motivo: i.motivo || null, tentativas: i.tentativas ?? 1,
    criadoEm: i.criadoEm || null, atualizadoEm: i.atualizadoEm || null,
    enviadoEm: i.enviadoEm || null, marcadoEm: i.marcadoEm || null,
  };
}
function optoutSaidaDTO(o) {
  const x = o && typeof o === 'object' ? o : {};
  return {
    telefone: x.telefone ? formatarTelefone(x.telefone) : null,
    origem: x.origem || null, motivo: x.motivo || null,
    registradaEm: x.registradaEm || null,
  };
}

// ------------------------------------------------- saídas para a tela
// Lista branca do que a tela pode ver. O estado interno guarda campos
// que nunca vão para o navegador (hash de sessão, chatId/@lid crus,
// telefoneDigitos, aviso de encaminhamento...): resumo/histórico passam
// por aqui para um campo interno novo não vazar por descuido.
function configSaidaDTO(config) {
  const c = config && typeof config === 'object' ? config : {};
  return {
    modo: c.modo,
    enviosReaisAtivos: !!c.enviosReaisAtivos,
    pausado: !!c.pausado,
    agendamentoAtivo: !!c.agendamentoAtivo,
    mensagemPadrao: c.mensagemPadrao || '',
    respostaAutomaticaAtiva: !!c.respostaAutomaticaAtiva,
    mensagemRespostaAutomatica: c.mensagemRespostaAutomatica || '',
    numeroEncaminhamento: c.numeroEncaminhamento || '',
    anexoMensagemId: c.anexoMensagemId || null,
    menuNumeradoAtivo: !!c.menuNumeradoAtivo,
    menuNumeradoTexto: c.menuNumeradoTexto || '',
    pausaSairPercentual: c.pausaSairPercentual ?? 20,
    pausaSairMinimoEnvios: c.pausaSairMinimoEnvios ?? 10,
    campanhaPausadaPorSair: !!c.campanhaPausadaPorSair,
    campanhaPausaMotivo: c.campanhaPausaMotivo || null,
    campanhaPausadaEm: c.campanhaPausadaEm || null,
    janelaEnvio: janelaEnvioSaidaDTO(c.janelaEnvio),
    atualizadoEm: c.atualizadoEm || null,
  };
}

function execucaoSaidaDTO(execucao) {
  const e = execucao && typeof execucao === 'object' ? execucao : {};
  return {
    id: e.id ?? null,
    registradaEm: e.registradaEm || null,
    origem: e.origem || '',
    ok: e.ok !== false,
    simulacao: !!e.simulacao,
    limite: e.limite ?? null,
    enviadas: e.enviadas ?? 0,
    motivo: e.motivo || null,
    aviso: e.aviso || null,
    resultados: (Array.isArray(e.resultados) ? e.resultados : []).map(r => ({
      id: r.id ?? null,
      nome: r.nome || '',
      telefone: r.telefone || null,
      resultado: r.resultado || '',
      motivo: r.motivo || null,
    })),
    selecionadas: (Array.isArray(e.selecionadas) ? e.selecionadas : [])
      .map(l => ({ id: l.id ?? null, nome: l.nome || '' })),
  };
}

// Lista de promoção para a tela: números formatados, anexo só com
// metadados (conteúdo em base64 nunca vai para o navegador).
function listaPromocaoSaidaDTO(lista, anexo) {
  const l = lista && typeof lista === 'object' ? lista : {};
  return {
    id: l.id || null, nome: l.nome || '', mensagem: l.mensagem || '',
    numeros: (Array.isArray(l.numeros) ? l.numeros : [])
      .map(n => formatarTelefone(n)),
    totalNumeros: Array.isArray(l.numeros) ? l.numeros.length : 0,
    anexo: anexoSaidaDTO(anexo),
    criadaEm: l.criadaEm || null, atualizadaEm: l.atualizadaEm || null,
  };
}

function promocaoHistoricoSaidaDTO(registro) {
  const h = registro && typeof registro === 'object' ? registro : {};
  return {
    registradaEm: h.registradaEm || null,
    listaId: h.listaId || null, listaNome: h.listaNome || null,
    telefone: h.telefone ? formatarTelefone(h.telefone) : null,
    resultado: h.resultado || '', motivo: h.motivo || null,
    dataRecife: h.dataRecife || null,
  };
}

function respostaSaidaDTO(resposta) {
  const r = resposta && typeof resposta === 'object' ? resposta : {};
  return {
    registradaEm: r.registradaEm || null,
    tipo: r.tipo || '',
    nome: r.nome || null,
    telefone: r.telefone || null,
    protocolo: r.protocolo || null,
    detalhe: r.detalhe || null,
  };
}

// Auditoria para a tela: lista branca, sem ip inteiro nem dado
// sensível (a tabela já nasce sem senha/código/token).
function auditoriaSaidaDTO(evento) {
  const e = evento && typeof evento === 'object' ? evento : {};
  return {
    registradaEm: e.registradaEm || null,
    ator: e.ator || null,
    acao: e.acao || '',
    resultado: e.resultado || '',
    detalhe: e.detalhe || null,
  };
}

module.exports = {
  loginDTO, doisFatoresDTO, auditoriaSaidaDTO,
  comandoDTO, mensagemDTO, respostaAutomaticaDTO,
  aplicarTodasDTO, anexoMensagemDTO, listaPromocaoDTO,
  execucaoDTO, webhookWahaDTO,
  sessaoWahaDTO, conferenciaWhatsAppDTO, lidDTO,
  lojaGestaoDTO, listaLojasGestaoDTO,
  configuracaoCampanhaDTO, filaReservaDTO, filaTransicaoDTO,
  resolverIncertoDTO, marcarProtocoloDTO, backupStatusDTO,
  filaSaidaDTO, optoutSaidaDTO,
  janelaEnvioDTO, janelaEnvioSaidaDTO,
  sessaoWhatsappDTO, sessaoWhatsappSaidaDTO, ACOES_SESSAO_WHATSAPP,
  configSaidaDTO, execucaoSaidaDTO, respostaSaidaDTO,
  listaPromocaoSaidaDTO, promocaoHistoricoSaidaDTO,
  ACOES_CONHECIDAS, MODOS,
};
