// CardGraf SG — regra única de datas e horários (America/Recife).
//
// Horário comercial, agendamento e "hoje" sempre neste fuso, calculados
// aqui e em nenhum outro lugar do painel. Funções recebem a data por
// parâmetro (padrão: agora) para serem testáveis sem depender do relógio.
//
// Janela de envio configurável no painel: dias da semana (0=domingo,
// 1=segunda, ..., 6=sábado, convenção do Date) + hora de início/fim
// inteiras em America/Recife. O padrão preserva a regra original:
// seg–sáb, 8h–18h (regra 6 de docs/REGRAS.md). Janela guardada
// inválida/corrompida cai no padrão — nunca "abre" o envio sozinha.
//
// Para que serve: ser a única fonte de "que dia/hora é em Recife" e da
// janela de envio (dias + horas em que a automação pode mandar). A VPS
// roda em outro fuso; sem esta regra única, "hoje" e o limite do dia
// virariam na hora errada e envio sairia de madrugada ou domingo.
// Quem chama: lib/dto/dto.js (validar a janela da tela) e os serviços
// de resposta automática, painel, promoções, envios, saúde e segurança.
// O que ele chama: só o Intl do Node (fuso America/Recife). Sem rede,
// sem banco; a data entra por parâmetro para o teste fingir o relógio.
'use strict';

const FUSO = 'America/Recife';
const HORA_AGENDAMENTO = 9; // agendamento diário às 9h (regra 8)
// Margem após o disparo das 9h para a execução terminar e ser
// registrada antes de a saúde acusar "agendamento não rodou".
const MARGEM_ALERTA_AGENDAMENTO_MS = 2 * 3600000;

const JANELA_PADRAO = Object.freeze({
  diasSemana: Object.freeze([1, 2, 3, 4, 5, 6]), // seg–sáb
  horaInicio: 8,
  horaFim: 18,
});

const NOMES_DIA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
// weekday 'short' do Intl en-US -> número do dia (0=domingo).
const NUMERO_DIA = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

// Recebe: um Date (padrão: agora). Devolve: o instante em ISO UTC
// ('2026-12-25T23:08:23.000Z'), formato de guardar/comparar no banco e
// no log — a conversão para Recife acontece só na leitura da janela.
// Exemplo: agoraISO(new Date(0)) -> '1970-01-01T00:00:00.000Z'.
const agoraISO = (agora = new Date()) => agora.toISOString();

// Recebe: um Date (padrão: agora). Devolve: 'AAAA-MM-DD' do dia em
// Recife. É a chave do limite diário e da idempotência: às 22h de
// Recife já é o dia seguinte em UTC, mas o limite ainda é o de hoje.
// Exemplo: hojeRecife(new Date('2026-12-26T01:00:00Z')) -> '2026-12-25'.
function hojeRecife(agora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(agora);
}

// Recebe: um Date. Devolve: { weekday: 'Mon', hour: '08', ... } já no
// fuso de Recife (uso interno deste arquivo). O Intl é quem sabe o
// fuso; somar/subtrair horas na mão quebraria em horário de verão de
// outros anos e na virada do dia.
// Exemplo: partesRecife(new Date('2026-12-25T11:00:00Z')).hour -> '08'.
function partesRecife(agora) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: FUSO, weekday: 'short', hour: '2-digit', hourCycle: 'h23',
  });
  return Object.fromEntries(fmt.formatToParts(agora).map(p => [p.type, p.value]));
}

// Valida e normaliza uma janela (dias únicos ordenados, horas inteiras,
// início < fim, pelo menos 1 dia). Devolve null se inválida — quem
// recebe entrada da tela usa o DTO (erro nomeando o campo); quem lê a
// configuração guardada usa janelaEfetiva() e cai no padrão.
// Recebe: a janela como veio da tela ou da configuração guardada
// ({ diasSemana: [1..6], horaInicio, horaFim }, pode vir torta).
// Devolve: a janela limpa (dias únicos e ordenados) ou null se
// inválida. Null não é erro aqui: quem veio da tela transforma em
// erro nomeando o campo (DTO); quem leu do banco cai no padrão.
// Exemplo: normalizarJanela({ diasSemana: [6,1,1], horaInicio: 8,
// horaFim: 18 }) -> { diasSemana: [1,6], horaInicio: 8, horaFim: 18 }.
function normalizarJanela(valor) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  if (!Array.isArray(valor.diasSemana)) return null;
  const dias = [...new Set(valor.diasSemana)];
  if (!dias.length || dias.some(d => !Number.isInteger(d) || d < 0 || d > 6)) {
    return null;
  }
  const { horaInicio, horaFim } = valor;
  if (!Number.isInteger(horaInicio) || horaInicio < 0 || horaInicio > 23) {
    return null;
  }
  if (!Number.isInteger(horaFim) || horaFim < 1 || horaFim > 24) return null;
  if (horaInicio >= horaFim) return null;
  return { diasSemana: dias.sort((a, b) => a - b), horaInicio, horaFim };
}

// Janela que vale de verdade: a configurada, se válida; senão o padrão
// seg–sáb 8h–18h (falha fechada: configuração torta não libera envio
// fora do horário comercial original).
// Recebe: a janela guardada (pode ser null/inválida).
// Devolve: a janela que vale — a configurada, se válida; senão o
// padrão seg–sáb 8h–18h. Falha fechada de propósito: configuração
// corrompida nunca pode ABRIR envio fora do horário comercial.
// Exemplo: janelaEfetiva(null) -> { diasSemana: [1,2,3,4,5,6],
// horaInicio: 8, horaFim: 18 }.
function janelaEfetiva(valor) {
  return normalizarJanela(valor) || {
    diasSemana: [...JANELA_PADRAO.diasSemana],
    horaInicio: JANELA_PADRAO.horaInicio,
    horaFim: JANELA_PADRAO.horaFim,
  };
}

// "seg–sáb, 8h–18h" / "seg, qua, sex, 9h–20h" / "dom, 10h–12h".
// Recebe: a janela guardada (pode ser inválida).
// Devolve: texto curto para a tela e para a mensagem de recusa, como
// 'seg–sáb, 8h–18h'. Sequência de dias vira intervalo; dias soltos
// vão um a um, para a dona ler exatamente o que configurou.
// Exemplo: descreverJanela(null) -> 'seg–sáb, 8h–18h'.
function descreverJanela(valor) {
  const janela = janelaEfetiva(valor);
  const dias = janela.diasSemana;
  const sequencia = dias.length > 2 &&
    dias.every((d, i) => i === 0 || d === dias[i - 1] + 1);
  const textoDias = sequencia
    ? `${NOMES_DIA[dias[0]]}–${NOMES_DIA[dias[dias.length - 1]]}`
    : dias.map(d => NOMES_DIA[d]).join(', ');
  return `${textoDias}, ${janela.horaInicio}h–${janela.horaFim}h`;
}

// Recebe: o instante e a janela (padrão: seg–sáb 8h–18h).
// Devolve: true só se o dia da semana (em Recife) está na janela e a
// hora de Recife está entre início (inclusive) e fim (exclusive):
// 18h00 já está fora. É a trava que segura prospecção e promoção.
// Exemplo: dentroDaJanela(new Date('2026-12-25T14:00:00Z')) -> true
// (sexta, 11h em Recife); no domingo -> false.
function dentroDaJanela(agora = new Date(), janela = JANELA_PADRAO) {
  const efetiva = janelaEfetiva(janela);
  const partes = partesRecife(agora);
  const h = Number(partes.hour);
  return efetiva.diasSemana.includes(NUMERO_DIA[partes.weekday]) &&
    h >= efetiva.horaInicio && h < efetiva.horaFim;
}

// Envio real só dentro da janela (padrão seg–sáb, 8h–18h Recife).
// Recebe/devolve: igual a dentroDaJanela(). Nome antigo mantido para
// quem já chamava assim; a regra é uma só, aqui dentro.
// Exemplo: dentroDoHorario() -> true/false conforme o relógio agora.
function dentroDoHorario(agora = new Date(), janela = JANELA_PADRAO) {
  return dentroDaJanela(agora, janela);
}

// O disparo das 9h só envia se 9h cair dentro da janela configurada.
// Recebe: a janela guardada. Devolve: true se o disparo diário das 9h
// cai dentro dela. Se a dona pôr a janela só à tarde, o agendamento
// das 9h não envia — e a tela avisa em vez de prometer execução.
// Exemplo: agendamentoDentroDaJanela({ diasSemana: [1], horaInicio: 14,
// horaFim: 18 }) -> false.
function agendamentoDentroDaJanela(janela = JANELA_PADRAO) {
  const efetiva = janelaEfetiva(janela);
  return HORA_AGENDAMENTO >= efetiva.horaInicio &&
    HORA_AGENDAMENTO < efetiva.horaFim;
}

// Próxima execução do agendamento: às 9h Recife, no próximo dia da
// janela — e só se 9h estiver dentro dela (senão o agendamento nunca
// envia e a tela avisa em vez de prometer uma data).
// Recebe: o instante e a janela. Devolve: o próximo disparo das 9h de
// Recife em ISO com -03:00 ('2026-12-26T09:00:00-03:00'), ou null se
// 9h nunca cai na janela. Serve para a tela mostrar "próxima execução"
// sem prometer data que a trava vai recusar.
// Exemplo: sexta 10h de Recife, janela padrão -> sábado 9h -03:00.
function proximaExecucao(agora = new Date(), janela = JANELA_PADRAO) {
  const efetiva = janelaEfetiva(janela);
  if (!agendamentoDentroDaJanela(efetiva)) return null;
  for (let dias = 0; dias < 8; dias++) {
    const candidato = new Date(agora.getTime() + dias * 86400000);
    const partes = partesRecife(candidato);
    if (!efetiva.diasSemana.includes(NUMERO_DIA[partes.weekday])) continue;
    if (dias === 0 && Number(partes.hour) >= HORA_AGENDAMENTO) continue;
    return `${hojeRecife(candidato)}T09:00:00-03:00`;
  }
  return null;
}

// Último disparo das 9h já vencido até o instante dado, respeitando
// os dias da janela — e só se 9h estiver dentro dela. É o horário
// esperado que a saúde cobra: fora dos dias da janela (ex.: domingo
// no padrão seg–sáb) nenhum disparo é devido, então nada de alerta
// só porque a última execução ficou "velha".
// Recebe: o instante e a janela. Devolve: o último disparo das 9h que
// já venceu (ISO -03:00) ou null. A saúde compara com a última
// execução registrada: só cobra disparo que era devido — domingo fora
// da janela não gera alerta de "agendamento não rodou".
// Exemplo: segunda 10h de Recife, janela padrão -> segunda 9h -03:00.
function ultimoHorarioAgendado(agora = new Date(), janela = JANELA_PADRAO) {
  const efetiva = janelaEfetiva(janela);
  if (!agendamentoDentroDaJanela(efetiva)) return null;
  for (let dias = 0; dias < 8; dias++) {
    const candidato = new Date(agora.getTime() - dias * 86400000);
    const partes = partesRecife(candidato);
    if (!efetiva.diasSemana.includes(NUMERO_DIA[partes.weekday])) continue;
    const disparo = `${hojeRecife(candidato)}T09:00:00-03:00`;
    if (new Date(disparo).getTime() <= agora.getTime()) return disparo;
  }
  return null;
}

module.exports = {
  FUSO, HORA_AGENDAMENTO, MARGEM_ALERTA_AGENDAMENTO_MS, JANELA_PADRAO,
  NOMES_DIA,
  agoraISO, hojeRecife, normalizarJanela, janelaEfetiva, descreverJanela,
  dentroDaJanela, dentroDoHorario, agendamentoDentroDaJanela,
  proximaExecucao, ultimoHorarioAgendado,
};
