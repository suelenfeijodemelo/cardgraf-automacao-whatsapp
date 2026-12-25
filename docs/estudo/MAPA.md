# Mapa de estudo — automação WhatsApp CardGraf

Este documento é para **aprender o projeto enquanto ele é desenvolvido**
(decisão da Suelen, 25/12/2026). Ele explica, em linguagem simples,
o que cada pasta faz, onde mexer para mudar cada funcionalidade, como
o frontend conversa com o backend, como o banco é organizado e o que
significam os termos usados no código.

Ele não substitui os documentos técnicos: o mapa oficial para agentes
é o [`AGENTS.md`](../../AGENTS.md), a arquitetura detalhada está em
[`../ARQUITETURA.md`](../ARQUITETURA.md) e o banco em
[`../BANCO-DE-DADOS.md`](../BANCO-DE-DADOS.md). Se este mapa e o código
divergirem, o código manda — e o mapa deve ser corrigido na mesma
rodada.

## A ideia em uma frase

A automação apresenta a CardGraf para lojas pelo WhatsApp: busca lojas
no sistema de gestão, envia a mensagem com travas de segurança, marca
quem recebeu, conduz a primeira resposta com protocolo e encaminha
para o número da CardGraf. O painel é a tela de comando; o n8n é quem
executa o lote; o WAHA é a ponte com o WhatsApp; o PostgreSQL guarda
o estado.

## O que cada pasta faz

```
cardgraf-automacao-whatsapp/
├── AGENTS.md          regras para agentes de IA e pessoas
├── README.md          visão geral do projeto (portfólio)
├── CHANGELOG.md       histórico de mudanças, da mais nova à antiga
├── .env.example       modelo das variáveis de ambiente (só exemplos)
├── painel/            o painel de comando (frontend + backend)
│   ├── web/           FRONTEND: a tela que abre no navegador
│   ├── api/           BACKEND: as regras e as conversas com fora
│   └── testes/        testes automatizados do painel
├── vps/               produção: containers, scripts e workflow
├── notebook/          uso manual no notebook (só WAHA + n8n)
├── scripts/           utilitários avulsos
└── docs/              documentação (este mapa fica em docs/estudo/)
```

### `painel/web/` — o frontend (a tela)

É o que a Suelen vê e toca. Arquivos estáticos, sem regra de negócio
e sem segredo:

- `index.html` — a estrutura da página: abas Início, Fila, Histórico,
  Mensagem e Promoções, cartões e botões.
- `js/` — o comportamento da tela, um módulo por aba: `comum.js`
  (base: API, avisos, confirmação), `inicio.js`, `fila.js`,
  `historico.js`, `mensagem.js`, `promocoes.js`, `seguranca.js`
  (2FA) e `navegacao.js` (abas e login, carrega por último).
- `style.css` — a aparência: cores, tamanhos, celular primeiro e
  grade larga no computador.
- `favicon.*` — o ícone CG da aba do navegador.
- `nginx.conf` + `Dockerfile` — o servidorzinho (nginx) que entrega a
  tela e repassa os pedidos `/api/` para o backend na rede interna.

Regra de ouro: **a tela só mostra e pede**. Quem decide é o backend.
Se a tela e o backend discordarem, o backend manda.

### `painel/api/` — o backend (as regras)

É o cérebro do painel. Roda em Node.js, num container próprio
(`painel-api`), sem porta pública: só o nginx da tela e os serviços
internos (n8n, WAHA) falam com ele.

- `server.js` — a **montagem**: cria os serviços, guarda
  login/sessão e despacha cada pedido para o controller certo.
  Ele traduz, não decide.
- `rotas/*.js` — os **controllers por área** (autenticação, painel,
  mensagem, promoções, sessão, interno, webhook): cada um recebe
  as rotas da sua área, confere a entrada pelo DTO e chama o
  serviço. Rota nova entra no controller da área dela.
- `lib/services/servico-*.js` — os **serviços**: onde a regra de aplicação
  mora (painel, envios, resposta automática, promoções, saúde,
  segurança, alertas, sessão do WhatsApp).
- `lib/clientes/cliente-*.js` — os **clientes externos**: como falar com cada
  sistema de fora (WAHA, n8n, sistema de gestão, Brevo para e-mail).
- `lib/dto/dto.js` — a **fronteira de validação**: tudo que entra ou sai
  passa por aqui e é conferido campo a campo.
- `lib/repositories/repositorio-banco.js` e `lib/repositories/banco/` — o **repositório**: o
  único lugar que fala SQL com o PostgreSQL.
- `lib/domain/telefones.js`, `datas.js`, `textos.js`, `conversa.js`,
  `anexos.js`, `promocoes.js`,
  `fila-envios.js` — **regras puras**: contas e decisões sem rede e
  sem banco, fáceis de testar sozinhas (telefone sem o nono dígito,
  janela de envio, máquina de estados da conversa etc.).
- `lib/seguranca/senha.js` e `totp.js` — senha com hash e código 2FA.
- `lib/http/erros.js`, `http-json.js`, `configuracao.js` e `lib/http/log.js` — erros com causa nomeada e registro
  do que aconteceu, sem segredo e sem conteúdo de mensagem.
- `migrations/` — a história da estrutura do banco, em arquivos SQL
  numerados.
- `gerar-hash.js` — utilitário para gerar o hash da senha do painel.

### `painel/testes/` — os testes

Cinco suítes, rodadas juntas com `npm --prefix painel test`:

- `unitarios.js` — regras puras e DTOs, sem rede.
- `workflow.js` — a estrutura dos workflows do n8n (pausa no nó Wait,
  nunca dentro do Code).
- `banco.js` — migrations e repositório num PostgreSQL temporário.
- `falhas.js` — o que acontece quando algo quebra: reinício, recusa,
  concorrência, opt-out, alertas, scripts.
- `mock-e-teste.js` — o painel inteiro conversando com WAHA, gestão e
  n8n **falsos** (mocks): integração ponta a ponta sem tocar nos
  serviços reais.

### `vps/` — produção

Tudo que roda no servidor 24h:

- `compose.yaml` — a receita dos containers: `painel-web`,
  `painel-api`, `banco` (PostgreSQL), `waha`, `n8n` e, no acesso
  público, o `caddy` do HTTPS. WAHA, n8n e banco **nunca** têm porta
  pública; só o painel ganha endereço.
- `workflow-cardgraf-prospeccao-vps.json` — o workflow do n8n que
  envia para as lojas (agendamento seg–sáb 9h + botão do painel).
- `instalar-vps.sh` — instalação do zero. `atualizar.sh` —
  atualização com pré-voo e backup antes de trocar qualquer coisa.
- `atualizar-do-github.sh` + `instalar-atualizacao-automatica.sh` — o
  **vigia**: a VPS confere a branch `main` no GitHub a cada 15
  minutos e se atualiza sozinha fora da janela de envio.
- `backup.sh` e companhia — backup diário criptografado, restauração
  e teste de restauração.
- `compose.publico.yaml` + `Caddyfile` — o link público com HTTPS
  (DuckDNS + Caddy). `compose.cloudflare.yaml` — a alternativa
  Cloudflare Tunnel + Access, preparada e não ativada.

### `notebook/` — uso manual

A versão de bancada: só WAHA + n8n, workflow manual
(`workflow-cardgraf-prospeccao.json`), instalador que respeita os
containers antigos da Suelen e o `alternar-modo.sh`
(simulação/teste1/quinze). Sem painel: as travas vêm do arquivo de
variáveis local, em simulação por padrão.

### `scripts/` e `docs/`

- `scripts/trocar-mensagem-todas.py` — utilitário para trocar a
  mensagem cadastrada de todas as lojas, com backup antes.
- `docs/` — um documento por assunto, indexados em
  [`../MANUAL.md`](../MANUAL.md). `docs/estudo/` é a prateleira de
  aprendizado, separada da versão principal.

## Onde alterar cada funcionalidade

| Quero mudar… | Mexo em… | E confiro… |
|---|---|---|
| Texto da mensagem das lojas | Painel, aba Mensagem (uso); padrão em `painel/api/lib/domain/textos.js` | Simulação antes de envio real |
| Texto da resposta automática | Painel, aba Mensagem; padrão em `textos.js` | Teste de fluxo com celular de casa |
| Janela de dias/horários de envio | Painel, aba Início; regra em `lib/domain/datas.js` | Espelhar no workflow da VPS |
| Limite de 15 envios/dia | `lib/domain/fila-envios.js` + `servico-envios.js` | Teste de limite global em `falhas.js` |
| Quem pode ser contatado | Workflow (`vps/` e `notebook/`) + `servico-painel.js` | Só "Não contatado", sem opt-out |
| Pausa entre envios | Nó Wait do workflow; valor vem do painel | Nunca pausa dentro do Code (erro 11) |
| Regra de telefone / nono dígito | `lib/domain/telefones.js` | Espelhar nos dois workflows |
| Conversa e protocolo | `lib/domain/conversa.js` + `servico-resposta-automatica.js` | Estados e encaminhamento |
| Promoções e listas | `servico-promocoes.js` + `lib/domain/promocoes.js` | Limite global e opt-out central |
| Login, senha, 2FA | `rotas/autenticacao.js` + `servico-seguranca.js` + `lib/seguranca/senha.js`/`totp.js` | Bloqueio de tentativas e auditoria |
| Aparência da tela | `painel/web/style.css` e `index.html` | Teste visual no celular dela |
| Comportamento de um botão | módulo da aba em `painel/web/js/` + rota em `painel/api/rotas/` | DTO em `lib/dto/dto.js` |
| Estrutura do banco | Migration nova em `painel/api/migrations/` | Nunca editar migration aplicada |
| Alertas por e-mail | `servico-alertas.js` + `cliente-brevo.js` | Anti-spam de 1 por hora |
| Backup | `vps/backup.sh` e scripts irmãos | Teste de restauração |
| Atualização automática | `vps/atualizar-do-github.sh` | Só branch `main`, fora da janela |
| Erro que já aconteceu | [`../ERROS-E-CORRECOES.md`](../ERROS-E-CORRECOES.md) | Sintoma, causa, correção, lição |

## Frontend × backend: quem faz o quê

```
Celular / computador da Suelen
        │  HTTPS (link público) ou túnel SSH
        ▼
   painel-web (nginx) ── entrega a tela (HTML/CSS/JS)
        │  repassa /api/* na rede interna do Docker
        ▼
   painel-api (Node) ── regras, login, serviços
        ├── PostgreSQL (estado, histórico, fila, auditoria)
        ├── WAHA (enviar/receber WhatsApp)
        ├── n8n (executar o lote de prospecção)
        ├── Sistema de gestão (lojas e status)
        └── Brevo (e-mail de alerta)
```

- O **frontend** roda no navegador: desenha, coleta toques e pede.
  Ele não guarda segredo, não decide regra e nunca fala direto com
  WAHA, n8n ou banco.
- O **backend** roda na VPS: confere quem está logado, valida cada
  pedido, aplica as travas, conversa com os sistemas de fora e grava
  no banco.
- A conversa entre os dois é sempre **pedido e resposta** em JSON:
  a tela pede `GET /api/resumo`, o backend responde com os números;
  a tela manda `POST /api/comando`, o backend executa ou recusa
  nomeando o motivo.

## Fluxo de comunicação, passo a passo

**Prospecção agendada (seg–sáb 9h):**

1. O n8n acorda pelo relógio e pergunta ao painel: pode enviar?
   (`GET /api/interno/config` — interruptores, janela, limite).
2. Busca lojas "Não contatado" no sistema de gestão.
3. Para cada loja, reserva vaga no limite do dia no painel
   (`POST /api/interno/fila/reservar`) — é isso que impede duplicar.
4. Confere se o número tem WhatsApp (com e sem o nono dígito) e
   envia pelo WAHA.
5. Só depois que o WAHA aceita, marca a loja como "Mensagem enviada"
   na gestão e registra a execução no painel.
6. Espera 60–120s no nó Wait e volta para a próxima loja. Uma por
   volta, até o limite de 15/dia somando promoções.

**Cliente respondeu:**

1. O WAHA avisa o painel pelo webhook (`POST /api/waha/webhook`).
2. Se quem respondeu recebeu prospecção de verdade, o painel manda a
   mensagem automática com as três perguntas.
3. Com os detalhes, gera protocolo (`CG-0001`, …) e encaminha para o
   número da CardGraf. A automação sai da conversa.
4. Se responder `SAIR`, grava opt-out central e nunca mais envia.

**Suelen no painel:** login com senha (+ código do 2FA se ativado) →
cookie de sessão → cada tela pede seus dados (`/api/resumo`,
`/api/fila`, `/api/historico`…) e cada botão manda seu comando.
Tudo que ela faz fica na auditoria.

## O banco de dados

PostgreSQL, 4 migrations, **17 tabelas**. Estado que importa mora no
banco, nunca em arquivo. Diagrama completo em
[`../BANCO-DE-DADOS.md`](../BANCO-DE-DADOS.md).

| Tabela | Guarda o quê |
|---|---|
| `configuracao` | Interruptores, janela, mensagens, textos — chave e valor |
| `contatos` | Quem recebeu prospecção: estado da conversa, protocolo, detalhes |
| `respostas` | Registro das respostas automáticas e encaminhamentos |
| `execucoes` | Cada rodada do workflow, loja a loja |
| `mensagens_processadas` | IDs já tratados do webhook (anti-duplicidade) |
| `sessoes` | Sessões de login do painel (só o hash do token) |
| `sequencias` | Contadores, como o número do próximo protocolo |
| `importacoes` | Registro de importações já feitas (idempotência) |
| `anexos` | Metadados da imagem/PDF da mensagem (arquivo fica em volume) |
| `listas_promocao` | Listas nomeadas de números para promoção |
| `promocoes_historico` | Resultado de cada envio de promoção |
| `optouts` | Quem pediu SAIR — bloqueia prospecção e promoções |
| `auditoria` | Quem fez o quê no painel, sem dado sensível |
| `limite_diario_envios` | Contador global de 15/dia por data |
| `fila_envios` | Fila idempotente: pendente/enviando/aceito/marcado/falhou/incerto |
| `alertas_enviados` | Anti-spam dos alertas (máximo 1 por hora por tipo) |
| `protocolos_resultado` | Funil: protocolo virou orçamento/pedido (marcação manual) |

Detalhes que importam: há **uma única chave estrangeira real**
(`listas_promocao.anexo_id → anexos`); o resto é referência lógica
pelo valor guardado, de propósito — histórico não pode travar
exclusão e a loja mora em outro sistema. A tabela
`schema_migrations` é criada pelo aplicador e registra quais
migrations já rodaram.

## Dicionário simples

- **API** — a "porta de atendimento" de um sistema: um conjunto de
  pedidos que ele aceita receber e responder. A API do painel é o
  que a tela, o n8n e o WAHA usam para falar com o backend.
- **Rota (endpoint)** — um endereço específico da API, com método:
  `GET /api/resumo` lê, `POST /api/login` age. Método + caminho =
  uma rota.
- **Frontend** — a parte que roda no navegador da pessoa: tela,
  botões, aparência. Aqui, `painel/web/`.
- **Backend** — a parte que roda no servidor: regras, banco,
  integrações. Aqui, `painel/api/`.
- **Service (serviço)** — o arquivo que organiza uma funcionalidade:
  recebe o pedido já validado, aplica as regras chamando repositório
  e clientes, e devolve o resultado. Ex.: `servico-promocoes.js`.
- **Repository (repositório)** — o único lugar que fala com o banco
  em SQL. O serviço pede "guarda este contato"; o repositório sabe
  como. Trocar o banco mexe aqui, não no resto.
- **DTO** — o "formulário conferido" da fronteira: todo dado que
  entra ou sai é validado e convertido num lugar só (`lib/dto/dto.js`).
  Campo errado vira erro nomeando o campo.
- **Migration** — um arquivo SQL numerado que muda a estrutura do
  banco (cria tabela, coluna…). Roda uma vez, na subida, e fica
  registrado. Migration aplicada **não se edita**: cria-se a próxima.
- **Token** — uma chave temporária que prova identidade sem repetir a
  senha. O painel guarda só o **hash** do token de sessão: nem o
  banco conhece o token de verdade.
- **Hash** — uma "impressão digital" de mão única: dá para conferir
  se a senha bate, mas não dá para voltar do hash para a senha.
  Senha do painel e códigos de recuperação moram assim.
- **Autenticação** — provar **quem você é** (login com senha, código
  do 2FA). **Autorização** — o que você **pode fazer** depois de
  entrar (só logada mexe nos interruptores; rotas internas exigem
  token próprio).
- **2FA / TOTP** — segunda etapa do login: um código de 6 dígitos que
  muda a cada 30 segundos, gerado por aplicativo no celular a partir
  de um segredo cadastrado uma vez.
- **Webhook** — o caminho inverso: em vez de perguntar, o sistema é
  **avisado**. O WAHA chama o painel quando chega mensagem; o painel
  chama o n8n quando a Suelen toca "Executar agora".
- **Workflow** — o fluxo desenhado no n8n: caixinhas ligadas em ordem
  (buscar lojas → enviar → esperar → marcar). O Code node é a
  caixinha de código JavaScript dentro dele.
- **Container** — uma "caixa" isolada rodando um programa com tudo que
  ele precisa (painel, banco, WAHA, n8n). O Docker Compose é a
  receita que sobe as caixas juntas e ligadas na rede interna.
- **Variável de ambiente (.env)** — configuração e segredo fora do
  código: senha, chave e número esperado vivem no `.env` da máquina,
  nunca no repositório. O `.env.example` é só o modelo com exemplos.
- **Teste unitário** — prova uma regra sozinha, sem rede nem banco:
  "telefone sem o nono dígito é o mesmo número?" Rápido e preciso.
- **Teste de integração** — prova as peças conversando: o painel
  inteiro com WAHA/gestão/n8n falsos, do login ao encaminhamento.
- **Mock** — um sistema falso que imita o de verdade para testar sem
  tocar no real. Nenhuma loja recebe mensagem num teste com mock.
- **Idempotente** — repetir a operação não duplica o efeito: executar
  a mesma lista duas vezes no mesmo dia não reenvia para quem já
  recebeu. É a fila de envios que garante isso.
- **Opt-out** — o "SAIR": quem pediu para não receber entra na tabela
  central e é bloqueado em prospecção e promoções, para sempre.
- **Branch** — uma linha de trabalho separada no Git. Aqui: `dev` é a
  sala de testes; `main` é produção, a única que o vigia da VPS
  aplica. **Commit** é cada mudança registrada, por tema, em
  português. **Promover** é levar a `dev` aprovada para a `main`.
- **Falha fechada** — na dúvida, não faz: sem painel, sem
  configuração ou com número divergente, nada é enviado. O erro
  seguro é parar, nunca enviar errado.

## Como estudar este projeto

1. Leia este mapa e o [`../GUIA-PAINEL.md`](../GUIA-PAINEL.md).
2. Abra uma funcionalidade na tabela "Onde alterar" e siga os
   arquivos na ordem: tela → rota → serviço → repositório/cliente.
3. Rode `npm --prefix painel test` e veja as suítes passarem; depois
   abra o teste da regra que você leu.
4. Comentários de estudo entram **um arquivo por vez**, sem mudar
   lógica (Etapa 5 do plano) — cada um vira uma lição curta.
