-- Migration 001 — tabelas do painel da automação CardGraf SG.
-- Decisão da Suelen em 21/12/2026: banco de dados de verdade
-- (PostgreSQL), nada de estado em arquivo JSON.
-- Migration aplicada não se edita: correção vira a próxima migration.

-- Configuração viva do painel (modo, interruptores, mensagens...).
-- Uma linha por chave; valor em JSONB para aceitar texto, número e booleano.
CREATE TABLE configuracao (
  chave TEXT PRIMARY KEY,
  valor JSONB NOT NULL,
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Contatos da resposta automática, chaveados pelo telefone sem o nono
-- dígito (regra única em lib/telefones.js).
CREATE TABLE contatos (
  chave TEXT PRIMARY KEY,
  telefone TEXT NOT NULL,
  chat_id_resposta TEXT,
  lid TEXT,
  chat_id TEXT,
  loja_id TEXT,
  nome TEXT,
  estado TEXT NOT NULL,
  protocolo TEXT UNIQUE,
  primeira_resposta TEXT,
  detalhes TEXT,
  teste BOOLEAN NOT NULL DEFAULT false,
  prospeccao_em TIMESTAMPTZ,
  encaminhamento_pendente BOOLEAN NOT NULL DEFAULT false,
  aviso_encaminhamento TEXT,
  erro_encaminhamento TEXT,
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Histórico das conversas conduzidas (mais recente primeiro na tela).
CREATE TABLE respostas (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo TEXT NOT NULL,
  nome TEXT,
  telefone TEXT,
  protocolo TEXT,
  detalhe TEXT,
  registrada_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX respostas_registrada_em_idx ON respostas (registrada_em DESC, id DESC);

-- Histórico de execuções da prospecção (resultado loja a loja).
-- O corpo completo fica em JSONB porque o formato é do workflow;
-- as colunas de resumo permitem consultar sem abrir o JSON.
CREATE TABLE execucoes (
  id TEXT PRIMARY KEY,
  origem TEXT,
  simulacao BOOLEAN,
  ok BOOLEAN,
  enviadas INTEGER,
  dados JSONB NOT NULL,
  registrada_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX execucoes_registrada_em_idx ON execucoes (registrada_em DESC);

-- Ids de mensagens do WAHA já tratados (anti-duplicação do webhook).
CREATE TABLE mensagens_processadas (
  id_mensagem TEXT PRIMARY KEY,
  processada_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sessões de login do painel (só o hash do token, nunca o token).
CREATE TABLE sessoes (
  token_hash TEXT PRIMARY KEY,
  criada_em TIMESTAMPTZ NOT NULL,
  expira_em TIMESTAMPTZ NOT NULL
);

-- Sequências nomeadas (ex.: próximo número de protocolo CG-0001).
CREATE TABLE sequencias (
  nome TEXT PRIMARY KEY,
  valor BIGINT NOT NULL
);

-- Controle de importações únicas (ex.: estado.json antigo já migrado),
-- para a importação ser idempotente: rodar de novo não duplica nada.
CREATE TABLE importacoes (
  chave TEXT PRIMARY KEY,
  feita_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  detalhe TEXT
);
