-- Migration 003 — auditoria, organização lógica em schemas e anexo
-- em arquivo no volume (fase 1 de código/infra, 21/12/2026).
-- Migration aplicada não se edita: correção vira a próxima migration.
--
-- Decisão de segurança (organização lógica): as tabelas NÃO são
-- movidas de schema. Mover tabela com ALTER TABLE ... SET SCHEMA
-- quebraria a volta para a imagem anterior do painel (rollback), que
-- consulta as tabelas no schema public, e qualquer consulta manual já
-- conhecida. Em vez disso, esta migration cria os schemas lógicos
-- (usuarios, contatos, conversas, protocolos, promocoes, anexos,
-- auditoria, integracoes) com VIEWS de leitura sobre as tabelas
-- atuais: organização e consulta por assunto, sem mover dado nenhum,
-- sem downtime e com rollback simples (a imagem antiga ignora os
-- schemas novos). A fonte da verdade continua nas tabelas de public.

-- Auditoria: quem fez o quê no painel (login, interruptores, modo,
-- mensagem, anexo, listas, promoção, teste de fluxo, 2FA, alertas de
-- saúde). Nunca guarda senha, código 2FA, token nem conteúdo de
-- mensagem — só ação, resultado e detalhe curto sem dado sensível.
CREATE TABLE auditoria (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  registrada_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  ator TEXT,
  acao TEXT NOT NULL,
  resultado TEXT NOT NULL,
  detalhe TEXT,
  ip TEXT
);
CREATE INDEX auditoria_registrada_em_idx
  ON auditoria (registrada_em DESC, id DESC);
CREATE INDEX auditoria_acao_idx ON auditoria (acao, registrada_em DESC);

-- Anexo: metadados no banco, arquivo no volume de dados do painel
-- (<dados>/anexos/<id>.<ext>). conteudo_base64 deixa de ser
-- obrigatório e fica só como compatibilidade: anexo antigo é migrado
-- para arquivo na subida da API (idempotente) e a coluna é esvaziada;
-- leitura antiga continua funcionando durante a transição.
ALTER TABLE anexos ADD COLUMN caminho_arquivo TEXT;
ALTER TABLE anexos ADD COLUMN sha256 TEXT;
ALTER TABLE anexos ALTER COLUMN conteudo_base64 DROP NOT NULL;

-- Schemas lógicos (views de leitura; ver decisão no topo).
CREATE SCHEMA IF NOT EXISTS usuarios;
CREATE SCHEMA IF NOT EXISTS contatos;
CREATE SCHEMA IF NOT EXISTS conversas;
CREATE SCHEMA IF NOT EXISTS protocolos;
CREATE SCHEMA IF NOT EXISTS promocoes;
CREATE SCHEMA IF NOT EXISTS anexos;
CREATE SCHEMA IF NOT EXISTS auditoria;
CREATE SCHEMA IF NOT EXISTS integracoes;

-- usuarios: sessões de login (só hash) e estado do 2FA sem o segredo.
CREATE OR REPLACE VIEW usuarios.sessoes AS
  SELECT token_hash, criada_em, expira_em FROM public.sessoes;
CREATE OR REPLACE VIEW usuarios.seguranca_2fa AS
  SELECT chave,
         valor ->> 'ativo' AS ativo,
         valor ->> 'ativadoEm' AS ativado_em,
         atualizado_em
    FROM public.configuracao
   WHERE chave = 'seguranca2fa';
CREATE OR REPLACE VIEW usuarios.configuracao AS
  SELECT chave, atualizado_em FROM public.configuracao
   WHERE chave <> 'seguranca2fa';

-- contatos: quem a automação conhece e quem pediu SAIR.
CREATE OR REPLACE VIEW contatos.contatos AS SELECT * FROM public.contatos;
CREATE OR REPLACE VIEW contatos.optouts AS SELECT * FROM public.optouts;

-- conversas: histórico da resposta automática e anti-duplicação.
CREATE OR REPLACE VIEW conversas.respostas AS SELECT * FROM public.respostas;
CREATE OR REPLACE VIEW conversas.mensagens_processadas AS
  SELECT * FROM public.mensagens_processadas;

-- protocolos: contatos com protocolo gerado e a sequência CG-0001.
CREATE OR REPLACE VIEW protocolos.contatos AS
  SELECT chave, telefone, nome, estado, protocolo, teste,
         encaminhamento_pendente, atualizado_em
    FROM public.contatos WHERE protocolo IS NOT NULL;
CREATE OR REPLACE VIEW protocolos.sequencias AS
  SELECT * FROM public.sequencias;

-- promocoes: listas e histórico de envios.
CREATE OR REPLACE VIEW promocoes.listas AS
  SELECT * FROM public.listas_promocao;
CREATE OR REPLACE VIEW promocoes.historico AS
  SELECT * FROM public.promocoes_historico;

-- anexos: só metadados (conteúdo mora no volume, nunca nesta view).
CREATE OR REPLACE VIEW anexos.anexos AS
  SELECT id, nome, tipo_mime, tamanho, caminho_arquivo, sha256, criado_em
    FROM public.anexos;

-- auditoria: eventos administrativos e de acesso.
CREATE OR REPLACE VIEW auditoria.eventos AS SELECT * FROM public.auditoria;

-- integracoes: execuções do workflow e controle de importações.
CREATE OR REPLACE VIEW integracoes.execucoes AS
  SELECT id, origem, simulacao, ok, enviadas, registrada_em
    FROM public.execucoes;
CREATE OR REPLACE VIEW integracoes.importacoes AS
  SELECT * FROM public.importacoes;
