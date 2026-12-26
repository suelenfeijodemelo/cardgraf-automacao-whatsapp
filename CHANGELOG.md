# Changelog

Mudanças relevantes da automação, da mais nova para a mais antiga.
Formato inspirado em [Keep a Changelog](https://keepachangelog.com/pt-BR/).

## [Não publicado]

### Documentado — comentários de estudo no domain (Lote 4) (25/12/2026)

- Etapa 5 do plano aprovado pela Suelen, lote 4 (domain):
  os 7 arquivos de `painel/api/lib/domain/` comentados em
  português simples, um por vez — `telefones.js`, `datas.js`,
  `textos.js`, `conversa.js`, `anexos.js`, `promocoes.js` e
  `fila-envios.js`. No topo de cada um: para que serve, quem chama e
  o que ele chama; em cada função: o que recebe, o que devolve e um
  exemplo; dentro, o porquê das regras e cuidados (comparar sem o
  nono dígito dos dois lados e testar as duas formas no
  check-exists, janela de Recife com padrão seg–sáb 8h–18h e falha
  fechada, SAIR oferecido sem duplicar e conferido primeiro, anexo
  validado pela assinatura dos bytes com limite de 5 MB, lista de
  promoções deduplicada sem o nono dígito, idempotência e limite
  global de 15/dia na fila). Exemplos de telefone só com placeholder
  `55DDD9XXXXXXXX` (dois exemplos antigos em formato real trocados).
  Nenhuma lógica alterada: diff de cada arquivo só com linhas de
  comentário (0 linhas de código removidas) e suíte completa verde
  antes e depois, com o mesmo número de conferências (142).
  Trabalho na branch `dev`, sem tocar na `main` nem na VPS.

### Documentado — comentários de estudo nos clientes (Lote 3) (25/12/2026)

- Etapa 5 do plano aprovado pela Suelen, lote 3 (clientes):
  os 4 arquivos de `painel/api/lib/clientes/` comentados em
  português simples, um por vez — `cliente-waha.js`,
  `cliente-gestao.js`, `cliente-n8n.js` e `cliente-brevo.js`. No
  topo de cada um: para que serve, quem chama e o que ele chama;
  em cada função: o que recebe, o que devolve e um exemplo; dentro,
  o porquê das regras e cuidados (chave/token só no cabeçalho
  interno e nunca no navegador, log ou erro; timeout por operação;
  erro nomeado com código estável; falha fechada sem fingir envio;
  nono dígito e destino resolvido pelo check-exists; cookie da
  gestão como credencial em cache; QR como credencial). Nenhuma
  lógica alterada: diff de cada arquivo só com linhas de comentário
  adicionadas (0 removidas) e suíte completa verde antes e depois,
  com o mesmo número de conferências (142). Trabalho na branch
  `dev`, sem tocar na `main` nem na VPS.

### Documentado — comentários de estudo nos services (Lote 2) (25/12/2026)

- Etapa 5 do plano aprovado pela Suelen, lote 2 (services):
  os 8 arquivos de `painel/api/lib/services/` comentados em
  português simples, um por vez — `servico-alertas.js`,
  `servico-envios.js`, `servico-painel.js`, `servico-promocoes.js`,
  `servico-resposta-automatica.js`, `servico-saude.js`,
  `servico-seguranca.js` e `servico-sessao-whatsapp.js`. No topo de
  cada um: para que serve, quem chama e o que ele chama; em cada
  função: o que recebe, o que devolve e um exemplo; dentro, o porquê
  das regras e cuidados (ordem das travas da reserva, SAIR antes da
  trava de resposta desligada, aviso guardado antes de enviar,
  anti-spam de alertas, QR como credencial, 2FA pendente antes de
  valer). Nenhuma lógica alterada: diff de cada arquivo só com
  linhas de comentário adicionadas (0 removidas) e suíte completa
  verde antes e depois, com o mesmo número de conferências
  (142). Trabalho na branch `dev`, sem tocar na `main` nem na VPS.

### Documentado — comentários de estudo nas rotas (Lote 1) (25/12/2026)

- Etapa 5 do plano aprovado pela Suelen, lote 1 (controllers):
  os 7 arquivos de `painel/api/rotas/` comentados em português
  simples, um por vez — `autenticacao.js`, `painel.js`,
  `mensagem.js`, `promocoes.js`, `sessao.js`, `interno.js` e
  `webhook.js`. No topo de cada um: para que serve, quem chama e
  o que ele chama; em cada handler: o que recebe, o que devolve
  e um exemplo; dentro, o porquê das regras e cuidados (trava de
  tentativas antes da senha, QR com cabeçalho do painel, token
  nas rotas internas/webhook, item incerto só com resolução
  manual). Nenhuma lógica alterada: diff de cada arquivo só com
  linhas de comentário adicionadas (0 removidas) e suíte completa
  verde antes e depois, com o mesmo número de conferências
  (142). Trabalho na branch `dev`, sem tocar na `main` nem na VPS.

### Documentado — comentários de estudo no server.js (25/12/2026)

- Etapa 5 do plano aprovado pela Suelen, primeiro arquivo:
  `painel/api/server.js` comentado em português simples — no topo
  para que serve, quem chama e o que chama; em cada função o que
  recebe, o que devolve e um exemplo; dentro, o porquê das regras
  (hash do token de sessão, ordem das conferências no despacho,
  trava CSRF, limite de corpo, fallback estático). Nenhuma lógica
  alterada: diff só com linhas de comentário adicionadas e suíte
  completa verde antes e depois. Trabalho na branch `dev`, sem
  tocar na `main` nem na VPS.

### Alterado — frontend em módulos por aba (25/12/2026)

- Etapa 4 do plano aprovado pela Suelen: `painel/web/app.js`
  (954 linhas) dividido em `painel/web/js/` — `comum.js` (base:
  API, avisos, confirmação), `inicio.js`, `fila.js`,
  `historico.js`, `mensagem.js` (com anexo), `promocoes.js`,
  `seguranca.js` (2FA) e `navegacao.js` (abas/login, carrega por
  último) — sem build, HTML/CSS e comportamento idênticos.
  `index.html` carrega os módulos na ordem com versão na URL,
  Dockerfile copia `web/js/` e o fallback estático local da API
  aceita a subpasta `js/` (nunca `..`). Conferência de que nenhuma
  função, botão, rota ou aba sumiu (29 funções, 32 `onclick`, 37
  rotas `/api` antes e depois) e suíte completa verde antes (141) e
  depois (142, com a conferência nova dos módulos servidos).
  Trabalho na branch `dev`, sem tocar na `main` nem na VPS; teste
  visual da Suelen no celular pendente antes de promover.

### Alterado — rotas em controllers por área (25/12/2026)

- Etapa 3 do plano aprovado pela Suelen: `painel/api/server.js`
  (661 linhas) virou montagem e despacho (289 linhas) e as rotas
  moram em `painel/api/rotas/` por área — `autenticacao.js`,
  `painel.js`, `mensagem.js`, `promocoes.js`, `sessao.js`,
  `interno.js` e `webhook.js` — controllers finos chamando os
  serviços existentes, no padrão do Sistema de Pedidos CardGraf.
  Nenhuma rota, método, tabela ou comportamento mudou: conferência
  rota a rota contra a lista anterior e suíte completa verde antes
  e depois, com o mesmo número de conferências (141). Trabalho na
  branch `dev`, sem tocar na `main` nem na VPS.

### Alterado — backend em pastas por camada (25/12/2026)

- Etapa 2 do plano aprovado pela Suelen: `painel/api/lib/` reorganizada
  em `services/`, `repositories/` (com `banco/` dentro), `domain/`,
  `dto/`, `http/`, `seguranca/` e `clientes/`, nos padrões do Sistema
  de Pedidos CardGraf. Só movimento de arquivos e ajuste de
  `require`/caminhos (incluindo o caminho das migrations); nenhuma
  lógica, tabela ou comportamento mudou. Suíte completa verde antes e
  depois, com o mesmo número de conferências. Trabalho na branch
  `dev`, sem tocar na `main` nem na VPS.

### Adicionado — mapa e dicionário de estudo (25/12/2026)

- Etapa 1 do plano aprovado pela Suelen: `docs/estudo/MAPA.md` em
  linguagem simples — o que cada pasta faz (frontend em
  `painel/web/`, backend em `painel/api/`, testes, `vps/`,
  `notebook/`, `scripts/`, `docs/`), tabela de onde alterar cada
  funcionalidade, relação frontend/backend, fluxo de comunicação
  (prospecção, resposta automática, uso do painel), estrutura do
  banco com as 17 tabelas e dicionário de termos (API, rota,
  service, repository, migration, token, hash, autenticação,
  autorização, 2FA/TOTP, webhook, workflow, container, teste
  unitário, teste de integração, mock, idempotência, opt-out,
  branch/commit, falha fechada).
- Índice em `docs/MANUAL.md` ganhou a seção "Para estudar o
  projeto". Nenhum código, tabela ou comportamento mudou nesta
  etapa; trabalho na branch `dev`, sem tocar na `main` nem na VPS.

### Adicionado — branch dev e regras de desenvolvimento (25/12/2026)

- Etapa 0 do plano aprovado pela Suelen: branch `dev` criada a
  partir da `main` atual como sala de testes; a `main` segue sendo
  produção e é a única que o vigia da VPS aplica.
- Regras novas registradas em `AGENTS.md` e `docs/REGRAS.md`:
  separação backend/frontend, orientações gerais de
  desenvolvimento, apresentação de cada módulo antes de implementar
  (arquivos, tabelas, impacto e teste), etapas pequenas e
  verificáveis, testes unitários e de integração após cada
  implementação, documentação na mesma rodada, nada concluído sem
  teste real, estudo em `docs/estudo/` separado da principal e
  comentários de código um arquivo por vez sem alterar lógica.
- Nenhum código, tabela ou comportamento mudou nesta etapa.

### Adicionado — vigia de atualização automática a partir do GitHub (25/12/2026)

- Pedido da Suelen: parar de baixar pacotes na mão a cada alteração.
  Como o agente não tem acesso de entrada à VPS, a própria VPS puxa:
  `vps/atualizar-do-github.sh` confere o repositório público a cada
  ciclo (sem token), compara o commit, copia o código por cima
  preservando `.env`/backups/volumes e roda o `./atualizar.sh`
  (pré-voo + backup). Trava de execução simultânea (`flock`), log e
  estado em `vps/.atualizacao-automatica/`, falha fechada sem
  derrubar serviços e commit só marcado após atualização verde.
- **Não atualiza dentro da janela de envio** (seg–sáb, 8h–18h,
  America/Recife); `--agora` força manualmente, `--verificar` só
  compara. Instalador `vps/instalar-atualizacao-automatica.sh`
  agenda a cada 15 minutos (systemd timer ou cron) e desliga com
  `--remover`. Roteiro em `docs/OPERACAO.md`.
- Testes em `painel/testes/falhas.js` com repositório git local:
  janela adia sem copiar, fora da janela aplica preservando `.env`
  e marcando o commit, mesmo commit não reaplica.

### Adicionado — ícone na aba do navegador do painel (25/12/2026)

- Pedido da Suelen: o painel ganhou favicon, reutilizando o ícone
  **CG** já existente do Sistema CardGraf (mesmas cores da logo
  CardGraf: rosa, amarelo e azul sobre preto), em
  `painel/web/favicon.svg`, `favicon-16.png` e `favicon-32.png`.
- `painel/web/index.html` liga os três formatos com versão na URL
  (`?v=20261225-favicon`) para o navegador trocar o ícone em cache;
  o `Dockerfile` do painel-web copia os arquivos para a imagem e o
  nginx continua servindo os estáticos com `Cache-Control: no-store`.
- Teste de regressão em `painel/testes/falhas.js` confere arquivo,
  ligação no HTML, cópia na imagem e cache. Para aplicar na VPS:
  atualizar o pacote e reconstruir só o painel-web
  (`./atualizar.sh`); se a aba antiga insistir sem ícone, fechar e
  reabrir a aba.

### Decisão — painel público com DuckDNS + Caddy (25/12/2026)

- Suelen aprovou publicar o painel com DuckDNS + Caddy (grátis, link
  fixo, sem domínio/cartão); Tunnel + Access fica para quando houver
  domínio próprio. Roteiro em `docs/PAINEL.md`: atualizar a VPS e
  rodar backup antes, ativar 2FA, criar subdomínio, `PAINEL_DOMINIO`
  e `PAINEL_COOKIE_SECURE=true` no `.env`, liberar só 80/443, subir
  com `compose.publico.yaml`, testar com dados móveis e caminho
  errado, rollback fechando as portas.

### Documentação — revisão no padrão do Sistema CardGraf (25/12/2026)

- Conferidos README de portfólio (stack e porquês), `AGENTS.md`,
  manual-índice, instalação local/VPS, arquitetura, banco de dados,
  regras, operação, testes unitários e de integração, guia do painel
  sem termos técnicos, manual de erros e Postman sem segredos.
- `docs/TESTES.md`: comando da suíte completa agora nomeia também a
  suíte de workflow. `docs/ERROS-E-CORRECOES.md`: introdução cobre
  20–22/12/2026, incluindo a execução completa das 15 lojas.
- Sanitização reconferida antes da publicação: sem segredo, IP da
  VPS, número temporário/de teste ou dado de loja.

### Corrigido — Path do webhook importado virava UUID e o painel recebia 404 (22/12/2026)

- **Sintoma:** workflow Published, mas **Executar agora** recusado com
  HTTP 404. **Causa:** na importação, o n8n trocou o Path do nó
  "Executar pelo painel" por um UUID aleatório; o painel chama
  `cardgraf-executar`. **Correção operacional:** corrigir o Path no nó
  e publicar de novo; roteiro de importação em
  `docs/INSTALACAO-VPS.md` passou a exigir essa conferência. Erro 12 em
  `docs/ERROS-E-CORRECOES.md`. Depois da correção, execução completa
  real: **15 lojas enviadas e marcadas** em 22/12/2026, validando o
  loop com pausa no nó Wait (erro 11).

### Corrigido — estreia parou após 1 loja: pausa dentro do Code estourava 60s (21/12/2026)

- **Sintoma (09:00):** execução agendada no modo Liberar 15 enviou 1
  loja e morreu com `Task execution timed out after 60 seconds` no nó
  "Buscar, enviar e marcar"; nada registrado no painel. **Causa:** a
  pausa de 60–120s entre envios era `setTimeout` dentro do Code, cuja
  task morre em 60s. **Correção:** 1 envio por volta do Code, pausa no
  nó Wait (IF + Wait em loop), estado da volta assinado, travas
  reconferidas a cada volta, registro por volta sem duplicar, teto de
  20 resultados/45s por volta e `executionTimeout` de 7200s — nos
  workflows da VPS e do notebook. Erro 11 em
  `docs/ERROS-E-CORRECOES.md`; testes novos em
  `painel/testes/workflow.js`. Para aplicar: reimportar o workflow na
  VPS e publicar; a loja já enviada não duplica (marcada + fila/limite
  global).

### Corrigido — alerta de agendamento na estreia era falso positivo (21/12/2026)

- **Sintoma (04:40):** ao ligar o agendamento de madrugada, chegou o
  e-mail "Execução agendada não rodou" porque não havia execução nas
  últimas 26h — horas antes do primeiro disparo das 9h. **Correção:**
  ligar grava `agendamentoAtivadoEm` e a saúde só cobra depois do
  primeiro disparo das 9h após ligar, nos dias da janela configurada,
  + margem de 2h para executar e registrar; depois, cobra o último
  disparo devido na janela (fora dos dias dela nenhum disparo é
  devido, sem falso alarme de fim de semana/janela curta).
  Agendamento legado sem a data ganha a graça da primeira
  conferência. Registrado em `docs/ERROS-E-CORRECOES.md` (erro 10),
  com testes de regressão em `painel/testes/falhas.js` e
  `painel/testes/unitarios.js`. Entra na VPS na próxima atualização;
  até lá, o e-mail da estreia pode ser ignorado.

### Corrigido — backup com sessão demorada não é falha (21/12/2026)

- **Sintoma (03:45):** `./backup.sh` criou o pacote criptografado com
  a sessão, mas marcou falha porque o WAHA não voltou a `WORKING` em
  90s (ficou `STARTING`); minutos depois a sessão estava `WORKING` no
  painel e o status continuava FALHOU. **Correção:** espera padrão de
  300s com conferências periódicas (`BACKUP_SESSAO_TIMEOUT_SEGUNDOS` /
  `BACKUP_SESSAO_INTERVALO_SEGUNDOS`), novo status
  `sucesso_com_aviso` (backup criado, sessão demorou) no script, no
  DTO e na saúde — sem alerta/e-mail de backup falhado — e leitura do
  painel resolvendo o aviso quando a sessão volta a `WORKING`. Pedir
  QR Code segue nomeado à parte. Testes de regressão em
  `painel/testes/falhas.js`.

### Adicionado — janela de envio configurável, sessão no painel e plano B (21/12/2026)

- **Janela de envio no painel** (pedido da Suelen às 03:00): dias da
  semana e horas de início/fim (Recife) configuráveis na aba Início,
  padrão seg–sáb 8h–18h preservado, validação e auditoria, valendo
  para prospecção, promoções e agendamento das 9h (cron do workflow
  virou diário, ignorado fora da janela). Workflow da VPS precisa
  ser reimportado; a reserva do painel já barra fora da janela.
- **Cartão Sessão do WhatsApp**: status, número, iniciar/parar
  (confirmação)/reiniciar/reconectar e QR Code exibido logada quando
  aguardando leitura, sem expor a chave do WAHA nem gravar o QR.
- **Plano B de reconexão**: sessão persiste no volume e entra só no
  backup criptografado (backup diário para/religa o WAHA às 03:30 e
  confere `WORKING`); `vps/restaurar-sessao-waha.sh` recupera após
  troca de VPS. Limite documentado: desvinculação/expiração real
  exige QR/código no celular. Regras 65–67.

### Corrigido — tag do WAHA inexistente, pré-voo no atualizar e 404 na raiz (21/12/2026)

- **Sintoma (02:41):** `./atualizar.sh` na VPS removeu o painel antigo
  e falhou porque a imagem fixada `devlikeapro/waha:2025.10.4` não
  existe (`not found`) — as tags versionadas do WAHA são
  `latest-AAAA.M.D`. Ela destravou ajustando o `.env` para
  `WAHA_IMAGE=devlikeapro/waha:latest`,
  `N8N_IMAGE=n8nio/n8n:stable` e
  `POSTGRES_IMAGE=postgres:16.4-alpine`, e a atualização concluiu com
  os 5 containers de pé. **Correção:** padrão corrigido para a tag
  real `devlikeapro/waha:latest-2026.11.1` no compose da VPS, no do
  notebook, no `.env.example` e no instalador do notebook (x86_64);
  demais tags fixadas conferidas e mantidas (`n8nio/n8n:1.123.104`,
  `postgres:16.4-alpine`, `nginx:1.27.3-alpine`, `node:22.14-alpine`,
  `caddy:2.8.4-alpine`, `cloudflare/cloudflared:2025.11.1`). Quem já
  roda outra versão não sofre upgrade surpresa: a orientação é travar
  `*_IMAGE` no `.env` na versão que já roda
  (`docker inspect cardgraf-waha --format '{{.Config.Image}}'`, idem
  n8n/banco) e só trocar de versão como decisão separada.
- **Pré-voo no `vps/atualizar.sh`:** antes de parar/remover qualquer
  coisa (e antes de subir o banco), o script guarda a referência de
  rollback, resolve as imagens com `docker compose config`,
  confere/baixa as imagens externas (waha, n8n, banco — já estando na
  máquina, não baixa de novo) e constrói `painel-api`/`painel-web`.
  Imagem inexistente ou build quebrado para ali, nomeando a imagem e
  a correção (ajustar `*_IMAGE` no `.env` para a versão que já roda),
  sem derrubar o que funciona. A remoção do `cardgraf-painel` antigo
  só acontece depois do pré-voo e do backup.
- **Sintoma (02:47):** após atualizar, `http://localhost:8080/`
  respondia **404 do nginx**. **Causa:** `painel/web/nginx.conf` usava
  `try_files $uri =404` sem `$uri/`, então a raiz nunca chegava ao
  `index.html` (o `/healthz` proxied para a API respondia, mascarando
  o problema). **Correção:** `try_files $uri $uri/ =404` (asset que
  não existe continua 404, sem fallback que esconda arquivo quebrado)
  e o `atualizar.sh` passou a esperar a **raiz `/` e o `/healthz`**.
- Testes com stub de Docker/curl em `painel/testes/falhas.js`: imagem
  inexistente para antes de remover `cardgraf-painel`, build quebrado
  idem, caminho feliz segue na ordem certa e pede a raiz; tags
  fixadas conferidas nos arquivos; semântica do `try_files` simulada
  contra os arquivos da tela (`/` → 200, asset ausente → 404, `/api/`
  proxia). Regex de sanitização do CI ajustada para não confundir a
  tag `latest-2026.11.1` com `latest` solto. Registrado em
  `docs/ERROS-E-CORRECOES.md` (erro 9), regra nova no `AGENTS.md` e
  docs de operação/instalação coerentes. **Nada urgente na VPS dela:**
  já está funcionando com os ajustes que ela fez; o pacote novo é
  para a próxima atualização (aí vale travar as `*_IMAGE` nas versões
  que já rodam, em vez de `latest`/`stable`).

### Adicionado — redefinir senha esquecida do painel (21/12/2026)

- Novo `vps/redefinir-senha-painel.sh` para quando a senha do painel
  for esquecida: pede a nova senha duas vezes sem aparecer (mínimo de
  10 caracteres), gera hash scrypt no formato atual
  `scrypt:salt:hash` sem `$`, faz backup do `.env` com permissão
  `600`, substitui somente `PAINEL_SENHA_HASH`, recria somente o
  `painel-api` e nunca imprime senha/hash. Senha curta/diferente,
  `.env` fora do formato esperado ou falha na recriação não deixam a
  troca pela metade (mantém ou restaura a configuração anterior). O
  2FA ativo continua ativo. Documentado em `docs/OPERACAO.md`,
  `docs/GUIA-PAINEL.md` e `docs/ERROS-E-CORRECOES.md`; testes com
  stub de Docker em `painel/testes/falhas.js`, sem tocar a VPS real.

### Adicionado — roteiro em fases de 21/12/2026 (02:03)

> Não confundir com as "fases de infra" abaixo (containers/2FA e
> acesso público): este é o roteiro novo pedido pela Suelen.

- **Fase 0:** `docs/FASE-0-CHECKLIST.md` (link no MANUAL/README) com o
  roteiro dela: atualizar a VPS e reimportar o workflow, conferir
  Saúde/Auditoria/2FA, alertas Brevo, backup automático + Drive,
  testar restauração, repetir o teste de fluxo, decidir a mensagem
  das lojas, publicar os repositórios e o acesso pelo celular — que
  **fica para depois** (decisão de 21/12/2026; Tunnel/Access só
  documentado). Envios reais/agendamento desligados até o ritual.
- **Fase 1 — limite global, opt-out, alertas, versões/rollback:**
  contador único de **15 envios/dia somando prospecção + promoções**
  no PostgreSQL por data de Recife (migration `004`, reserva
  atômica); painel mostra prospecção/promoções/total/restantes;
  workflow reserva pelo painel e promoções usam o mesmo contador;
  simulação/teste de fluxo não consomem, pulado/erro libera.
  **Opt-out central único** valendo para os dois canais, preservado em
  manutenção. **Alertas por e-mail via Brevo** (sessão caída,
  agendamento que não rodou, backup que falhou, encaminhamento
  pendente; anti-spam 1/hora/tipo; botão de teste logado; auditoria;
  chave só no `.env` da VPS; destinatário padrão
  `suelenfeijodesigner@gmail.com`, trocável com
  `ALERTA_EMAIL_DESTINO`); `backup.sh` grava `backup-status/status.json`
  e chama rota interna. **Versões fixas** das imagens (WAHA, n8n,
  PostgreSQL, nginx, node, caddy, cloudflared), `atualizar.sh`
  guardando a versão anterior e novo `vps/rollback.sh`. Backup
  externo decidido: **Google Drive dela via rclone**
  (`vps/instalar-backup-drive.sh`), pasta privada sem
  link/compartilhamento, pacote já criptografado, retenção local e no
  Drive, chave fora da VPS/repo/Drive.
- **Fase 2 — fila idempotente, CI e testes de falha:** fila no
  PostgreSQL (`pendente/enviando/aceito/marcado/falhou/incerto`),
  chave origem+loja/lista+telefone+data, transições validadas,
  reinício no meio virando `incerto` sem reenviar, resolução manual
  no Histórico; workflow da VPS e promoções usando a fila (painel
  decide, n8n executa). CI `.github/workflows/testes.yml` (suítes,
  JSON, sanitização; sem segredos/deploy) e nova suíte
  `painel/testes/falhas.js`. **Mudança de comportamento:** o teto
  deixou de ser separado por canal e reexecutar a mesma lista no
  mesmo dia não reenvia para quem já recebeu.
- **Fase 3 — medição:** funil enviadas → respostas → SAIR →
  protocolos → orçamentos → pedidos com taxas e marcação manual de
  orçamento/pedido por protocolo (auditoria); pausa automática por
  SAIR configurável com retomada manual; menu numerado opcional sem
  quebrar as 3 perguntas; `docs/INTEGRACAO-PEDIDOS.md` só com o
  desenho protocolo→lead, sem acoplar código.
- Documentação atualizada (README, MANUAL, ARQUITETURA, REGRAS
  55–64, OPERACAO, PAINEL, GUIA-PAINEL, BANCO-DE-DADOS com Mermaid da
  migration `004`, TESTES, Postman, AGENTS). Sem deploy, sem publicar
  no GitHub, sem ligar envios reais/agendamento. Validação na VPS e
  no aparelho dela continua pendente (Fase 0).

### Documentação

- **Fase 2 — documentação/padrão oficial e acesso público seguro
  (21/12/2026):** novo guia `docs/ACESSO-PUBLICO-SEGURO.md` com
  **Cloudflare Tunnel + Cloudflare Access como caminho recomendado**
  (conta/domínio dela, Access só com o e-mail dela criado antes do
  hostname, hostname público só para `painel-web:80`, HTTPS, nenhuma
  porta aberta, WAHA/n8n/banco nunca expostos; cliques dela guiados
  depois, token só no `.env`), mantendo subdomínio + Caddy e túnel
  SSH como alternativas. Serviço opcional pronto em
  `vps/compose.cloudflare.yaml` (sem segredo no repo, falha fechada
  sem `CLOUDFLARE_TUNNEL_TOKEN`). Diagrama de arquitetura atualizado
  em Mermaid + `docs/diagramas/arquitetura.png`. Padrão oficial e
  etapas em `docs/ARQUITETURA.md`, regras 51–54 em `docs/REGRAS.md` e
  regra correspondente no `AGENTS.md` (sem microsserviços exagerados,
  integração centralizada na API, sistema de pedidos sem acoplamento
  inventado). Documentação coerente revisada: README portfólio,
  MANUAL, INSTALACAO/INSTALACAO-VPS, OPERACAO (tabela completa de
  variáveis sem valores, backup/restore/teste e recuperação),
  PAINEL/GUIA-PAINEL (2FA, saúde, auditoria), BANCO-DE-DADOS
  (schemas/views da migration `003`, anexos em volume),
  ERROS-E-CORRECOES (armadilhas do Tunnel/Access), TESTES e Postman
  (grupo segurança/saúde/auditoria, login com 2FA). `.env.example`
  corrigido para `scrypt:salt:hash` e com `CLOUDFLARE_TUNNEL_TOKEN`
  vazio. Sem deploy, sem publicar GitHub, custo zero além da VPS.
  **Depende dela:** cliques na Cloudflare e teste no celular; na VPS,
  atualizar o pacote e só então ativar o Tunnel pelo guia.

### Adicionado

- **Fase 1 de código/infra (21/12/2026):** containers separados
  `painel-web` (nginx, só estáticos + proxy `/api`) e `painel-api`
  (regras/integrações, sem porta no host, apelido `painel` para
  webhook/workflow antigos), banco só na rede interna `dados`,
  WAHA/n8n independentes e atualização por `./atualizar.sh` com
  backup antes, sem derrubar a sessão (`atualizar-banco.sh` virou
  apelido). **2FA TOTP opcional** (lib própria, ativar/desativar com
  senha+código, 8 códigos de recuperação de uso único com hash, login
  só pede código se ativado). **Auditoria** (migration `003`): login,
  interruptores, modo, mensagem, anexo, listas, promoção, teste de
  fluxo, 2FA e alertas de saúde, visível no Histórico sem dado
  sensível. **Schemas lógicos** (`usuarios`/`contatos`/`conversas`/
  `protocolos`/`promocoes`/`anexos`/`auditoria`/`integracoes`) como
  views, sem mover tabelas (rollback seguro); **anexo em arquivo** no
  volume com metadados no banco e migração idempotente do base64.
  **Saúde** (`/api/saude` + cartão no Início: banco, WAHA, n8n,
  gestão, alertas registrados). **Backup** diário criptografado
  (banco + anexos, chave fora do repo, retenção 7/14 dias, destino
  rclone/scp opcional, timer systemd/cron, teste de restauração em
  banco temporário). Suíte verde: 48 unitários + 59 banco + 105 mocks
  = 212 conferências. **Depende de validação dela na VPS:** rodar
  `./atualizar.sh`, conferir Saúde/Auditoria, ativar o 2FA se quiser,
  `./instalar-backup-automatico.sh` + `./testar-restauracao.sh` e o
  link público (Caddy → painel-web). Sem deploy e sem zip nesta fase.

### Documentação

- **Diagrama ER do banco (21/12/2026):** novo `docs/BANCO-DE-DADOS.md`
  com diagrama Mermaid das 13 tabelas do PostgreSQL (conferido nas
  migrations `001`–`002` + `schema_migrations`), imagem em
  `docs/diagramas/banco-de-dados-er.png` e o papel de cada tabela em
  linguagem simples. Marcado o que é FK real (só
  `listas_promocao.anexo_id → anexos`) e o que é referência lógica
  (protocolo, `loja_id` externo, histórico de promoções, opt-out).
  Linkado do `docs/MANUAL.md` e da árvore do README. Sem dados reais,
  sem mudança de código.

### Removido

- **Opção visível de limpar banco (pedido da Suelen, 21/12/2026):**
  cartão “Área de perigo” retirado da aba Início e rota
  `POST /api/banco/limpar` removida da API (responde 404 mesmo logada),
  junto com DTO e método do serviço. A limpeza operacional ficou só
  como função interna de manutenção fora da tela/API, com backup
  antes, documentada em `docs/OPERACAO.md`; nenhum botão escondido.
  Testes atualizados para provar ausência na tela/`app.js`, rota 404 e
  dados intactos. Suíte completa verde: 43 unitários + 42 banco +
  87 mocks = 172 conferências. **Depende de validação dela:** atualizar
  o painel na
  VPS e conferir a aba Início no celular/computador.

### Adicionado

- **Imagem ou PDF junto da mensagem (pedido da Suelen, 21/12/2026):**
  na aba Mensagem, anexo opcional JPG/PNG/WebP ou PDF de até 5 MB,
  validado pelo conteúdo (assinatura do arquivo, não só extensão),
  com prévia, trocar e remover; guardado na tabela `anexos` do
  PostgreSQL (migration `002`), fora do repositório. Vai com o texto
  como legenda no teste de fluxo e no workflow da VPS
  (`sendImage`/`sendFile` do WAHA — reimportar o workflow depois de
  atualizar); anexo recusado não marca como enviado e registra o
  motivo. No notebook (sem painel) a mensagem continua só com texto.
- **Listas de promoção (pedido da Suelen, 21/12/2026):** aba
  Promoções com listas nomeadas (criar/editar/excluir), mensagem
  própria, números colados ou CSV simples deduplicados ignorando o
  nono dígito, anexo opcional da campanha e histórico número a número.
  Envio com todas as travas (interruptor de envios reais, pausa,
  horário comercial, sessão no número esperado, pausa 60–120s,
  `check-exists`, frase SAIR, parada no primeiro erro sério) e
  **limite de 15 envios por dia somando todas as listas**, contador
  por data de Recife na tela. Quem respondeu SAIR entra em opt-out
  permanente (tabela `optouts`, preservado na limpeza operacional interna) e
  nunca mais recebe; quem responde à promoção entra na resposta
  automática. Aviso anti-spam na tela: só contatos que autorizaram.
  Migration `002-anexos-e-promocoes.sql`; rotas novas no Postman.
  Suíte completa verde: 43 unitários + 42 banco + 97 mocks = 182
  conferências. **Depende de validação dela na VPS/celular:** atualizar
  o painel, reimportar o workflow, testar anexo no teste de fluxo e
  uma promoção pequena em horário comercial.

- **Limpar banco no painel:** botão atrás do login para zerar os dados
  operacionais e recomeçar do zero (ex.: depois dos testes de estreia).
  Exige **digitar `LIMPAR` e redigitar a senha** do painel; antes de
  apagar, grava **backup JSON automático no volume de dados**. Apaga
  contatos, históricos (respostas e execuções) e mensagens processadas
  e **reinicia a sequência de protocolo**; preserva configuração,
  sessões de login, estrutura/migrations e a sessão do WhatsApp, sem
  tocar no cadastro/status das lojas na gestão. Rota
  `POST /api/banco/limpar`, com teste no guarda-chuva de rotas e na
  suíte do banco (recusas sem confirmação/senha errada sem apagar
  nada). Suíte completa verde: 37 unitários + 34 banco + 77 mocks =
  148 conferências (`npm --prefix painel test`). **Depende de validação dela na VPS:** conferir o backup JSON
  no volume, que configuração/login/WhatsApp continuam e que o próximo
  protocolo volta a `CG-0001`, com dados de teste.

- **Envelope de erro da API:** toda resposta de erro sai como
  `{ erro, codigo, campo? }`, com `codigo` estável em pt-BR
  maiúsculas (`VALIDACAO`, `CONFIRMACAO_INVALIDA`, `NAO_AUTENTICADO`,
  `TOKEN_INVALIDO`, `SEM_PERMISSAO`, `SENHA_INCORRETA`,
  `ROTA_NAO_ENCONTRADA`, `CONFLITO`, `MUITAS_TENTATIVAS`,
  `SERVICO_EXTERNO_INDISPONIVEL`, `ERRO_INTERNO`...) e `campo` nomeando
  o campo na
  validação. Tabela completa no README; a tela mostra a mensagem com o
  campo, nunca só "algo deu errado".

### Alterado

- **Estrutura profissional `painel/api/` + `painel/web/`:** backend em
  `painel/api/` (`server.js` como fachada HTTP fina, `api/lib/` em
  camadas — DTOs, serviços, clientes WAHA/gestão/n8n, repositório e
  `api/lib/banco/`, regras puras — e `api/migrations/` SQL numeradas) e
  frontend estático em `painel/web/` (`index.html`, `app.js`,
  `style.css`), com testes em `painel/testes/`. Sem mudar
  comportamento nem telas além do limpar banco e do envelope de erro.
  **Depende de validação dela na VPS:** reconstruir só o painel
  (`docker compose up -d --build painel` na pasta `vps/`) e conferir
  login, as 4 abas e o resumo no celular e no computador.

### Documentado

- **Arquitetura profissional documentada por inteiro (padrão do Sistema
  de Pedidos):** novo `AGENTS.md` na raiz (mapa de pastas, camadas,
  regras invioláveis, comandos de teste e checklist de entrega);
  `README.md` reescrito estilo portfólio (problema, funcionalidades,
  arquitetura `api`/`web`, stack e porquês, API com envelope de erro,
  banco/migrations, segurança, testes, instalação, operação, decisões
  e trade-offs, limitações honestas, roteiro de estudo e
  reaproveitamento); `docs/MANUAL.md` virou o **índice** de toda a
  documentação; novos `docs/GUIA-PAINEL.md` (uso diário sem termos
  técnicos), `docs/OPERACAO.md` (ritual, backup/restauração, limpar
  banco, atualização e sessão caída), `docs/INSTALACAO.md` (índice
  notebook × VPS, sem quebrar os documentos existentes) e
  `docs/TESTES.md` (suítes, guarda-chuva de rotas e o que mock não
  prova); coleção **Postman** em `docs/postman/` (todas as rotas,
  ambientes local e VPS sem segredos, login guardando o cookie de
  sessão, `x-painel: 1` nos POST logados e webhook com exemplo `@lid`).
  `ARQUITETURA.md`, `REGRAS.md` (regras 46–48: limpar banco, rota nova
  completa e repositório público sanitizado), `PAINEL.md` e
  `ERROS-E-CORRECOES.md` revisados para coerência com `api`/`web`,
  limpar banco e envelope de erro, sem apagar histórico. Sanitização
  conferida por grep: sem IP, sem número temporário/de teste e sem
  segredos nos documentos (o número comercial público só onde já
  aparecia).


### Alterado

- **Banco de dados PostgreSQL no lugar do arquivo de estado (decisão
  da Suelen, 21/12/2026: "precisa ser adicionado banco de dados, não
  pode ficar em um arquivo"):** serviço `banco` (PostgreSQL 16) no
  compose da VPS, só na rede interna do Docker, sem porta pública,
  volume `banco_data`, healthcheck e painel esperando o banco
  saudável; senha gerada pelo instalador e guardada só no `.env`
  (`BANCO_SENHA`). **Migrations SQL numeradas** em
  `painel/migrations/` com tabela `schema_migrations`, aplicadas na
  subida, cada uma em transação — migration aplicada não se edita.
  Repositório novo (`lib/repositorio-banco.js` + `lib/banco/`) guarda
  configuração, contatos, respostas, execuções, mensagens processadas,
  sessões e sequência de protocolo em tabelas, com gravação
  transacional; a interface que os serviços usam não mudou e nenhuma
  tela mudou. **Importação automática e idempotente do `estado.json`
  antigo** na primeira subida, com backup do arquivo no volume de
  dados, sem perder histórico nem sessões. Sem `DATABASE_URL` o painel
  não sobe e o erro nomeia a causa (nada de voltar para arquivo em
  silêncio). **Única dependência nova: driver `pg`** — justificativa em
  `docs/ARQUITETURA.md` (protocolo/SCRAM não se escreve na mão;
  `node:sqlite` é arquivo e foi descartado); `pg-mem` só nos testes.
  Atualização da VPS já instalada sem derrubar WAHA/n8n:
  `vps/atualizar-banco.sh`; backup/restauração em
  `vps/backup-banco.sh` e `vps/restaurar-banco.sh`. Suíte verde: 33
  unitários + 22 do banco (migrations, importação e idempotência
  contra PostgreSQL temporário) + 59 mocks. **Não provado neste
  ambiente:** PostgreSQL real no Docker da VPS (imagem, healthcheck,
  volume) — conferir na atualização dela com `docker compose ps` e
  logs. Regras 41/44/45 atualizadas em `docs/REGRAS.md`;
  ARQUITETURA, MANUAL, PAINEL, INSTALACAO-VPS e README atualizados.


### Alterado

- **Arquitetura rodada 2 — camadas, DTOs e migrations no padrão do
  Sistema de Pedidos (pedido da Suelen, 21/12/2026):** sem mudar
  comportamento nem telas e sem dependência nova. `painel/server.js`
  virou fachada fina (993 → ~280 linhas: rotas, login/sessão e tela);
  a aplicação mora em `lib/servico-painel.js` e
  `lib/servico-resposta-automatica.js`, as APIs externas em
  `lib/cliente-waha|gestao|n8n.js` (+ `lib/http-json.js` com timeout e
  erro nomeando o serviço). **DTOs** em `lib/dto.js` validam e convertem
  toda fronteira — login, comandos, aba Mensagem, execução do workflow,
  webhook do WAHA e respostas do WAHA/gestão — com erro nomeando o
  campo. **`estado.json` versionado** (`versaoSchema`) com migrations
  numeradas e idempotentes em `lib/repositorio-estado.js`, backup
  automático antes de migrar, migration aplicada não se edita, estado
  de versão maior nunca rebaixado e arquivo corrompido guardado em
  backup em vez de sobrescrito. **Configuração validada na subida**
  (`lib/configuracao.js`): variável faltando/inválida aparece no log
  pelo nome, sem valor de segredo, com falha fechada. Erros com causa
  nomeada (`lib/erros.js`) e log estruturado `[componente] mensagem`
  (`lib/log.js`). Regras de arquitetura 39–44 em `docs/REGRAS.md`;
  `docs/ARQUITETURA.md`, manual e README atualizados. Suíte verde:
  32 testes unitários (11 novos: DTO, configuração, migration de estado
  antigo com backup, idempotência, corrompido) + 59 conferências com
  mocks. Atualizar na VPS e reconstruir só o painel
  (`docker compose up -d --build painel`); na primeira subida o estado
  migra sozinho com backup no volume de dados.

### Alterado

- **Arquitetura e manutenção no padrão do Sistema de Pedidos (pedido da
  Suelen, 21/12/2026):** auditoria do código e primeira rodada de
  refatoração segura, sem mudar comportamento nem telas. As regras
  puras saíram do `painel/server.js` monolítico (1.108 → 993 linhas)
  para módulos testáveis em `painel/lib/`: `telefones.js` (regra única
  de telefone/`@lid`/nono dígito), `senha.js` (hash scrypt, mesma fonte
  para login e `gerar-hash.js`), `datas.js` (America/Recife),
  `textos.js` (textos padrão, `{nome}`, SAIR, aviso) e `conversa.js`
  (máquina de estados da resposta automática — decisão separada de
  efeito). Novos 21 testes unitários em `painel/testes/unitarios.js`
  (vários nascidos dos erros reais de 20/12/2026) somados aos 57 de
  mocks, todos verdes; `npm --prefix painel test` roda as duas
  suítes. Novo `docs/ARQUITETURA.md` com camadas, fluxo de dados
  (prospecção, webhook, resposta automática, encaminhamento), onde
  mexer para cada tipo de correção, exceções conhecidas (workflows do
  n8n repetem telefone/horário porque o Code node não importa módulos)
  e plano das próximas rodadas. Regras de arquitetura 30–38 em
  `docs/REGRAS.md`; README e manual atualizados. Atualizar na VPS e
  reconstruir só o painel (`docker compose up -d --build painel`) —
  o Dockerfile agora copia `lib/` junto.

### Documentado

- **Auditoria do manual de erros (pedido da Suelen, 21/12/2026):**
  `docs/ERROS-E-CORRECOES.md` conferido contra tudo que aconteceu na
  noite de 20/12/2026 e completado com os erros de operação que
  faltavam (containers antigos/portas ocupadas, túnel SSH com portas
  invertidas, primeiro acesso ao dashboard do WAHA, sessão `STARTING`,
  zip descompactado na pasta errada, confusão entre os três logins,
  encaminhamento não configurado na hora do teste e mensagem antiga
  ainda nas lojas), cada um com sintoma, causa, correção e lição, mais
  a lista do que ainda depende de validação dela.
  `docs/INSTALACAO-VPS.md` ganhou as portas locais alternativas do
  túnel e o primeiro acesso ao WAHA, coerentes com o manual de erros.

### Corrigido

- **Encaminhamento para o número da CardGraf falhava com HTTP 500 (erro
  real, VPS, 20/12/2026 23:59):** a resposta automática funcionou no
  teste, mas o aviso com protocolo não chegou ao WhatsApp da CardGraf —
  o log só dizia `WAHA recusou o envio (HTTP 500)`. O encaminhamento
  montava o destino como `telefone@c.us` direto, sem o `check-exists`
  que o "Testar fluxo" já usava. Agora todo envio por telefone sem
  chatId conhecido resolve o destino pelo `check-exists` (com e sem o
  nono dígito) e usa o `chatId` retornado; o corpo do erro do WAHA vai
  para o log do painel com segredos removidos e dígitos mascarados. Se
  o encaminhamento falhar mesmo assim, o aviso fica guardado, o
  histórico registra a falha e a aba Histórico oferece **"Reenviar
  encaminhamento"** (tela inicial avisa os pendentes). Atualizar na VPS
  e reconstruir só o painel (`docker compose up -d --build painel`);
  depois repetir o teste de fluxo — o aviso do teste anterior não é
  reenviado sozinho, porque ele foi gerado pela versão antiga.

- **Abas do painel fora da tela no notebook (erro real, 20/12/2026):**
  a barra inferior mostrava só Histórico e Mensagem no Firefox, mesmo
  com zoom reduzido. Centralização refeita sem `transform`
  (`margin-inline: auto`, `max-width: 560px`), colunas
  `minmax(0, 1fr)` e fonte adaptável — Início, Fila, Histórico e
  Mensagem sempre visíveis. Estáticos com `no-store` e versão na URL
  contra CSS antigo em cache. Atualizar na VPS e reconstruir só o
  painel (`docker compose up -d --build painel`).

- **Resposta automática muda para remetente `@lid` (erro real, VPS,
  20/12/2026):** no teste com celular de casa, a resposta chegou ao
  painel via webhook (HTTP 200 nos logs do WAHA), mas nada disparou —
  o WhatsApp agora identifica conversas diretas por `@lid` (identidade
  oculta), e o painel só aceitava `@c.us`, ignorando em silêncio.
  Correção: resolver o telefone real pelos campos alternativos do
  payload (`remoteJidAlt`/`senderPn`/`SenderAlt`) ou pela Lids API do
  WAHA (`GET /api/{session}/lids/{lid}`), casar pelo `@lid` guardado no
  envio do teste e responder para o mesmo identificador recebido.
  Grupos/canais/status/mensagem própria seguem ignorados, e toda
  mensagem ignorada agora é registrada no log do painel com o motivo e
  o remetente mascarado, sem o conteúdo. Atualizar na VPS e reconstruir
  só o painel (`docker compose up -d --build painel`); depois repetir o
  teste de fluxo — a resposta anterior não é reprocessada.

- **Painel em Restarting com EACCES na VPS (erro real, 20/12/2026):** os
  arquivos chegaram no zip com permissão restrita (660) e o usuário
  `node` do container não conseguia ler `/app/server.js`. O
  `painel/Dockerfile` agora copia com `COPY --chown=node:node` e roda
  `chmod -R a+rX /app`, independente da permissão de origem; arquivos do
  repo/zip legíveis (644/755). Atualizar na VPS e reconstruir só o painel
  (`docker compose up -d --build painel`).

- **Hash da senha do painel quebrado na VPS (erro real, 20/12/2026):** o
  formato `scrypt$salt$hash` no `.env` era interpretado pelo Docker Compose
  como variáveis ("variable is not set"), mutilando o hash e quebrando o
  login. Formato novo `scrypt:salt:hash` no instalador, em
  `painel/gerar-hash.js` e na verificação (que ainda lê o formato antigo).
  Novo `vps/corrigir-hash-painel.sh` converte a instalação existente sem
  redefinir a senha, com backup do `.env`, e recria o painel.

### Adicionado

- **Testar fluxo completo com celular de casa** (pedido da Suelen em
  20/12/2026): cartão "🧪 Testar fluxo completo" na tela inicial do
  painel — digita um número (DDD + número; nenhum número de teste gravado
  no código/repo), confirma com um toque vendo o número, e o painel envia
  a mensagem de prospecção para ele registrando o contato como
  `aguardando_resposta`. Ao responder, recebe o "aguarde um momento" com
  as 3 perguntas; ao mandar os detalhes, gera protocolo e encaminha para
  o número da CardGraf marcado como **🧪 TESTE do painel** — exatamente o
  fluxo real. Só atrás do login; exige sessão WAHA `WORKING` com número
  conferido e resposta automática ligada; confere WhatsApp do número de
  teste com/sem nono dígito; recusa o próprio número conectado. Não conta
  no limite de 15 nem nas enviadas hoje, não marca loja na gestão e
  funciona fora do horário comercial só nesse teste explícito. Histórico
  registra "teste iniciado". Testes com mocks: 46 conferências.

- **Resposta automática à prospecção** (pedido da Suelen em 20/12/2026):
  webhook do WAHA direto no painel (`POST /api/waha/webhook`, token interno;
  `vps/configurar-webhook-waha.sh` configura a sessão), máquina de estados
  por contato (aguardando resposta → aguardando detalhes → encaminhado),
  só para quem recebeu prospecção e ainda não foi atendido. Primeira
  resposta recebe o "aguarde um momento, os nossos atendentes já irão lhe
  responder" pedindo o pedido, de onde é (sem dizer que é para calcular
  entrega) e se já possui a arte pronta — texto editável no painel; loja
  marcada **Respondeu** no sistema de gestão. Com os detalhes, gera
  protocolo sequencial (`CG-0001`, …) e encaminha resposta + WhatsApp do
  cliente + protocolo para `ENCAMINHAMENTO_NUMERO` (configurável no `.env`
  ou no painel; o comercial público é só exemplo documentado). Anti-loop:
  próprio número, grupos, status e duplicadas ignorados; `SAIR` marca
  **Sem interesse** e encerra. Interruptor no painel, nasce desligado;
  histórico na aba Histórico. Se um dia a sessão for o próprio número da
  CardGraf, o encaminhamento para si mesmo é suprimido e a resposta fica
  só no painel (ou configure número alternativo). Testes com mocks:
  35 conferências.

### Alterado

- **Envio real automático, sem digitar `ENVIAR`** (decisão da Suelen em
  20/12/2026): o painel ganhou um **interruptor de envios reais
  ligado/desligado** na tela inicial, além de pausar/retomar e do
  agendamento. Nasce desligado (tudo em simulação); depois do ritual
  simulação → teste com 1 → 15 da instalação, ativado o interruptor o
  envio roda sozinho todo dia, sem confirmação digitada; desligar volta
  tudo para simulação na hora (a config interna entrega `simulacao: true`
  mesmo em teste com 1/liberar 15). Alternar modo e “executar agora” no
  painel e o `alternar-modo.sh` (notebook/VPS) também não pedem mais
  `ENVIAR`. Demais travas intactas: limite de 15, seg–sáb 8h–18h,
  agendamento às 9h, marcação só após o aceite do WAHA, `NUMERO_ESPERADO`
  e falha fechada em simulação sem painel. Testes do painel atualizados:
  22 conferências com mocks. Só a troca da mensagem de todas as lojas
  mantém confirmação digitada (`TROCAR`).

### Adicionado

- **Painel de gerenciamento completo** (`painel/`, Node puro sem
  dependências), decisão da Suelen em 20/12/2026: responsivo para celular
  e computador, acesso por **link público com login e HTTPS** (subdomínio
  gratuito + Caddy com certificado automático em `vps/compose.publico.yaml`,
  só na frente do painel; WAHA/n8n seguem só em `127.0.0.1`), sem Tailscale
  por enquanto — migração futura documentada em `docs/PAINEL.md`. Login com
  senha em hash scrypt, bloqueio após 5 tentativas, cookie de sessão seguro,
  status do WAHA/número, modo/pausa/agendamento, enviadas hoje, fila,
  histórico loja a loja, edição da mensagem com prévia e troca em todas as
  lojas com backup. O painel guarda a configuração viva; o workflow consulta
  antes de enviar (sem painel, vale o `.env` em simulação — falha fechada) e
  registra cada execução no histórico. “Executar agora” chama o webhook
  interno do workflow com token. Testado com mocks (22 conferências) e o
  código do workflow exercitado com mocks; falta rodar na VPS.
- Documentação completa no padrão do Sistema de Pedidos: `README.md`,
  `docs/MANUAL.md`, `docs/REGRAS.md`, `docs/INSTALACAO-NOTEBOOK.md`,
  `docs/INSTALACAO-VPS.md`, `docs/ERROS-E-CORRECOES.md` e este changelog.
- Estrutura de repositório com `notebook/`, `vps/`, `scripts/` e
  `.gitignore` bloqueando `.env*` (exceto `.env.example`), sessões do
  WhatsApp e backups.

### Alterado

- Sanitização para o GitHub: o número temporário da automação saiu de todos
  os arquivos. Os instaladores agora **perguntam** o número na instalação e
  gravam `NUMERO_ESPERADO` só no arquivo de ambiente local; os workflows não
  têm número embutido e, sem `NUMERO_ESPERADO`, não enviam nada.
- `scripts/trocar-mensagem-todas.py` unificado (versão da VPS, que lê
  `.env-cardgraf` ou `.env`) e procurando o arquivo de ambiente também nas
  pastas `notebook/` e `vps/` do repositório.

### Corrigido

- Aspa faltando na linha `WAHA_SESSION` do `notebook/instalar.sh` (havia uma
  aspa a mais na linha seguinte compensando).

## 2026-12-20 — VPS contratada

### Adicionado

- Pacote da VPS (`vps/`): compose com painéis só em `127.0.0.1`,
  `instalar-vps.sh` (Docker, firewall só com SSH, segredos gerados na VPS,
  login da gestão digitado lá), `alternar-modo.sh` e workflow com
  agendamento seg–sáb às 9h importando desativado.
- Decisão de fornecedor: EletricHost VPS 4 GB em São Paulo, Ubuntu 24.04,
  R$ 35,92/mês no Pix com cupom `VPS`, sem fidelidade — após confirmar que a
  Contabo é assinatura mensal recorrente em euro no cartão internacional.
  VPS contratada e ativa no mesmo dia; instalação em andamento.

## 2026-12-20 — Primeiro envio real (notebook)

### Adicionado

- Reserva de candidatas e tratamento de loja sem WhatsApp: pula, anota
  “Sem WhatsApp confirmado” com data, mantém o status e segue até completar
  o limite (teste de 1 junta até 15 candidatas; modo 15, até 85).
- Modo `teste1-agora` no notebook (1 envio real fora do horário, para teste
  pontual).
- `scripts/trocar-mensagem-todas.py`: troca a mensagem de todas as lojas
  pelo texto novo aprovado (assinatura Suelen, Instagram @cardgrafsg), com
  backup local antes e conferência da primeira loja. Primeira execução real
  parou com HTTP 403 no login; troca ainda pendente.

### Corrigido

- Trava de número comparando sem o nono dígito dos dois lados (o WhatsApp
  guarda alguns números brasileiros sem ele) e `check-exists` testando com e
  sem o nono dígito.
- `URLSearchParams is not defined`: query string montada na mão com
  `encodeURIComponent`.
- `access to env vars denied`: `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` com o
  container recriado, via adaptação dos containers antigos.
- `process is not defined`: variáveis lidas com `$env` no Code node.

### Confirmado em teste real

- Simulação: 15 lojas selecionadas, nada enviado nem marcado.
- Teste com limite 1: enviou e marcou, após pular número sem WhatsApp.

## 2026-12-20 — Automação criada (notebook)

### Adicionado

- Workflow de prospecção: busca lojas “Não contatado” com WhatsApp no sistema
  de gestão, envia até 15 mensagens com pausa de 60–120s, só marca
  “Mensagem enviada” depois que o WAHA aceita, para no primeiro erro sério e
  devolve `ENVIADO_MAS_NAO_MARCADO` se a marcação falhar.
- Travas: simulação por padrão, horário seg–sáb 8h–18h (Recife), número
  conectado conferido contra `NUMERO_ESPERADO`, opção “responda SAIR”.
- Instalador do notebook (Docker, `.env` com segredos gerados localmente,
  painéis só em `127.0.0.1`) e `adaptar-containers-antigos.sh` para quem já
  tinha WAHA/n8n rodando, preservando volume, imagem e sessão.
- `alternar-modo.sh` (simulação / teste1 / quinze) com confirmação `ENVIAR`
  para modo real.
