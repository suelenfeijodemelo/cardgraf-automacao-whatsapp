-- Migration 002 — anexo da mensagem e listas de promoção.
-- Pedidos da Suelen em 21/12/2026: (1) imagem ou PDF junto da mensagem
-- de prospecção/promoção; (2) listas nomeadas com números para enviar
-- promoções, até 15 envios por dia no total.
-- Migration aplicada não se edita: correção vira a próxima migration.

-- Arquivos anexados (imagem JPG/PNG/WebP ou PDF, até 5 MB, validados
-- por conteúdo em lib/anexos.js). O conteúdo mora no banco (BYTEA),
-- fora do repositório; a configuração e cada lista apontam para o id.
CREATE TABLE anexos (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  tipo_mime TEXT NOT NULL,
  tamanho INTEGER NOT NULL,
  -- Base64 em TEXT: simples, portável e sem conversão binária do
  -- driver; o limite de 5 MB é conferido antes de guardar.
  conteudo_base64 TEXT NOT NULL,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Listas de promoção: nome, mensagem própria da campanha, números já
-- normalizados/deduplicados (JSONB) e anexo opcional da campanha.
CREATE TABLE listas_promocao (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  mensagem TEXT NOT NULL,
  numeros JSONB NOT NULL DEFAULT '[]'::jsonb,
  anexo_id TEXT REFERENCES anexos (id) ON DELETE SET NULL,
  criada_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizada_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Histórico de envios de promoção, número a número. data_recife é a
-- data em America/Recife do envio: é ela que alimenta o contador do
-- limite de 15 envios por dia (só resultado 'enviado' conta).
CREATE TABLE promocoes_historico (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lista_id TEXT,
  lista_nome TEXT,
  telefone TEXT,
  resultado TEXT NOT NULL,
  motivo TEXT,
  data_recife DATE NOT NULL,
  registrada_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX promocoes_historico_data_idx
  ON promocoes_historico (data_recife, resultado);
CREATE INDEX promocoes_historico_registrada_idx
  ON promocoes_historico (registrada_em DESC, id DESC);

-- Quem respondeu SAIR nunca mais recebe (prospecção nem promoção).
-- Chave = telefone sem o nono dígito (regra única em lib/telefones.js).
-- Limpar o banco pelo painel NÃO apaga esta tabela de propósito.
CREATE TABLE optouts (
  chave TEXT PRIMARY KEY,
  telefone TEXT NOT NULL,
  registrada_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
