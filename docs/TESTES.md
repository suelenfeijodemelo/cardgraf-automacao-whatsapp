# Testes

Como a automação é testada, o que cada suíte cobre e o que teste com
mock **não** prova. Instruções gerais para agentes em
[`../AGENTS.md`](../AGENTS.md); arquitetura em
[`ARQUITETURA.md`](ARQUITETURA.md).

## Como rodar

Da raiz do repositório:

```bash
npm --prefix painel test            # suíte completa: unitários + workflow + banco + falhas + mocks (integração)
node painel/testes/workflow.js      # workflows n8n: estrutura/paridade + loop Wait (erro 11)
node painel/testes/unitarios.js     # regras puras e DTOs, sem rede
node painel/testes/banco.js         # migrations e repositório (PostgreSQL temporário)
node painel/testes/falhas.js        # reinício, recusa, concorrência, opt-out, alertas, scripts
node painel/testes/mock-e-teste.js  # painel inteiro com mocks de WAHA/gestão/n8n
```

As suítes são Node puro (`node:assert`), sem framework, e terminam
imprimindo quantas conferências passaram. Qualquer falha para a suíte
com o nome da conferência que quebrou. A suíte do banco usa `pg-mem`
(PostgreSQL temporário em memória, dependência só de desenvolvimento);
se ele não estiver instalado, a suíte avisa e pede `npm install` na
pasta do painel em vez de fingir que testou.

**Antes de entregar qualquer correção, rodar a suíte inteira.**
Refatoração sem mudar comportamento roda a suíte antes e depois. Erro
corrigido ganha teste que reproduz o erro real — unitário se a regra é
pura, mock se envolve rede/estado — nomeado com o sintoma, e entrada em
[`ERROS-E-CORRECOES.md`](ERROS-E-CORRECOES.md).

## As quatro suítes

### `painel/testes/unitarios.js` — regras puras e fronteiras

Sem rede e sem subir o painel; testa os módulos puros de
`painel/api/lib/` em milissegundos. Vários testes nasceram de erros
reais de 20/12/2026:

- **Telefones:** nono dígito (comparar com/sem, testar as duas formas
  antes de concluir "sem WhatsApp"), normalização e recusa de link
  curto/inválido, formatação, máscara para log, `@lid`/grupo/canal não
  carregam telefone, telefone real atrás do `@lid` pelos campos
  alternativos do payload.
- **Senha:** hash scrypt confere, senha errada não, formato sem `$`
  (erro real do Compose) e leitura do formato antigo, comparação
  segura em que vazio nunca casa.
- **Datas:** "hoje" no fuso de Recife (não no do servidor), horário
  comercial seg–sáb 8h–18h com domingo fora, próxima execução das 9h
  pulando domingo e o dia já passado.
- **Textos:** `{nome}` aplicado/limpo, opção SAIR acrescentada uma vez
  só, aviso de encaminhamento com protocolo/WhatsApp/detalhes, texto
  padrão da resposta automática sem mencionar cálculo de entrega.
- **Conversa:** máquina de estados `aguardando_resposta` →
  `aguardando_detalhes` → `encaminhado`, `SAIR` encerrando antes do
  encaminhamento (não depois), remetente ignorado por motivo (grupo/
  canal/status fora, `@lid` dentro), protocolo sequencial com zeros.
- **DTOs:** login/comando/mensagem/encaminhamento/teste validando e
  **nomeando o campo errado** (nunca erro genérico), execução do
  workflow convertida e limitada, webhook do WAHA separando
  evento/mensagem e mantendo os campos `@lid`, respostas externas
  (sessão, `check-exists`, lids, lojas da gestão) convertidas.
- **Configuração:** o que falta aparece pelo nome da variável, sem
  vazar valor de segredo; configuração inválida vira erro nomeado e
  falha fechada.
- **Envelope de erro:** erro de validação sai como
  `{ erro, codigo: "VALIDACAO", campo }` e os demais códigos são
  estáveis (tabela no [`README.md`](../README.md#envelope-de-erro)).

### `painel/testes/banco.js` — PostgreSQL, migrations e repositório

Contra PostgreSQL temporário em memória (`pg-mem`):

- Existe migration SQL numerada em `painel/api/migrations/` e ela
  aplica; aplicar de novo é **idempotente** (não duplica nem quebra).
- As tabelas esperadas são criadas (`configuracao`, `contatos`,
  `respostas`, `execucoes`, `mensagens_processadas`, `sessoes`,
  `sequencias`, `importacoes`, `schema_migrations`).
- Banco vazio devolve estado nulo (painel nasce no padrão seguro,
  interruptores desligados).
- **Importação do `estado.json` antigo** uma única vez: importar de
  novo devolve "já importado" sem duplicar; configuração, contatos com
  protocolo, respostas, execuções, sessões, mensagens processadas e a
  sequência do próximo protocolo vêm junto.
- Gravação e releitura do estado preservam modo e sequência de
  protocolo (protocolo emitido nunca repete).
- **Limpeza operacional interna (sem botão/rota):** apaga contatos,
  respostas, execuções e mensagens processadas e reinicia a sequência
  de protocolo, preservando configuração, sessões de login e a
  estrutura/migrations — com o backup JSON gerado antes.

### `painel/testes/mock-e-teste.js` — painel inteiro com mocks

Sobe o painel de verdade em portas locais, com WAHA, sistema de gestão
e n8n falsos, e exercita o caminho completo por HTTP — é o
**guarda-chuva de rotas** (abaixo). Cobre, entre outros:

- Página e login: certo, errado, sem sessão, sessão expirada, `POST`
  logado sem o cabeçalho `x-painel: 1` recusado.
- Resumo com número conferindo sem o nono dígito e envios reais
  nascendo desligados; fila com ignoradas e motivos.
- Comandos: modo teste com 1 ligando **sem digitar `ENVIAR`**,
  interruptor desligado forçando simulação na configuração interna,
  ligar/desligar interruptores, pausa bloqueando execução, executar
  agora chamando o webhook do n8n com token.
- Mensagem: salvar padrão, aplicar em todas as lojas com backup e
  confirmação `TROCAR` (sem confirmação, recusa nomeando o campo).
- Rotas internas só com token; registro e leitura do histórico;
  enviadas hoje contando só envio real marcado.
- Resposta automática completa: webhook com token errado recusado,
  quem nunca recebeu prospecção ignorado, grupo/próprio número/
  duplicada ignorados, "aguarde" com as 3 perguntas, protocolo e
  encaminhamento, `SAIR` encerrando, remetente `@lid` resolvido,
  falha de encaminhamento guardada e **reenvio** pelo Histórico.
- Testar fluxo: recusas sem login, número inválido, próprio número,
  sem WhatsApp, sessão caída e resposta automática desligada; envio da
  prospecção, resposta e detalhes até o encaminhamento marcado como
  teste, sem contar nas enviadas hoje nem marcar loja.
- Sem limpar banco no painel: a tela não tem cartão/botão, os módulos `js/` da tela
  não chama a rota e `POST /api/banco/limpar` responde 404 mesmo
  logada, sem apagar histórico, listas, anexo ou opt-outs.
- Logout encerrando a sessão.

O código do workflow do n8n também é exercitado com mocks quando muda:
agendamento desligado ignora a execução das 9h, pausa bloqueia, token
errado é recusado e a simulação usa a mensagem padrão com `{nome}`.
Os workflows não importam módulos do painel (limitação do sandbox do
n8n), então a paridade da regra de telefone/horário entre
`painel/api/lib/` e os dois workflows é conferida na revisão e
registrada no changelog quando a regra muda.

## Guarda-chuva de rotas

Toda rota da API do painel tem pelo menos uma conferência na suíte de
mocks — caminho feliz e recusas principais (sem sessão, sem cabeçalho,
campo errado nomeado, token inválido). **Rota nova nasce com teste na
suíte de mocks** (e, se valida entrada, com DTO e teste unitário do
campo errado). A lista de rotas fica no
[`README.md`](../README.md#api-do-painel) e na coleção em
[`postman/`](postman/); se uma rota entrar ou mudar, os três lugares
(código, testes, documentação/Postman) mudam juntos.

## O que teste não prova

Mock prova lógica, não prova o mundo real. Continuam dependendo de
validação da dona, no servidor e no aparelho dela — e ficam marcados
como pendentes no [`CHANGELOG.md`](../CHANGELOG.md) e em
[`ERROS-E-CORRECOES.md`](ERROS-E-CORRECOES.md), nunca dados como
prontos:

- PostgreSQL real no Docker da VPS (imagem, healthcheck, volume) e a
  atualização de uma VPS já instalada.
- Sessão real do WhatsApp (`WORKING`, QR Code, `@lid` de verdade),
  envio real e marcação na gestão.
- Acesso público (Cloudflare Tunnel + Access) aberto do celular com
  dados móveis, incluindo o e-mail errado que não pode passar, e as 5
  abas no aparelho. O compose do `cloudflared` só se prova com o
  token real no `.env` da VPS — aqui ele é conferido por leitura
  (sem porta publicada, hostname só para o `painel-web`).
- Ritual completo na VPS: simulação → teste com 1 → 15 → agendamento.
- Conferir na VPS/celular que não há opção visível de limpar banco.

Teste pela API não prova a tela: correção de interface só está
resolvida depois do reteste no aparelho dela, do jeito que ela usa.


## Anexo e promoções

Unitários cobrem validação de anexo por conteúdo (válido, renomeado,
tipo divergente, acima de 5 MB), interpretação/deduplicação de números
e o contador do limite diário. O banco cobre a migration `002`
(anexo, lista, histórico e opt-out gravados e relidos; limpeza
interna preservando listas/anexos/opt-out). Os mocks cobrem o fluxo inteiro:
anexo inválido recusado, imagem no teste de fluxo, lista criada e
executada, resposta a promoção na resposta automática, SAIR virando
opt-out e pulando no envio seguinte, PDF recusado sem contar como
enviado, limite de 15/dia no total, recusa acima do limite e com
envios reais desligados, editar/excluir lista.

## Fase 1 (2FA, auditoria, schemas, saúde, backup)

Unitários cobrem o TOTP (código certo/errado, janela de tempo,
códigos de recuperação de uso único) e as regras de saúde/auditoria;
o banco cobre a migration `003` (tabela `auditoria`, schemas/views,
metadados de anexo em arquivo e migração do base64); os mocks cobrem
login com e sem 2FA, ativar/desativar, `GET /api/saude`,
`GET /api/auditoria`, `GET /api/seguranca` e o `/healthz`. Backup
criptografado e teste de restauração são scripts da VPS: aqui são
conferidos por leitura e, na VPS dela, pelo
`./testar-restauracao.sh` em banco temporário. Suíte completa atual:
48 unitários + 59 banco + 105 mocks = 212 conferências.

### `painel/testes/falhas.js` — falhas e concorrência (fases 1/2)

Concorrência do limite global (20 reservas, só 15 entram), simulação
sem consumir, WAHA recusando e liberando a reserva, nova tentativa sem
duplicar, reexecução no mesmo dia sem reenviar, aceito mas não marcado
virando `incerto`, reinício no meio (`enviando` → `incerto`), opt-out
bloqueando prospecção e promoção (inclusive sem o nono dígito),
alertas Brevo com mock/anti-spam/sem configuração, saúde com backup
falhado e scripts com stub (`rollback.sh --simular`,
`instalar-backup-drive.sh --simular`, `backup.sh` falhando gravando
`status=falha` e `redefinir-senha-painel.sh` com Docker simulado:
sucesso trocando só o hash com backup/`600`, senha curta/diferente e
hash duplicado sem alterar nada, falha ao recriar restaurando o
`.env`, sem imprimir senha/hash e recriando só `painel-api`) e
`atualizar.sh` com stub de Docker/curl (erros reais de 21/12/2026):
imagem externa inexistente e build quebrado param no pré-voo antes
de remover `cardgraf-painel` ou subir qualquer coisa, nomeando a
imagem e a correção; caminho feliz confere/constrói antes de remover
e pede a raiz `/` além do `/healthz`; tags fixadas conferidas nos
arquivos (WAHA `latest-AAAA.M.D`); semântica do `try_files` do
`painel-web` simulada contra os arquivos da tela (`/` serve
`index.html`, asset ausente é 404, `/api/` proxia para o
`painel-api`).

## CI (GitHub Actions)

`.github/workflows/testes.yml` roda em push/PR, sem segredos e sem
deploy: `npm ci` + suíte completa no Node 22, `bash -n` nos scripts,
JSON válido dos workflows n8n/Postman e conferência de sanitização
(sem `.env` real, chave privada, segredo preenchido, IP fora de
loopback/teste ou imagem `latest`/`stable` soltos — a tag versionada
do WAHA, `latest-AAAA.M.D`, não é `latest` solto). Publicar o
repositório continua dependendo do clique da dona; o CI só passa a
rodar lá depois.

Última execução registrada (21/12/2026, fases 1/2/3 + redefinir
senha do painel + pré-voo/tag do WAHA/404 na raiz): **288
conferências** — 58 unitários + 76 banco + 35 falhas + 119 mocks,
suíte completa verde (`npm --prefix painel test`). Não há typecheck
no projeto (JavaScript puro, sem TypeScript).
