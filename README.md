# CardGraf SG — Automação de prospecção no WhatsApp (n8n + WAHA + painel)

Automação que apresenta a **CardGraf SG**
([@cardgrafsg](https://instagram.com/cardgrafsg), gráfica online de
Recife/PE) para lojas cadastradas no sistema de gestão da prospecção,
marca cada loja como **"Mensagem enviada"** depois que o envio é aceito
e conduz a primeira resposta da loja até gerar um protocolo e
encaminhar o pedido para o WhatsApp da gráfica — tudo comandado por um
**painel web responsivo** (Node + PostgreSQL) com login próprio, do
celular ou de qualquer computador.

- **Até 15 envios por dia**, de segunda a sábado, em horário comercial
  (8h–18h, America/Recife), com pausa de 60–120 segundos entre
  mensagens e agendamento às 9h na VPS.
- Só contata loja com status **"Não contatado"**, WhatsApp utilizável e
  mensagem cadastrada. Loja já contatada nunca entra na fila.
- Número sem WhatsApp é **pulado e anotado** no cadastro; o lote segue
  para a próxima loja até completar o limite do dia.
- Nasce em **modo simulação**: lista quem receberia, sem enviar nem
  marcar nada. Envio real é **automático, sem confirmação digitada**
  (decisão da dona em 20/12/2026): quem liga/desliga é o **interruptor
  de envios reais do painel**; desligado, tudo volta para simulação. A
  ativação inicial passa pelo ritual simulação → teste com 1 → 15.
- **Resposta automática** com máquina de estados, protocolo sequencial
  (`CG-0001`, …) e encaminhamento com reenvio em caso de falha.

> **Aviso importante:** o WAHA não é a API oficial do WhatsApp.
> Prospecção para quem nunca falou com a gráfica pode gerar denúncia de
> spam e bloqueio do número, mesmo com limite diário e pausas. Por isso
> existem as travas de [`docs/REGRAS.md`](docs/REGRAS.md) e o ritual de
> teste de [`docs/OPERACAO.md`](docs/OPERACAO.md). Use por sua conta e
> risco.

## Demonstração / onde roda

Não há link público de demonstração neste repositório de propósito: o
painel de produção é privado da gráfica (login + HTTPS, endereço fora
do Git) e WAHA/n8n nunca são expostos. O que roda onde:

| Ambiente | Pasta | Uso |
|---|---|---|
| Notebook (Linux Mint) | [`notebook/`](notebook/) | Teste e uso manual, com o notebook ligado (WAHA + n8n) |
| VPS (Ubuntu 24.04) | [`vps/`](vps/) | Produção 24h: WAHA + n8n + painel + PostgreSQL, agendamento diário às 9h dentro da janela de envio configurável |

Nos dois, WAHA e n8n escutam **só em `127.0.0.1`** — nunca ficam abertos
para a rede ou para a internet. Na VPS, só o painel ganha caminho
público: o recomendado é **Cloudflare Tunnel + Cloudflare Access**
(só o e-mail da dona passa, nenhuma porta aberta na VPS — guia em
[`docs/ACESSO-PUBLICO-SEGURO.md`](docs/ACESSO-PUBLICO-SEGURO.md)),
mantendo como alternativas o subdomínio + Caddy com certificado
automático e o túnel SSH. WAHA, n8n e o banco continuam acessíveis
apenas por túnel SSH ou pela rede interna do Docker. Detalhes em
[`docs/PAINEL.md`](docs/PAINEL.md) e
[`docs/INSTALACAO.md`](docs/INSTALACAO.md).

## O problema de negócio

A CardGraf vende produtos gráficos (sacolas, cartões, banners,
adesivos, tags, brindes) para lojas da região. Prospectar na mão —
abrir o cadastro, conferir o número, mandar a apresentação, anotar quem
foi contatado, responder quem volta — consome o tempo de quem também
atende, orça e produz, e é fácil perder o fio: loja contatada duas
vezes, resposta sem retorno, status desatualizado.

Esta automação resolve o trecho repetitivo sem tirar o humano da
conversa:

1. **Envio disciplinado:** até 15 lojas novas por dia útil, em horário
   comercial, com pausas e opção "responda SAIR" — ritmo de gente, não
   de disparo em massa.
2. **Cadastro sempre certo:** a loja só é marcada depois que o envio é
   aceito; número sem WhatsApp é anotado e pulado; quem responde vira
   "Respondeu", quem pede para sair vira "Sem interesse".
3. **Primeira resposta sem espera:** quem responde recebe na hora o
   "aguarde um momento" pedindo o pedido, de onde é e se já tem a arte
   pronta; com os detalhes, o sistema gera protocolo e encaminha tudo
   para o WhatsApp da gráfica. Daí em diante, atende humano.
4. **Comando de um lugar só:** modo, pausa, agendamento, fila,
   histórico, mensagem e interruptores num painel pensado para o
   celular, sem abrir n8n, WAHA ou terminal no dia a dia.

## Funcionalidades

### Prospecção (workflow n8n)

- Busca lojas "Não contatado" com WhatsApp no sistema de gestão,
  juntando uma **reserva de candidatas** maior que o limite (teste de 1
  junta até 15; modo 15 junta até 85), para o lote completar o limite
  mesmo pulando números inválidos.
- Confere se a sessão do WAHA está `WORKING` e conectada no número
  esperado (`NUMERO_ESPERADO`, comparando sem o nono dígito — o
  WhatsApp guarda alguns números brasileiros sem ele). Número
  diferente ou ausente = nada enviado (falha fechada).
- Para cada candidata, verifica se o número tem WhatsApp testando com e
  sem o nono dígito. Sem WhatsApp: anota "Sem WhatsApp confirmado" com
  a data, mantém o status e segue. Com WhatsApp: envia a mensagem
  cadastrada da loja (ou a padrão do painel, com `{nome}`) acrescida da
  opção "responda SAIR", e **só então** marca "Mensagem enviada".
- Para no primeiro erro sério de envio. Se enviar e a marcação falhar,
  devolve `ENVIADO_MAS_NAO_MARCADO` e para, para não duplicar mensagem
  — o painel alerta até a marcação manual.

### Simulação e interruptores

- **Modos:** simulação (só lista), teste com 1 e liberado (15).
- **Interruptor de envios reais:** desligado, qualquer modo roda em
  simulação; ligado (depois do ritual), o envio é automático todo dia,
  sem confirmação digitada.
- **Pausar/retomar** e **agendamento** seg–sáb às 9h, ligáveis no
  painel. "Executar agora" dispara o workflow na hora.
- Sem painel no ar, valem as variáveis do `.env`, que o instalador
  deixa em simulação — sem painel, nada é enviado. Envio real sem
  painel é recusado: sem reserva no limite global/fila, nada sai.

### Resposta automática, protocolo e encaminhamento

- Webhook do WAHA direto no painel, com máquina de estados por contato:
  `aguardando_resposta` → `aguardando_detalhes` → `encaminhado`.
  Só entra quem recebeu prospecção de verdade e ainda não foi atendido.
- Primeira resposta recebe o "aguarde um momento, os nossos atendentes
  já irão lhe responder" com as 3 perguntas (qual é o pedido, de onde
  é, se já possui a arte pronta — texto editável no painel); a loja é
  marcada **Respondeu** na gestão.
- Resposta com os detalhes gera **protocolo sequencial** (`CG-0001`, …)
  e encaminha resposta + WhatsApp do cliente + protocolo para o número
  configurado da CardGraf, resolvendo o destino pelo `check-exists` do
  WAHA (nunca montando `telefone@c.us` na mão). Se o envio falhar, o
  aviso fica guardado e o Histórico oferece **"Reenviar
  encaminhamento"**.
- Anti-loop: próprio número, grupos, canais, status e mensagens
  duplicadas são ignorados (com motivo no log); `SAIR` marca **Sem
  interesse** e encerra. Remetente identificado por `@lid` (identidade
  oculta do WhatsApp) é resolvido para o telefone real. Interruptor
  próprio no painel, nasce desligado.

### Teste de fluxo completo

Cartão "🧪 Testar fluxo completo" na tela inicial: digita um número
(DDD + número — nenhum número de teste fica gravado no código nem no
repositório), confirma vendo o número, e o painel envia a prospecção
para ele registrando o contato como `aguardando_resposta`. A resposta
segue o fluxo real inteiro, com o encaminhamento marcado como teste.
Não conta no limite de 15, não marca loja e funciona fora do horário
comercial só nesse teste explícito, atrás do login.

### Imagem ou PDF junto da mensagem

Na aba Mensagem, um anexo opcional — imagem JPG/PNG/WebP ou PDF de até
**5 MB**, validado pelo conteúdo do arquivo (não só pela extensão) e
guardado no banco, fora do repositório — vai junto da mensagem de
prospecção, com o texto como legenda: no teste de fluxo e nos envios do
workflow da VPS (`sendImage`/`sendFile` do WAHA; reimporte o workflow
depois de atualizar). Se o WAHA recusar o anexo, nada é marcado como
enviado e o motivo fica registrado. Prévia da imagem, trocar e remover
na própria aba.

### Listas de promoção

Aba **Promoções**: listas nomeadas com mensagem própria, números
colados (um por linha) ou importados de CSV simples (`nome;telefone`),
deduplicados ignorando o nono dígito, com anexo opcional da campanha.
O envio respeita todas as travas: interruptor de envios reais, pausa,
janela de envio configurada no painel (padrão seg–sáb 8h–18h, Recife), sessão no número esperado,
pausa de 60–120s entre envios, `check-exists` com/sem nono dígito,
frase SAIR e parada no primeiro erro sério. **Limite GLOBAL de 15
envios por dia: prospecção + promoções somadas** (contador único no
PostgreSQL por data de Recife, reserva atômica; pulado/erro não
consome), com a tela mostrando prospecção, promoções, total e
restantes, e histórico número a número. Reexecutar a mesma lista no
mesmo dia não reenvia para quem já recebeu (fila idempotente). Quem
respondeu **SAIR nunca mais recebe** (opt-out permanente, preservado
até na limpeza do banco). Quem recebe promoção e responde entra na
resposta automática igual à prospecção. A tela avisa: só contatos que
autorizaram — denúncia de spam pode bloquear o número.

### Painel responsivo

Cinco abas (Início, Fila, Histórico, Mensagem, Promoções), celular primeiro e
grade larga no computador: status do WhatsApp e número conferido,
modo/pausa/agendamento, enviadas hoje, última execução, fila com
motivo de quem ficou fora, histórico loja a loja e das respostas,
edição da mensagem padrão com prévia, troca da mensagem em todas as
lojas (digitando `TROCAR`, com backup automático) e alertas em
destaque quando algo impede o envio. No Início também moram o cartão
**Saúde dos serviços** (banco, WAHA, n8n e gestão, com alertas) e o
cartão **Segurança — 2FA opcional**; no Histórico, a **auditoria
recente** (login, interruptores, 2FA e alertas, sem dado sensível).
Guia sem termos técnicos em [`docs/GUIA-PAINEL.md`](docs/GUIA-PAINEL.md).

### Sem botão de limpar banco

Por decisão da Suelen em 21/12/2026, o painel **não tem opção visível
para apagar/limpar o banco** — nem cartão na tela, nem rota na API
(`POST /api/banco/limpar` foi removida e responde 404). A limpeza dos
dados operacionais ficou só como manutenção interna fora da tela/API,
documentada em [`docs/OPERACAO.md`](docs/OPERACAO.md#limpeza-operacional-de-manutenção-fora-do-painel),
sempre com backup antes. No dia a dia, backup e restauração são os
scripts `vps/backup-banco.sh` e `vps/restaurar-banco.sh`.

## Arquitetura

Camadas separadas no padrão oficial do projeto (mesmo espírito do
Sistema de Pedidos CardGraf, sem microsserviços exagerados): decisão
separada de efeito, DTO validando toda fronteira, banco de dados com
migrations numeradas, erro com causa nomeada, integração centralizada
na API e sistema de gestão sem acoplamento inventado (só leitura de
fila e marcação de status pela API dele). Mapa completo, etapas de
evolução e o diagrama em Mermaid em
[`docs/ARQUITETURA.md`](docs/ARQUITETURA.md); instruções para agentes
em [`AGENTS.md`](AGENTS.md).

![Diagrama de arquitetura da automação](docs/diagramas/arquitetura.png)

Containers na VPS: `painel-web` (nginx, tela + proxy `/api`, única
porta com caminho público), `painel-api` (Node, regras/integrações,
sem porta no host), `banco` (PostgreSQL só na rede interna `dados`),
`waha` e `n8n` independentes — e o `cloudflared` opcional do acesso
público recomendado.

### Pastas do painel: `api/` e `web/`

```
painel/
├── api/                  # backend (Node)
│   ├── server.js         # fachada HTTP fina: rotas, login/sessão, estáticos
│   ├── lib/
│   │   ├── dto.js        # validação/conversão nas fronteiras
│   │   ├── servico-painel.js             # resumo, fila, comandos
│   │   ├── servico-resposta-automatica.js# conversa, protocolo, encaminhamento
│   │   ├── cliente-waha.js               # WAHA (sessão, check-exists, envio, lids)
│   │   ├── cliente-gestao.js             # sistema de gestão (lojas/status)
│   │   ├── cliente-n8n.js                # "executar agora" (webhook interno)
│   │   ├── http-json.js                  # HTTP com timeout e erro nomeando o serviço
│   │   ├── repositorio-banco.js          # interface de estado usada pelos serviços
│   │   ├── banco/        # conexão, migrations e repositório PostgreSQL
│   │   ├── configuracao.js               # ambiente validado na subida
│   │   ├── erros.js      # envelope { erro, codigo, campo? }
│   │   ├── log.js        # [componente] mensagem, sem segredo
│   │   ├── telefones.js  # regra única: telefone/@lid/nono dígito
│   │   ├── senha.js      # hash scrypt e comparação segura
│   │   ├── datas.js      # America/Recife, horário comercial, agendamento
│   │   ├── textos.js     # textos padrão, {nome}, SAIR, aviso
│   │   └── conversa.js   # máquina de estados da resposta automática
│   ├── migrations/       # migrations SQL numeradas do PostgreSQL
│   ├── gerar-hash.js     # gera o hash da senha do painel (mesma fonte do login)
│   └── Dockerfile
├── web/                  # frontend estático (sem build)
│   ├── index.html
│   ├── js/               # módulos por aba (comum, inicio, fila,
│   │                     # historico, mensagem, promocoes,
│   │                     # seguranca, navegacao)
│   └── style.css
└── testes/               # unitarios.js + banco.js + mock-e-teste.js
```

O workflow do n8n obedece ao painel: antes de enviar, consulta a
configuração interna (modo, pausa, interruptor, limite, mensagem
padrão) e, ao terminar, registra a execução no histórico. As mensagens
recebidas chegam pelo webhook do WAHA direto no painel, sem workflow
novo. Exceção assumida: os workflows repetem a regra de
telefone/horário dentro do Code node, porque o sandbox do n8n não
importa módulos deste repositório.

## Stack e porquês

| Peça | Escolha | Por quê |
|---|---|---|
| Automação | n8n (Docker) | Workflow visual que a dona já usa; agendamento, webhook e código no mesmo lugar, sem servidor próprio para o lote. |
| WhatsApp | WAHA (Docker) | Ponte HTTP para o WhatsApp sem custo de API oficial; risco de bloqueio assumido e mitigado com travas (ver Limitações). |
| Painel (backend) | Node ≥ 18, `node:http` puro | Leve para a VPS de 4 GB ao lado de WAHA/n8n; sem framework, a fachada fica fina e auditável. |
| Painel (frontend) | HTML/CSS/JS estático, sem build | Uma tela, quatro abas; nada para compilar, cache controlado com `no-store`. |
| Banco de dados | PostgreSQL 16 (Docker, só rede interna) | Decisão da dona: estado que importa em banco de verdade, com transação e consulta SQL — não em arquivo JSON. |
| Driver do banco | `pg` (única dependência de produção) | O protocolo do PostgreSQL com SCRAM-SHA-256 não se escreve na mão; driver padrão, sem código nativo, fixado no lockfile. |
| Senha do painel | Hash scrypt (`scrypt:salt:hash`) | KDF forte da biblioteca padrão do Node; formato sem `$` porque o Compose interpreta `$` como variável (erro real registrado). |
| Acesso público | Cloudflare Tunnel + Access (recomendado); Caddy + subdomínio como alternativa | Tunnel disca para fora (nenhuma porta aberta), Access só deixa o e-mail da dona chegar ao login do painel; WAHA/n8n/banco nunca expostos. Guia em `docs/ACESSO-PUBLICO-SEGURO.md`; Tailscale documentado como migração futura. |
| VPS | Ubuntu 24.04, 4 GB, Pix mensal sem fidelidade | Produção 24h em horário comercial com o notebook desligado; custo e saída em `docs/INSTALACAO-VPS.md`. |
| Testes | Node puro (`node:assert`) + `pg-mem` (só dev) | Suíte sem framework, roda em segundos; banco testado contra PostgreSQL temporário em memória. |

## API do painel

Base: o endereço do painel (local: `http://localhost:8080`; na VPS, o
link público com HTTPS ou o túnel SSH). Coleção pronta para importar em
[`docs/postman/`](docs/postman/).

### Autenticação

- **Tela/uso humano:** `POST /api/login` com `{ "usuario", "senha" }`
  devolve o cookie de sessão `painel_sessao` (`HttpOnly`,
  `SameSite=Lax`, 7 dias; `Secure` atrás de HTTPS). O servidor guarda
  só o hash do token. 5 senhas erradas do mesmo endereço bloqueiam o
  login por 15 minutos. `POST /api/logout` encerra a sessão.
- **2FA TOTP opcional:** ativado no cartão Segurança do painel, o
  login passa a pedir também `codigo` (aplicativo autenticador ou
  código de recuperação de uso único). Sem código, a resposta é
  `2FA_NECESSARIO`; código errado, `2FA_CODIGO_INVALIDO`. Quem não
  ativar não é afetado. Ativar/desativar exige senha atual (+ código
  na confirmação/desativação); o segredo TOTP nunca volta para a tela
  depois da ativação.
- **Proteção CSRF:** toda rota `POST` logada exige o cabeçalho
  `x-painel: 1` (a tela manda; formulário de outro site, não).
- **Chamadas internas do workflow** (`/api/interno/*`): cabeçalho
  `x-painel-token` com o token interno do `.env`, só pela rede do
  Docker.
- **Webhook do WAHA** (`POST /api/waha/webhook`): cabeçalho
  `x-webhook-token`, só pela rede interna.

### Envelope de erro

Toda resposta de erro tem o mesmo formato, com código estável em pt-BR
para a tela e para testes — a mensagem é para a pessoa, o código é
para o programa:

```json
{ "erro": "Campo \"telefone\" é obrigatório.", "codigo": "VALIDACAO", "campo": "telefone" }
```

Os códigos são em pt-BR maiúsculas, estáveis para a tela e para os
testes distinguirem o motivo sem depender do texto da mensagem:

| HTTP | `codigo` | Quando |
|---|---|---|
| 400 | `VALIDACAO` | Campo de entrada errado ou corpo que não é JSON válido (vem `campo` nomeando qual) |
| 400 | `CONFIRMACAO_INVALIDA` | Confirmação digitada errada (`TROCAR`), com `campo: "confirmacao"` |
| 401 | `CREDENCIAIS_INVALIDAS` | Usuário ou senha incorretos no login |
| 401 | `2FA_NECESSARIO` | 2FA ativo e login sem o código (vem `requer2fa: true`) |
| 401 | `2FA_CODIGO_INVALIDO` | Código 2FA/de recuperação incorreto |
| 409 | `2FA_JA_ATIVO` / `2FA_INATIVO` / `2FA_SEM_PENDENCIA` | Ativar já ativo, desativar inativo ou confirmar sem ativação em andamento |
| 401 | `NAO_AUTENTICADO` | Sessão expirada ou ausente |
| 401 | `TOKEN_INVALIDO` | Token interno ou do webhook inválido/ausente |
| 403 | `SEM_PERMISSAO` | `POST` logado sem o cabeçalho `x-painel: 1` |
| 404 | `ROTA_NAO_ENCONTRADA` | Rota ou ação desconhecida |
| 409 | `CONFLITO` | Estado impede a ação (ex.: pausado, sessão caída, resposta automática desligada no teste) |
| 413 | `CORPO_MUITO_GRANDE` | Corpo acima do limite aceito |
| 429 | `MUITAS_TENTATIVAS` | Login bloqueado temporariamente |
| 502 | `SERVICO_EXTERNO_INDISPONIVEL` | WAHA, gestão ou n8n recusaram/não responderam (causa nomeada) |
| 503 | `PAINEL_SEM_SENHA` | Painel sem senha configurada (login desativado) |
| 503 | `SERVICO_INDISPONIVEL` | Serviço essencial indisponível |
| 500 | `BACKUP_FALHOU` | Backup de manutenção não pôde ser salvo (nada é apagado) |
| 500 | `ERRO_INTERNO` | Falha inesperada (detalhe só no log, sem segredo) |

### Rotas

Logadas (cookie de sessão; `POST` também com `x-painel: 1`):

| Método e rota | O que faz |
|---|---|
| `POST /api/login` / `POST /api/logout` | Entrar (cookie de sessão; `codigo` se o 2FA estiver ativo) / sair |
| `GET /api/seguranca` | Estado do 2FA (ativo? códigos de recuperação restantes) — nunca o segredo |
| `POST /api/seguranca/2fa/iniciar` · `/confirmar` · `/desativar` | Ativar (senha → segredo/URI uma vez → código) e desativar o 2FA |
| `GET /api/saude` | Saúde de banco, WAHA, n8n e gestão + alertas em linguagem simples |
| `GET /api/auditoria` | Últimos eventos de auditoria (login, interruptores, 2FA, alertas), sem dado sensível |
| `GET /healthz` | Saúde mínima para healthcheck do Docker (sem login, sem detalhe) |
| `GET /api/resumo` | WhatsApp, configuração, horário, enviadas hoje, última execução, resposta automática, pendências |
| `GET /api/fila` | Próximas lojas da fila e ignoradas com motivo |
| `GET /api/historico` | Execuções, respostas e encaminhamentos pendentes |
| `GET`/`POST /api/resposta-automatica` | Ler/salvar texto da resposta automática e número de encaminhamento |
| `GET`/`POST /api/mensagem` | Ler/salvar a mensagem padrão da prospecção |
| `POST /api/mensagem/aplicar-todas` | Gravar a mensagem padrão em todas as lojas (`{ "confirmacao": "TROCAR" }`, backup antes) |
| `POST /api/mensagem/anexo` · `/anexo/remover` | Salvar/remover imagem ou PDF (até 5 MB, base64) junto da mensagem |
| `GET /api/mensagem/anexo/conteudo` | Conteúdo do anexo para a prévia (só logado) |
| `GET`/`POST /api/promocoes` | Listas, limite do dia e histórico / criar lista |
| `POST /api/promocoes/:id` · `/:id/excluir` · `/:id/executar` | Editar, excluir e enviar a promoção (travas + limite de 15/dia) |
| `POST /api/acoes/pausar` · `/retomar` | Pausar/retomar a automação |
| `POST /api/acoes/envios-reais` | Interruptor de envios reais (`{ "ativo": true/false }`) |
| `POST /api/acoes/agendamento` | Agendamento seg–sáb 9h (`{ "ativo": ... }`) |
| `POST /api/acoes/resposta-automatica` | Interruptor da resposta automática (`{ "ativo": ... }`) |
| `POST /api/acoes/modo` | Modo (`{ "modo": "simulacao" \| "teste1" \| "quinze" }`) |
| `POST /api/acoes/executar` | Executar o workflow agora |
| `POST /api/acoes/testar-fluxo` | Teste de fluxo (`{ "telefone": "DDD+número" }`) |
| `POST /api/acoes/reenviar-encaminhamento` | Reenviar aviso pendente (`{ "protocolo": "CG-0001" }`) |
| `GET /api/fila-envios` · `POST /api/fila-envios/:id/resolver` | Fila idempotente de envios + uso do dia / resolver item `incerto` sem reenviar |
| `GET /api/optouts` | Opt-out central (quem pediu SAIR, prospecção e promoções) |
| `GET /api/funil` · `POST /api/funil/:protocolo/marcar` | Funil enviadas→pedidos / marcar protocolo como `orcamento` ou `pedido` |
| `GET /api/alertas` · `POST /api/alertas/testar` | Estado dos alertas por e-mail (Brevo) / enviar e-mail de teste |
| `POST /api/configuracao-campanha` · `POST /api/campanha/retomar` | Menu numerado + pausa por SAIR / retomada manual da campanha |

Internas (token, rede do Docker):

| Método e rota | O que faz |
|---|---|
| `GET /api/interno/config` | Configuração que o workflow obedece (interruptor desligado força `simulacao: true`) |
| `POST /api/interno/execucao` | Registrar o resultado de uma execução no histórico (reconcilia com a fila) |
| `POST /api/interno/fila/reservar` · `/:id/transicao` | Reservar envio no limite global/fila e transicionar (`enviando`/`aceito`/`marcado`/`falhou`/`incerto`) |
| `GET /api/interno/optout?telefone=...` | Consultar opt-out central antes de enviar |
| `POST /api/interno/backup-status` | `backup.sh` sinaliza sucesso/falha do backup para alerta |
| `POST /api/waha/webhook` | Mensagem recebida no WhatsApp (resposta automática) |

Exemplos:

```bash
# Login (guarda o cookie em cookies.txt)
curl -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"usuario":"admin","senha":"SUA-SENHA-DO-PAINEL"}' \
  http://localhost:8080/api/login

# Resumo logado
curl -b cookies.txt http://localhost:8080/api/resumo

# Ligar o interruptor de envios reais (POST logado exige x-painel: 1)
curl -b cookies.txt -H 'Content-Type: application/json' -H 'x-painel: 1' \
  -d '{"ativo":true}' http://localhost:8080/api/acoes/envios-reais

```

Resposta típica de comando: `{ "ok": true, "aviso": "..." }` ou
`{ "ok": true, "config": { ... } }`. A coleção do Postman cobre todas
as rotas com corpos de exemplo sem dados reais.

## Banco de dados e migrations

O estado do painel mora no **PostgreSQL** (serviço `banco` do compose
da VPS, só na rede interna do Docker, sem porta publicada, volume
próprio e healthcheck; o painel espera o banco saudável e, sem
`DATABASE_URL`, não sobe — o erro nomeia a causa, nada de voltar para
arquivo em silêncio). A senha do banco é gerada pelo instalador e fica
só no `.env` da VPS.

Tabelas (migration `001`):

| Tabela | Guarda |
|---|---|
| `configuracao` | Configuração viva (modo, interruptores, mensagens, encaminhamento), uma linha por chave, valor JSONB |
| `contatos` | Contatos da resposta automática (estado, protocolo, `@lid`/chatId, aviso pendente) |
| `respostas` | Histórico das conversas conduzidas |
| `execucoes` | Histórico das execuções da prospecção, loja a loja (JSONB + colunas de resumo) |
| `mensagens_processadas` | Ids de mensagens do WAHA já tratados (anti-duplicação do webhook) |
| `sessoes` | Sessões de login do painel (só o hash do token) |
| `sequencias` | Sequências nomeadas (próximo protocolo `CG-0001`, …) |
| `importacoes` | Controle de importações únicas (idempotência) |
| `schema_migrations` | Migrations já aplicadas |
| `anexos` / `listas_promocao` / `promocoes_historico` / `optouts` | Anexo da mensagem (metadados; arquivo no volume), listas e histórico de promoção, quem pediu SAIR (migration `002`/`003`) |
| `auditoria` | Quem fez o quê no painel (migration `003`), sem senha/código/conteúdo |

Schemas lógicos (`usuarios`, `contatos`, `conversas`, `protocolos`,
`promocoes`, `anexos`, `auditoria`, `integracoes`) organizam a
leitura por assunto como **views** sobre as tabelas — sem mover dado
nem quebrar rollback. Anexo guarda metadados no banco
(`caminho_arquivo`, `sha256`) e o arquivo no volume de dados.
Diagrama ER completo em [`docs/BANCO-DE-DADOS.md`](docs/BANCO-DE-DADOS.md).

**Migrations SQL numeradas** em `painel/api/migrations/`
(`NNN-descricao.sql`), aplicadas na subida do painel, cada uma numa
transação. **Migration aplicada não se edita** — mudança de schema é
migration nova, com número seguinte e teste, igual ao banco do Sistema
de Pedidos. Subir de novo com o banco já migrado não muda nada
(idempotente); interruptor que falta nasce desligado e o próximo
protocolo nunca repete um já emitido. A gravação do estado é
transacional e em fila: ou entra o retrato inteiro, ou não entra nada.

Histórico: o painel nasceu com arquivo de estado (`estado.json`); por
decisão da dona em 21/12/2026 virou banco de verdade, com importação
automática e idempotente do arquivo antigo na primeira subida (backup
do arquivo no volume). Depois disso o arquivo não é lido nem escrito.

## Segurança

- **Login próprio** com senha guardada só como **hash scrypt**
  (`scrypt:salt:hash`) no `.env` da VPS, definida no instalador e
  digitada só lá. Sem hash configurado, o login nasce desativado.
- **Cookie de sessão** `HttpOnly` + `SameSite=Lax` (7 dias), `Secure`
  atrás de HTTPS público; o banco guarda só o hash do token.
- **Bloqueio de login:** 5 senhas erradas do mesmo endereço bloqueiam
  por 15 minutos.
- **CSRF:** `POST` logado exige o cabeçalho próprio `x-painel: 1`.
- **Tokens internos** separados para o workflow (`x-painel-token`) e
  para o webhook do WAHA (`x-webhook-token`), comparados de forma
  segura e nunca enviados ao navegador. Nenhuma chave (WAHA, gestão,
  banco) chega à tela.
- **Portas fechadas:** WAHA, n8n, painel e PostgreSQL só em
  `127.0.0.1`/rede interna. No acesso recomendado (Cloudflare Tunnel
  + Access) nenhuma porta nova abre e só o e-mail da dona chega ao
  login; na alternativa Caddy, o firewall libera 80/443 só para o
  proxy HTTPS na frente do `painel-web`.
- **2FA TOTP opcional e auditoria:** segundo fator no login do painel
  (códigos de recuperação de uso único com hash) e registro de quem
  fez o quê (login, interruptores, modo, mensagem, 2FA, alertas de
  saúde), sem senha, código ou conteúdo de mensagem.
- **Confirmação digitada só onde destrói ou reescreve cadastro:**
  `TROCAR` (mensagem de todas as lojas) e `RESTAURAR` (restaurar
  backup). Limpar o banco não é ação do painel: sem botão nem rota.
  Envio real não pede confirmação digitada por decisão da dona — quem
  comanda é o interruptor, atrás do login e das travas.
- **Log sem segredo e sem conteúdo de mensagem:** motivo + remetente
  mascarado; corpo de erro de API externa resumido sem chave nem
  telefone inteiro.
- **Risco honesto do WAHA:** não é a API oficial do WhatsApp.
  Prospecção pode gerar denúncia e bloqueio do número — inclusive, no
  futuro, do número comercial divulgado. Limite diário, pausas,
  horário comercial, opção SAIR e ritual de teste reduzem, não
  eliminam, esse risco. QR Code nunca é compartilhado.

Nenhum segredo mora neste repositório: senhas e chaves são geradas na
máquina onde a automação roda e ficam só no `.env` local (permissão
`600`, bloqueado pelo `.gitignore`). Sessões do WhatsApp e backups
também ficam fora.

## Testes e qualidade

Quatro suítes, sem framework, rodando em segundos — detalhe em
[`docs/TESTES.md`](docs/TESTES.md):

```bash
npm --prefix painel test            # suíte completa: unitários + banco + falhas + mocks
node painel/testes/unitarios.js     # regras puras, DTOs, configuração
node painel/testes/banco.js         # migrations/repositório (PostgreSQL temporário)
node painel/testes/falhas.js        # reinício, WAHA recusando, concorrência, opt-out, alertas, scripts
node painel/testes/mock-e-teste.js  # painel inteiro com mocks de WAHA/gestão/n8n
```

- **Unitários:** telefone/nono dígito/`@lid`, hash de senha, horário de
  Recife, textos, máquina de estados, anexo validado por conteúdo,
  números de promoção deduplicados e limite diário, DTO nomeando o campo errado,
  configuração validada sem vazar segredo — vários nascidos dos erros
  reais de 20/12/2026.
- **Banco:** migrations aplicadas e idempotentes, tabelas criadas,
  importação do estado antigo sem duplicar, sequência de protocolo e
  sessões preservadas.
- **Mocks (guarda-chuva de rotas):** sobe o painel de verdade com WAHA,
  gestão e n8n falsos e exercita login, resumo, fila, comandos,
  histórico, mensagem, resposta automática completa (inclusive `@lid`,
  `SAIR`, falha e reenvio de encaminhamento), teste de fluxo, rotas
  internas com token e webhook — rota nova entra aqui.
- **Erro corrigido ganha teste** que reproduz o erro real e entrada em
  [`docs/ERROS-E-CORRECOES.md`](docs/ERROS-E-CORRECOES.md). Mock não
  prova a VPS real: o que depende do servidor/celular dela fica
  marcado como pendente de validação, nunca dado como pronto.

## Instalação

Resumo — passo a passo em [`docs/INSTALACAO.md`](docs/INSTALACAO.md)
(índice), [`docs/INSTALACAO-NOTEBOOK.md`](docs/INSTALACAO-NOTEBOOK.md)
e [`docs/INSTALACAO-VPS.md`](docs/INSTALACAO-VPS.md).

**Notebook (teste/uso manual):** `cd notebook && ./instalar.sh` —
instala o Docker se faltar, pergunta número e login da gestão, gera as
chaves localmente, sobe WAHA + n8n em simulação só em `127.0.0.1`.
Quem já tinha WAHA/n8n rodando usa `adaptar-containers-antigos.sh`, que
preserva volume, imagem e sessão sem apagar nada. Depois: conectar a
sessão `default` pelo QR Code, importar o workflow e seguir o ritual.

**VPS (produção 24h):** levar `vps/`, `painel/` e `scripts/` para o
servidor e rodar `vps/instalar-vps.sh` lá dentro — fecha o firewall
(só SSH), pergunta número, login da gestão e senha do painel (vira hash
scrypt), gera os segredos na VPS e sobe WAHA + n8n + painel +
PostgreSQL em simulação. Depois: túnel SSH para os painéis, QR Code,
importar o workflow e ligar o Active, webhook da resposta automática
(`vps/configurar-webhook-waha.sh`), acesso público do painel
(recomendado: Cloudflare Tunnel + Access, ver
[`docs/ACESSO-PUBLICO-SEGURO.md`](docs/ACESSO-PUBLICO-SEGURO.md)) e o ritual
simulação → teste com 1 → 15 pelo painel.

## Operação, backup e restauração

Dia a dia sem termos técnicos: [`docs/GUIA-PAINEL.md`](docs/GUIA-PAINEL.md).
Operação completa: [`docs/OPERACAO.md`](docs/OPERACAO.md) — modos e
ritual, rotina na VPS, trocar mensagem/número, atualizar sem derrubar
WAHA/n8n, o que fazer se a sessão do WhatsApp cair, e:

- **Backup automático criptografado:** `vps/backup.sh` gera
  `backups/cardgraf-backup-<data>.tar.gz.enc` (banco + anexos do
  volume, AES-256 com a chave da dona fora do repositório, permissão
  `600`, retenção configurável e destino externo opcional).
  `vps/instalar-backup-automatico.sh` cria a chave e agenda o diário;
  `vps/testar-restauracao.sh` prova o backup em banco temporário, sem
  tocar na produção. Guardar fora da VPS, em local privado — nunca no
  GitHub. (`backup-banco.sh` é apelido compatível.)
- **Restauração:** `vps/restaurar-banco.sh backups/<arquivo>.tar.gz.enc`
  pede digitar `RESTAURAR`, faz backup de segurança do estado atual,
  para só `painel-api`/`painel-web`, restaura banco e anexos e sobe
  de novo (formato antigo `.sql.gz` ainda restaura).
- **Limpeza operacional:** só manutenção interna fora do painel, com
  backup antes (ver Funcionalidades e `docs/OPERACAO.md`).
- Nada crítico vive só na VPS: lojas e status estão no sistema de
  gestão, e este repositório reinstala tudo em outra máquina.

## Decisões e trade-offs

| Decisão | Alternativa descartada | Trade-off |
|---|---|---|
| WAHA (não-oficial) em vez da API oficial do WhatsApp | API oficial paga, com modelo de mensagem aprovado | Custo zero e liberdade de texto, em troca de risco real de bloqueio do número — mitigado com limite, pausas, horário e SAIR. |
| Envio real automático com interruptor, sem digitar `ENVIAR` | Confirmação digitada a cada execução | Rotina sem atrito depois do ritual de estreia; a proteção passa a ser login + interruptor + travas, não a digitação. |
| Painel próprio (Node + PostgreSQL) | Operar só por n8n/WAHA/terminal | Uma tela só, do celular; em troca, mais uma peça para manter — por isso camadas, testes e documentação no padrão profissional. |
| PostgreSQL com migrations SQL | Arquivo JSON de estado / SQLite embutido | Transação, consulta SQL e padrão igual ao Sistema de Pedidos; custo: um serviço a mais no compose e o driver `pg`. |
| Node puro, uma dependência | Framework web + ORM | Leve e auditável numa VPS de 4 GB; rotas e SQL escritos à mão, com DTO e testes cobrindo as fronteiras. |
| Acesso público por Cloudflare Tunnel + Access | Caddy + subdomínio (portas 80/443 abertas) / só túnel SSH | Nenhuma porta aberta na VPS e só o e-mail da dona chega ao login do painel (+ 2FA opcional); em troca, depende da conta/domínio Cloudflare dela. Caddy e túnel SSH ficam como alternativas; Tailscale, migração futura. |
| VPS mensal no Pix, sem fidelidade | Notebook ligado / plano anual / provedor em euro no cartão | Roda em horário comercial com o notebook desligado; custo mensal pequeno e saída sem multa, com backup fora da VPS. |
| Workflow obedece ao painel; sem painel, simulação | Configuração só no `.env` do n8n | Comando ao vivo sem recriar container; se o painel cair, falha fechada em simulação em vez de enviar com configuração velha. |
| Reserva de candidatas maior que o limite | Pegar só 15 lojas por execução | O lote completa os 15 mesmo pulando números sem WhatsApp; em troca, mais consultas à gestão por execução. |
| Sem botão/rota de limpar banco no painel (decisão de 21/12/2026) | Botão destrutivo na tela inicial | Nada destrutivo visível no uso diário; limpeza operacional só como manutenção deliberada fora da tela/API, com backup antes. |

## Limitações honestas

- **WAHA não é oficial:** o número pode ser bloqueado por denúncia,
  mesmo seguindo todas as travas. Não há garantia de entrega nem de
  permanência da sessão.
- **Um número, uma sessão:** o mesmo WhatsApp não fica conectado no
  notebook e na VPS ao mesmo tempo; trocar de máquina exige desconectar
  de um lado e ler o QR Code do outro.
- **Depende do sistema de gestão:** cadastro e status das lojas vivem
  lá; loja contatada manualmente sem atualizar o status continua "Não
  contatado" e pode ser selecionada — conferir a simulação antes de
  envio real.
- **Resposta automática é só a primeira conversa:** ela pede os
  detalhes e encaminha com protocolo; orçamento, negociação e
  fechamento são humanos. Quem nunca recebeu prospecção não recebe
  resposta automática.
- **Sem avisos push:** falha aparece no painel ao abrir (e no log), não
  chega notificação no celular.
- **Validação na VPS é dela:** testes com mocks provam a lógica; sessão
  real, QR Code, link público e envio de verdade só se confirmam no
  servidor e no aparelho dela. O estado do que falta validar fica em
  `docs/ERROS-E-CORRECOES.md` e no `CHANGELOG.md`.
- **Escala:** pensado para uma gráfica, um número e até 15 envios/dia.
  Mais números ou clientes pedem desenho novo (cada sessão do WAHA
  consome algumas centenas de MB).

## Roteiro de estudo a partir do projeto

Para aprender desenvolvimento com um sistema real e pequeno:

1. **HTTP e API:** as rotas do painel, cookie de sessão, cabeçalhos de
   token, envelope de erro — exercite com a coleção em
   [`docs/postman/`](docs/postman/).
2. **Camadas e DTO:** siga uma requisição da tela (`painel/web/`) à
   fachada (`api/server.js`), ao DTO, ao serviço e ao cliente externo;
   veja onde cada decisão mora em `docs/ARQUITETURA.md`.
3. **Banco de dados e migrations:** leia `painel/api/migrations/`,
   rode `painel/testes/banco.js` e faça consultas SQL nas tabelas de
   histórico/protocolo.
4. **Regra pura e teste unitário:** `telefones.js` (nono dígito,
   `@lid`) e `conversa.js` (máquina de estados) com seus testes —
   inclusive como um erro real vira teste.
5. **Integração e webhook:** o workflow consulta o painel, o WAHA avisa
   o painel; anti-duplicação, token interno e falha fechada.
6. **Docker e operação:** compose, rede interna, volume, healthcheck,
   proxy HTTPS, backup/restauração e atualização sem derrubar o resto.
7. **Segurança prática:** hash scrypt, bloqueio de login, CSRF,
   sanitização de repositório público e o que nunca vai para o Git.

## Reaproveitamento para outros negócios

O desenho serve para qualquer negócio local que prospecta por WhatsApp
com disciplina: troque a fonte de contatos (hoje o sistema de gestão),
a mensagem padrão, os textos da resposta automática e o número de
encaminhamento. As travas (limite diário, horário comercial, pausa,
SAIR, simulação primeiro), o painel com interruptores, o protocolo e o
histórico permanecem. Antes de reaproveitar: consentimento e risco de
bloqueio são do novo negócio também — a API oficial do WhatsApp é o
caminho certo quando o volume ou a criticidade crescerem.

## Estrutura de pastas

```
.
├── AGENTS.md                 # instruções para agentes de código
├── README.md                 # este arquivo
├── CHANGELOG.md              # histórico de mudanças
├── .env.example              # modelo das variáveis (só placeholders)
├── painel/
│   ├── api/                  # backend: server.js, lib/ em camadas, migrations/
│   ├── web/                  # frontend estático: index.html, js/ por aba, style.css
│   └── testes/               # unitarios.js + banco.js + mock-e-teste.js
├── notebook/                 # compose, instaladores e workflow manual
├── vps/                      # compose (+ acesso público), instalador, backup/
│                             # restauração/atualização e workflow agendado
├── scripts/
│   └── trocar-mensagem-todas.py   # troca a mensagem de todas as lojas
└── docs/
    ├── MANUAL.md             # índice de toda a documentação
    ├── GUIA-PAINEL.md        # uso diário, sem termos técnicos
    ├── OPERACAO.md           # ritual, backup, manutenção, sessão caída
    ├── REGRAS.md             # regras e travas que não podem quebrar
    ├── ARQUITETURA.md        # camadas, fluxo de dados, onde mexer
    ├── BANCO-DE-DADOS.md     # diagrama ER das tabelas (Mermaid + imagem)
    ├── diagramas/            # arquitetura.png + banco-de-dados-er.png
    ├── ACESSO-PUBLICO-SEGURO.md # Tunnel + Access (recomendado) e alternativas
    ├── PAINEL.md             # painel: segurança, 2FA, saúde, auditoria, HTTPS
    ├── INSTALACAO.md         # índice de instalação (notebook × VPS)
    ├── INSTALACAO-NOTEBOOK.md
    ├── INSTALACAO-VPS.md
    ├── TESTES.md             # suítes e como rodar
    ├── ERROS-E-CORRECOES.md  # erros reais e como foram corrigidos
    └── postman/              # coleção + ambientes da API (sem segredos)
```

## Documentação

Comece pelo índice: [`docs/MANUAL.md`](docs/MANUAL.md). Para mexer no
código, [`AGENTS.md`](AGENTS.md) primeiro.

## Custos

- Notebook: R$ 0 (só funciona com o notebook ligado e com internet).
- VPS 4 GB em São Paulo: **R$ 35,92/mês no Pix** com cupom de 20%
  recorrente, sem fidelidade — pagou o mês, roda; não pagou, desliga.
  Detalhes, alternativas avaliadas e saída em
  [`docs/INSTALACAO-VPS.md`](docs/INSTALACAO-VPS.md).
- Todo o resto (n8n, WAHA, PostgreSQL, `cloudflared`/Caddy e
  certificado) é gratuito e roda na mesma VPS. Cloudflare Tunnel +
  Access entram no plano gratuito para uma pessoa — conferir o total
  zero na tela de planos antes de ativar; domínio próprio, se ela
  ainda não tiver um na Cloudflare, é custo novo e decisão dela
  (sem domínio, vale a alternativa Caddy + subdomínio gratuito).

## Convenção de commits

Commits por tema, em português, com prefixos `feat:`, `fix:`, `docs:`,
`test:` e `chore:` — um tema por commit, descrevendo o que mudou em
cada parte, com documentação e `CHANGELOG.md` no mesmo conjunto. Erro
corrigido ganha teste e entrada em `docs/ERROS-E-CORRECOES.md`;
migration aplicada não se edita; dependência nova só com justificativa
e OK da dona. Regras completas em [`AGENTS.md`](AGENTS.md).

## Estado atual

- ✅ Simulação e teste real com limite 1 no notebook (enviou e marcou,
  pulando número sem WhatsApp).
- ✅ VPS contratada e projeto instalado; sessão do WhatsApp conectada
  (`WORKING`) e painel acessado pelo túnel SSH.
- ✅ Painel completo com resposta automática, teste de fluxo,
  encaminhamento com reenvio e banco PostgreSQL com migrations —
  testado com mocks; validação final na VPS é da dona (ver
  `CHANGELOG.md`).
- ⏳ Troca da mensagem de todas as lojas pelo texto novo aprovado
  (pelo painel ou script de dentro da VPS, com backup e ritual).
- ⏳ Acesso ao painel pelo celular **fica para depois** (decisão de
  21/12/2026): Tunnel + Access só documentado como opção futura em
  `docs/ACESSO-PUBLICO-SEGURO.md`, sem ativar agora. Roteiro completo
  de estreia em [`docs/FASE-0-CHECKLIST.md`](docs/FASE-0-CHECKLIST.md),
  com envios reais/agendamento desligados até o ritual final.
- ⏳ Troca futura para o número comercial divulgado da CardGraf,
  (81) 99624-3106, quando o celular desse número estiver em mãos para o
  QR Code — lembrando que, a partir daí, bloqueio atinge o contato
  público da gráfica.

### Fases 1/2/3 — limite global, fila, alertas e funil (21/12/2026)

- **Limite global de 15/dia** somando prospecção + promoções: contador
  único persistido no PostgreSQL por data de Recife (migration `004`),
  reserva atômica contra concorrência; painel mostra prospecção,
  promoções, total e restantes. Teste de fluxo e simulação não
  consomem; pulado/erro libera a reserva.
- **Opt-out central único:** SAIR em qualquer conversa grava na tabela
  única e bloqueia prospecção **e** promoções; preservado em
  limpeza/manutenção e visível no Histórico.
- **Fila idempotente** (`pendente → enviando → aceito → marcado`,
  `falhou`, `incerto`): chave origem+loja/lista+telefone+data;
  reinício no meio vira `incerto` sem reenviar; aceito mas não marcado
  vira `incerto` para resolução manual no painel. O painel decide as
  regras; o n8n executa reservando/transicionando pelos endpoints
  internos.
- **Alertas por e-mail (Brevo):** sessão caída, agendamento que não
  rodou, backup que falhou e encaminhamento pendente, no máx. 1/hora
  por tipo, com botão de teste logado e auditoria. Chave só no `.env`
  da VPS; destinatário padrão `suelenfeijodesigner@gmail.com`
  (configurável com `ALERTA_EMAIL_DESTINO`). Sem Brevo configurado, o
  alerta fica no painel/auditoria. `backup.sh` grava
  `backup-status/status.json` e chama a rota interna.
- **Versões fixas** das imagens (WAHA `latest-AAAA.M.D`, n8n,
  PostgreSQL, nginx, node, caddy, cloudflared) conferidas no registro,
  com rollback documentado e `vps/rollback.sh`; `atualizar.sh` guarda
  a referência da versão anterior e faz pré-voo (conferir/baixar
  imagens externas + construir o painel) **antes** de remover
  qualquer coisa — imagem inexistente para nomeando a correção, sem
  derrubar o que funciona. Backup
  externo decidido: **Google Drive dela via rclone**, pasta privada
  sem link/compartilhamento, pacote já criptografado, retenção local
  e no Drive (`vps/instalar-backup-drive.sh` guia o clique dela).
- **Funil** enviadas → respostas → SAIR → protocolos → orçamentos →
  pedidos com taxas; orçamento/pedido é marcação manual por protocolo
  (integração com o Sistema de Pedidos é só desenho em
  [`docs/INTEGRACAO-PEDIDOS.md`](docs/INTEGRACAO-PEDIDOS.md)).
- **Pausa automática** se SAIR passar do percentual configurável
  (com mínimo de envios), retomada manual; **menu numerado** opcional
  na resposta automática, sem quebrar as 3 perguntas quando desligado.
- **CI** em `.github/workflows/testes.yml`: suítes + JSON dos
  workflows/Postman + sanitização, em push/PR, sem segredos.

## Janela de envio, sessão no painel e plano B (21/12/2026)

Dias e horários de envio real são configuráveis no painel (padrão
seg–sáb, 8h–18h, America/Recife), valendo para prospecção, promoções
e o agendamento das 9h. O cartão "Sessão do WhatsApp" comanda
iniciar/parar/reiniciar/reconectar e mostra o QR Code logada quando
aguardando leitura. A sessão persiste no volume, entra só no backup
criptografado e pode ser restaurada após troca de VPS com
`vps/restaurar-sessao-waha.sh` — com o limite honesto de que
desvinculação/expiração real exige QR no celular (regras 65–67 em
[`docs/REGRAS.md`](docs/REGRAS.md), passo a passo em
[`docs/OPERACAO.md`](docs/OPERACAO.md)).
