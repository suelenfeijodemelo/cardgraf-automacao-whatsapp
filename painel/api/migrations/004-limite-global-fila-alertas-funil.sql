-- Migration 004 — limite GLOBAL de 15/dia, fila idempotente de envios,
-- opt-out central reforçado, alertas por e-mail (anti-spam) e funil
-- protocolo -> orçamento/pedido (fases 1 a 3, 21/12/2026).
-- Migration aplicada não se edita: correção vira a próxima migration.
-- Tudo aqui é ADITIVO: a imagem anterior do painel ignora estas tabelas
-- (rollback simples, ver docs/OPERACAO.md), e nenhuma tabela existente
-- é movida nem apagada.

-- Contador único do limite global: prospecção + promoções somadas,
-- por data de America/Recife. A reserva é atômica (INSERT ... ON
-- CONFLICT ... WHERE total < 15) no repositório: duas execuções ao
-- mesmo tempo nunca passam de 15. Reserva liberada (WAHA recusou,
-- número pulado) decrementa; envio aceito mantém a contagem.
CREATE TABLE limite_diario_envios (
  data_recife DATE PRIMARY KEY,
  prospeccao INTEGER NOT NULL DEFAULT 0 CHECK (prospeccao >= 0),
  promocoes INTEGER NOT NULL DEFAULT 0 CHECK (promocoes >= 0),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (prospeccao + promocoes <= 15)
);

-- Fila idempotente de envios (prospecção e promoções). A chave de
-- idempotência (origem + loja/lista + telefone normalizado + data de
-- Recife) é ÚNICA: reexecutar a mesma campanha no mesmo dia não
-- reenvia para quem já recebeu. Estados e transições validadas em
-- lib/fila-envios.js:
--   pendente -> enviando -> aceito -> marcado
--   pendente/enviando -> falhou (reserva liberada)
--   enviando/aceito -> incerto (reinício no meio ou marcação falhou;
--   NUNCA reenvia sozinho: exige conferência no painel)
CREATE TABLE fila_envios (
  id TEXT PRIMARY KEY,
  chave_idempotencia TEXT NOT NULL UNIQUE,
  origem TEXT NOT NULL CHECK (origem IN ('prospeccao', 'promocao')),
  referencia_id TEXT,
  referencia_nome TEXT,
  telefone TEXT NOT NULL,
  chave_telefone TEXT NOT NULL,
  data_recife DATE NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendente'
    CHECK (estado IN ('pendente', 'enviando', 'aceito', 'marcado',
                      'falhou', 'incerto')),
  motivo TEXT,
  tentativas INTEGER NOT NULL DEFAULT 1,
  reserva_ativa BOOLEAN NOT NULL DEFAULT false,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  enviado_em TIMESTAMPTZ,
  marcado_em TIMESTAMPTZ
);
CREATE INDEX fila_envios_estado_idx
  ON fila_envios (estado, atualizado_em DESC);
CREATE INDEX fila_envios_data_idx
  ON fila_envios (data_recife, origem, estado);

-- Opt-out central único (já existia desde a 002, valendo para
-- prospecção E promoções): ganha origem/motivo para a tela mostrar de
-- onde veio o SAIR. Limpeza/manutenção NUNCA apaga esta tabela.
ALTER TABLE optouts ADD COLUMN origem TEXT;
ALTER TABLE optouts ADD COLUMN motivo TEXT;
ALTER TABLE optouts ADD COLUMN atualizado_em TIMESTAMPTZ
  NOT NULL DEFAULT now();

-- Anti-spam dos alertas por e-mail: no máximo 1 e-mail por hora por
-- tipo de alerta, persistido (reinício do painel não zera a trava).
CREATE TABLE alertas_enviados (
  tipo TEXT PRIMARY KEY,
  ultimo_envio_em TIMESTAMPTZ,
  ultimo_resultado TEXT,
  detalhe TEXT,
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Funil: marcação manual protocolo -> orçamento -> pedido (registro
-- da dona no painel, com auditoria). Tabela separada dos contatos
-- para sobreviver ao retrato de estado e a uma limpeza operacional
-- de contatos; sem FK de propósito (protocolo é a chave natural).
CREATE TABLE protocolos_resultado (
  protocolo TEXT PRIMARY KEY,
  orcamento_em TIMESTAMPTZ,
  pedido_em TIMESTAMPTZ,
  marcado_por TEXT,
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Menu numerado opcional: etapa da conversa quando o menu está ligado
-- (aguardando_opcao -> aguardando_detalhes). Nulo = fluxo clássico.
ALTER TABLE contatos ADD COLUMN menu_etapa TEXT;

-- Views lógicas novas (mesmo padrão da migration 003).
CREATE OR REPLACE VIEW integracoes.limite_diario AS
  SELECT data_recife, prospeccao, promocoes,
         prospeccao + promocoes AS total, atualizado_em
    FROM public.limite_diario_envios;
CREATE OR REPLACE VIEW integracoes.fila_envios AS
  SELECT * FROM public.fila_envios;
CREATE OR REPLACE VIEW auditoria.alertas AS
  SELECT * FROM public.alertas_enviados;
CREATE OR REPLACE VIEW protocolos.resultado AS
  SELECT * FROM public.protocolos_resultado;
