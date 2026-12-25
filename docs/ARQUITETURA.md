# Arquitetura e manutenção

Este documento existe para a automação ser fácil de corrigir daqui a
meses, seguindo os mesmos princípios do Sistema de Pedidos CardGraf:
camadas separadas, DTO validando as fronteiras, banco de dados
PostgreSQL com migrations SQL numeradas, módulos pequenos, regra de negócio isolada e testável,
erro corrigido ganha teste, erro com causa nomeada, regra única para
telefone/data, nenhum segredo no repositório e documentação atualizada
a cada mudança. As regras obrigatórias estão em
[`REGRAS.md`](REGRAS.md) (seção "Arquitetura e manutenção", regras
30–50); aqui está o mapa de onde cada coisa mora.

## Padrão oficial (o desenho que vale)

Este é o padrão oficial do projeto — o mesmo espírito do Sistema de
Pedidos CardGraf, sem exagero para o tamanho real (uma gráfica, um
número, até 15 envios/dia, VPS de 4 GB):

1. **Containers separados por responsabilidade, sem microsserviços
   exagerados:** `painel-web` (nginx, tela + proxy `/api`),
   `painel-api` (Node, regras e integrações), `banco` (PostgreSQL só
   na rede interna `dados`), `waha` e `n8n` independentes. Acesso
   público recomendado por `cloudflared` opcional
   ([`ACESSO-PUBLICO-SEGURO.md`](ACESSO-PUBLICO-SEGURO.md)); Caddy é a
   alternativa. Serviço novo só nasce com responsabilidade própria e
   decisão registrada — nada de fatiar a API em micro-peças.
2. **Integração centralizada na API:** quem fala com WAHA, n8n e
   sistema de gestão é o `painel-api`, pelos clientes
   (`cliente-waha/gestao/n8n.js`) com DTO na fronteira. A tela nunca
   chama serviço externo nem conhece chave; o workflow do n8n obedece
   a configuração interna da API e registra a execução nela; o
   webhook do WAHA entra na API. Exceção conhecida e documentada: o
   Code node do n8n repete a regra de telefone/horário porque o
   sandbox não importa módulos deste repositório.
3. **Sistema de pedidos/gestão sem acoplamento inventado:** lojas e
   status vivem no sistema de gestão (outro projeto, na Cloudflare).
   Esta automação só lê a fila e marca status pela API dele, com
   login próprio guardado no `.env`. Não há banco compartilhado, fila
   de eventos nem sincronização inventada entre os dois: se um dia
   houver integração maior, nasce como decisão nova, com DTO e teste.
4. **Etapas de evolução, nesta ordem:** (a) operação segura no
   notebook/VPS com simulação e ritual; (b) painel + banco como fonte
   de comando e histórico; (c) fase 1 de infra — containers
   separados, 2FA opcional, auditoria, schemas/views, anexos em
   volume, saúde e backup criptografado automático; (d) fase 2 —
   acesso público seguro (Tunnel + Access — **fica para depois**,
   decisão de 21/12/2026, só documentado), diagrama e documentação
   no padrão oficial; (e) fases 1/2/3 de 21/12/2026 — limite global,
   fila idempotente, opt-out central, alertas, CI, funil, pausa por
   SAIR e menu numerado, com o checklist da Fase 0 para a estreia;
   (f) só depois, com teste real dela, publicação no GitHub e
   material de estudos. Etapa nova não pula a validação
   da anterior no aparelho/servidor dela.
5. **Regras que sustentam o padrão:** decisão separada de efeito,
   DTO em toda fronteira, migration numerada que não se edita,
   dinheiro/estado que importa no banco, erro com causa nomeada no
   envelope único, configuração validada na subida, log/auditoria sem
   segredo, custo zero além da VPS e sanitização para repositório
   público. Detalhe executável em [`REGRAS.md`](REGRAS.md) e
   [`../AGENTS.md`](../AGENTS.md).

## Diagrama de arquitetura

![Diagrama de arquitetura da automação](diagramas/arquitetura.png)

```mermaid
flowchart LR
    U["Usuária<br/>celular / notebook"] -->|"HTTPS"| ACC["Cloudflare Access<br/>só o e-mail dela (OTP)"]
    ACC --> TUN["Cloudflare Tunnel<br/>cloudflared: conexão só de saída"]
    subgraph VPS["VPS (Docker) — portas só em 127.0.0.1 / rede interna"]
        WEB["painel-web<br/>nginx: tela + proxy /api"]
        API["painel-api<br/>Node: regras, DTOs, 2FA,<br/>auditoria, saúde"]
        DB[("PostgreSQL<br/>rede dados, schemas/views")]
        WAHA["WAHA<br/>sessão WhatsApp"]
        N8N["n8n<br/>workflow seg–sáb 9h"]
        WEB -->|"/api"| API
        API -->|"SQL"| DB
        API <-->|"webhook / config interna"| WAHA
        API <-->|"executar / registrar"| N8N
        N8N --> WAHA
    end
    TUN -->|"hostname → painel-web:80"| WEB
    API -->|"API HTTPS"| GESTAO["Sistema de gestão<br/>(Cloudflare)<br/>lojas e status"]
    N8N -->|"lê lojas, marca status"| GESTAO
    WAHA -->|"prospecção e resposta"| LOJAS["WhatsApp das lojas<br/>SAIR = opt-out"]
    API -.->|"backup criptografado<br/>+ logs/auditoria"| BKP["Backup e logs<br/>chave fora do repo"]
    GH["GitHub (futuro)<br/>só código sanitizado"] -.->|"deploy manual dela"| VPS
```

Só o `painel-web` ganha caminho público. WAHA, n8n, `painel-api`
direto e PostgreSQL **nunca** são expostos — nem pelo túnel, nem pelo
Caddy. Alternativas de acesso: subdomínio + Caddy
(`vps/compose.publico.yaml`) e túnel SSH para manutenção.

## Camadas

```
┌─────────────────────────────────────────────────────────────┐
│ Tela (painel/web/)                                       │
│ index.html + style.css + js/ (módulos por aba) — mostra e pede;         │
│ nenhuma regra de negócio nem segredo no navegador           │
├─────────────────────────────────────────────────────────────┤
│ Fachada HTTP (painel/api/server.js, ~280 linhas)                │
│ rotas, login/sessão, arquivos da tela. Traduz HTTP <-> DTO  │
│ e chama o serviço; não decide regra nem fala com API        │
├─────────────────────────────────────────────────────────────┤
│ DTOs (painel/api/lib/dto/dto.js)                                    │
│ validação e conversão nas fronteiras: entrada da tela,     │
│ webhook do WAHA, execução do workflow e respostas das APIs  │
│ externas. Campo errado = erro nomeando o campo              │
├─────────────────────────────────────────────────────────────┤
│ Serviços de aplicação (painel/api/lib/services/servico-*.js)             │
│ servico-painel.js            resumo, fila, comandos, teste, │
│ servico-promocoes.js         listas e envio de promoções    │
│ servico-envios.js            limite global, fila idempotente│
│                              opt-out central, funil, pausa  │
│ servico-alertas.js           alertas Brevo + anti-spam      │
│ servico-saude.js             saúde de serviços/backup       │
│ servico-resposta-automatica.js  conversa, protocolo, aviso  │
├─────────────────────────────────────────────────────────────┤
│ Infraestrutura (painel/api/lib/clientes/cliente-*.js, http/http-json.js,      │
│ repositorio-banco.js, api/lib/repositories/banco/, configuracao.js)          │
│ cliente-waha/gestao/n8n/brevo  APIs externas, via DTO       │
│ repositorio-banco        estado no PostgreSQL (tabelas +    │
│                          migrations SQL em api/migrations)│
│ configuracao             ambiente validado na subida        │
├─────────────────────────────────────────────────────────────┤
│ Regras puras (painel/api/lib/) — sem rede, sem estado           │
│ telefones.js  regra única de telefone/@lid/nono dígito      │
│ senha.js      hash scrypt e comparação segura               │
│ datas.js      America/Recife, horário comercial, agendamento│
│ textos.js     textos padrão, {nome}, SAIR, aviso            │
│ conversa.js   máquina de estados + menu numerado            │
│ fila-envios.js  transições, idempotência, limite, funil     │
├─────────────────────────────────────────────────────────────┤
│ Automação (n8n + WAHA)                                      │
│ notebook/ e vps/: workflows de prospecção, compose,         │
│ instaladores. O workflow obedece o painel; sem painel,      │
│ vale o .env em simulação (falha fechada)                    │
├─────────────────────────────────────────────────────────────┤
│ Externos                                                    │
│ sistema de gestão (lojas/status), WhatsApp via WAHA         │
└─────────────────────────────────────────────────────────────┘
```

Princípio central: **decisão separada de efeito**. Quem decide "o que
fazer com esta mensagem" é `api/lib/domain/conversa.js`; quem envia, salva e marca
é o serviço da resposta automática. Quem decide "este telefone é
válido/como compara" é `api/lib/domain/telefones.js`; quem chama a API é o cliente
do WAHA. É isso que permite testar a regra em milissegundos, sem rede
(`painel/testes/unitarios.js`), e testar o conjunto com mocks
(`painel/testes/mock-e-teste.js`).

## DTOs (fronteiras validadas)

Tudo que entra ou vem de fora é validado e convertido em
`api/lib/dto/dto.js`, num lugar só — igual ao Sistema de Pedidos:

| Fronteira | DTO | O que garante |
|---|---|---|
| Login da tela | `loginDTO` | usuário/senha texto, obrigatórios |
| Comandos (interruptores, modo, testar fluxo, reenviar) | `comandoDTO` | ação conhecida, modo válido, telefone normalizado, protocolo presente |
| Aba Mensagem | `mensagemDTO`, `respostaAutomaticaDTO`, `aplicarTodasDTO` | tamanho mínimo, número de encaminhamento válido, confirmação `TROCAR` |
| Execução do workflow | `execucaoDTO` | listas e números conferidos, telefone formatado, tamanhos limitados |
| Webhook do WAHA | `webhookWahaDTO` | evento/mensagem separados, campos `@lid` preservados para resolver o telefone |
| Respostas WAHA/gestão | `sessaoWahaDTO`, `conferenciaWhatsAppDTO`, `lidDTO`, `listaLojasGestaoDTO` | formato externo convertido; campo vazio da gestão vira texto vazio, nunca `null` seguindo adiante |

Campo errado gera `ErroValidacao` (HTTP 400) **nomeando o campo** — a
tela e o log dizem qual campo, nunca só "algo deu errado". DTO não
decide regra de negócio; só garante formato. Dentro do painel só
circulam objetos já conferidos.

## Banco de dados PostgreSQL e migrations SQL

Decisão da Suelen em 21/12/2026: **banco de dados de verdade, não pode
ficar em arquivo** — igual ao Sistema de Pedidos CardGraf. O estado do
painel (configuração viva, contatos da resposta automática, histórico
de respostas e execuções, protocolos, mensagens processadas e sessões
de login) mora no **PostgreSQL**, serviço `banco` do compose da VPS,
**só na rede interna do Docker** (nenhuma porta publicada), com volume
próprio (`banco_data`), healthcheck e senha gerada pelo instalador
guardada só no `.env` (`BANCO_SENHA`). O painel espera o banco ficar
saudável e, sem `DATABASE_URL`, **não sobe** — o erro nomeia a causa;
nada de voltar para arquivo em silêncio.

Tabelas (migration `001`): `configuracao`, `contatos`, `respostas`,
`execucoes`, `mensagens_processadas`, `sessoes`, `sequencias`
(próximo protocolo), `importacoes` e `schema_migrations` (controle).
Quem usa o estado (serviços) não sabe onde ele mora: pede ao
repositório (`api/lib/repositories/repositorio-banco.js`, mesma interface de antes) e
manda salvar; a gravação é **transacional** — ou entra o retrato
inteiro, ou não entra nada — e em fila, para chamadas seguidas não se
atropelarem. As tabelas são consultáveis por SQL (histórico,
protocolos, contatos), não um JSON escondido.

**Migrations SQL numeradas** em `painel/api/migrations/`
(`NNN-descricao.sql`), aplicadas na subida do painel, cada uma numa
transação, registradas em `schema_migrations`:

- **Migration aplicada não se edita.** Mudança de schema = migration
  nova, com número seguinte — mesma regra do Sistema de Pedidos.
- **Idempotente:** subir de novo com o banco já migrado não muda nada.
- **Interruptor que falta nasce desligado** (falha fechada) e o próximo
  protocolo nunca repete um já emitido.

**Importação do `estado.json` antigo:** na primeira subida com banco
numa VPS que já rodava com arquivo, o painel importa o estado antigo
automaticamente — uma única vez (controle em `importacoes`), com
**backup do arquivo** guardado no volume de dados
(`estado.json.antes-banco-<data>`, permissão 600). Histórico, contatos,
protocolos e sessões vêm junto. Depois disso o arquivo não é mais
lido nem escrito: a fonte da verdade é o banco. Arquivo antigo
ilegível não trava a subida: fica guardado no backup e o painel nasce
no padrão seguro.

**Única dependência: o driver `pg`.** Falar o protocolo do PostgreSQL
(com autenticação SCRAM-SHA-256) na mão seria frágil e arriscado;
`node:sqlite` embutido foi avaliado e descartado porque é arquivo e a
decisão foi banco como o do Sistema de Pedidos. O `pg` é o driver
padrão do Node, pequeno e sem código nativo, fixado no
`package-lock.json` e instalado na imagem com `npm ci --omit=dev`.
Testes do banco rodam contra PostgreSQL temporário em memória
(`pg-mem`, só dependência de desenvolvimento) em
`painel/testes/banco.js`.

**Backup:** `vps/backup-banco.sh` gera `backups/*.sql.gz` (permissão
600) para guardar fora da VPS, nunca no GitHub;
`vps/restaurar-banco.sh` restaura pedindo digitar `RESTAURAR`, com
backup de segurança do estado atual antes. No notebook não há painel
nem banco (só WAHA + n8n); se um dia o painel rodar lá, o mesmo serviço
`banco` do compose da VPS serve, só na rede interna.

## Configuração validada na subida

`api/lib/http/configuracao.js` lê o ambiente uma vez, valida formato (porta,
endereços, telefones, hash da senha) e devolve a configuração congelada
que o resto do painel recebe pronta. O que falta ou está inválido
aparece no log na subida, **com o nome da variável e o que fazer, sem
imprimir valor de segredo**. Valor inválido é tratado como não
configurado (falha fechada): `NUMERO_ESPERADO` torto, por exemplo,
bloqueia envio até corrigir, em vez de enviar para o número errado.

## Erros e log

- `api/lib/http/erros.js`: `ErroAplicacao` (status HTTP + causa nomeada +
  código estável) e `ErroValidacao` (campo nomeado). A fachada traduz
  erro para HTTP num lugar só, sempre no **envelope
  `{ erro, codigo, campo? }`**: `erro` é a mensagem para a pessoa,
  `codigo` é estável em pt-BR maiúsculas para a tela/testes
  (`VALIDACAO`, `CONFIRMACAO_INVALIDA`, `NAO_AUTENTICADO`,
  `TOKEN_INVALIDO`, `SEM_PERMISSAO`, `SENHA_INCORRETA`,
  `ROTA_NAO_ENCONTRADA`, `CONFLITO`, `MUITAS_TENTATIVAS`,
  `SERVICO_EXTERNO_INDISPONIVEL`, `ERRO_INTERNO`... — tabela completa no
  [`../README.md`](../README.md#envelope-de-erro)) e `campo` só aparece
  na validação de entrada. Serviço e cliente lançam erro com causa,
  nunca genérico; código novo entra na tabela do README e na coleção do
  Postman junto da rota.
- Corpo de erro de API externa é resumido para o log sem vazar segredo
  nem telefone inteiro (`resumirErroExterno`) — lição do HTTP 500 do
  encaminhamento em 20/12/2026, quando o motivo era descartado.
- `api/lib/http/log.js`: formato único `[componente] mensagem`, sem segredo e
  sem conteúdo de mensagem (motivo + remetente mascarado).

## Fluxo de dados

### Prospecção (envio)

1. n8n dispara (agendamento seg–sáb 9h, "Executar agora" do painel ou
   manual no notebook).
2. Workflow consulta `GET /api/interno/config` no painel (token interno,
   rede do Docker): modo, pausa, interruptor de envios reais, limite e
   mensagem padrão. Sem painel, vale o `.env` em simulação.
3. Workflow lê lojas "Não contatado" do sistema de gestão, monta a
   reserva de candidatas e confere a sessão do WAHA (`WORKING` + número
   esperado, sem o nono dígito).
4. Para cada candidata: `check-exists` com e sem nono dígito → sem
   WhatsApp, pula e anota; com WhatsApp, envia e **só depois** marca
   "Mensagem enviada" na gestão. Pausa de 60–120s entre envios.
5. Workflow registra o resultado em `POST /api/interno/execucao`
   (validado pelo `execucaoDTO`); o painel guarda o histórico e
   registra quem recebeu de verdade como `aguardando_resposta` para a
   resposta automática.

### Resposta automática (retorno)

1. Loja responde no WhatsApp → WAHA chama `POST /api/waha/webhook`
   (token no cabeçalho, rede interna), validado pelo `webhookWahaDTO`.
2. `api/lib/domain/conversa.js` classifica o remetente (grupo/canal/status fora;
   `@lid` dentro) e `api/lib/domain/telefones.js` resolve o telefone real (campos
   alternativos do payload ou Lids API do WAHA, via cliente).
3. Só entra quem recebeu prospecção (execução registrada ou loja
   "Mensagem enviada" na gestão). Primeira resposta → "aguarde um
   momento" com as 3 perguntas, loja marcada "Respondeu".
4. Resposta com detalhes → protocolo sequencial (`CG-0001`…), aviso
   montado por `api/lib/domain/textos.js` e encaminhado ao número da CardGraf com
   o `chatId` resolvido pelo `check-exists`. Se o envio falhar, o aviso
   fica guardado e o Histórico oferece "Reenviar encaminhamento".
5. `SAIR` encerra e marca "Sem interesse". Depois de encaminhado, só
   humano atende. Toda mensagem ignorada é logada com motivo e
   remetente mascarado.

### Limpeza operacional (manutenção, sem rota)

Não há botão na tela, DTO nem rota HTTP de limpar banco — removidos
por decisão da Suelen em 21/12/2026 (`POST /api/banco/limpar`
responde 404). A função interna do repositório
(`limparDadosOperacionais` → `limparOperacionais`) permanece só para
manutenção deliberada fora da tela/API: backup JSON automático no
volume antes, limpeza transacional de `contatos`, `respostas`,
`execucoes`, `promocoes_historico` e `mensagens_processadas`, e
reinício da sequência de protocolo. Preserva `configuracao`,
`sessoes`, estrutura/`schema_migrations`, `listas_promocao`, `anexos`
e `optouts`, sem tocar na sessão do WhatsApp nem na gestão.
Procedimento em
[`OPERACAO.md`](OPERACAO.md#limpeza-operacional-de-manutenção-fora-do-painel).

### Teste de fluxo

Botão do painel (atrás do login) que envia a prospecção para um número
digitado na hora e registra o contato como `aguardando_resposta` — o
restante do caminho é exatamente o fluxo real acima, sem contar no
limite de 15 e sem marcar loja.

## Onde mexer para cada tipo de correção

| Problema | Onde olhar primeiro |
|---|---|
| Telefone recusado, nono dígito, `@lid`, formatação | `painel/api/lib/domain/telefones.js` (+ teste unitário) |
| Login do painel, hash de senha, token | `painel/api/lib/seguranca/senha.js` |
| Horário comercial, agendamento, "hoje" | `painel/api/lib/domain/datas.js` |
| Texto que o cliente lê, aviso de encaminhamento | `painel/api/lib/domain/textos.js` ou aba Mensagem |
| Resposta automática disparou/não disparou, estados | `painel/api/lib/domain/conversa.js` (decisão), `api/lib/services/servico-resposta-automatica.js` (efeito) e log do painel (motivo) |
| Campo recusado, formato de entrada/resposta externa | `painel/api/lib/dto/dto.js` |
| Estado, histórico, tabelas do banco | `painel/api/migrations/` (migration SQL nova, nunca editar a aplicada) e `painel/api/lib/repositories/banco/` |
| Resumo, fila, comandos, teste de fluxo | `painel/api/lib/services/servico-painel.js` (limpeza operacional é manutenção interna no repositório, sem rota) |
| Envelope/código de erro da API | `painel/api/lib/http/erros.js` + tabela no README + coleção em `docs/postman/` |
| Falar com WAHA/gestão/n8n, timeout, erro externo | `painel/api/lib/clientes/cliente-*.js` e `api/lib/http/http-json.js` |
| Variável faltando/inválida na subida | `painel/api/lib/http/configuracao.js` e log `[configuracao]` |
| Rota nova ou status HTTP | controller da área em `painel/api/rotas/` + DTO, teste no guarda-chuva de rotas, README e Postman |
| Tela, abas, botões | `painel/web/` (`index.html`, `js/` por aba, `style.css`) |
| Envio em lote, reserva, marcação na gestão | workflow em `vps/` (e `notebook/`) |
| Instalação, portas, firewall, webhook | `vps/*.sh`, `vps/compose*.yaml` |
| Erro já conhecido | `docs/ERROS-E-CORRECOES.md` antes de investigar do zero |

## Regras de manutenção (resumo; valem as de REGRAS.md)

1. **Regra pura nova nasce em `api/lib/`**, com teste unitário. Fachada não
   ganha regra de negócio — ela traduz HTTP e chama serviço.
2. **Telefone e data têm fonte única**: `api/lib/domain/telefones.js` e
   `api/lib/domain/datas.js`. Nunca copiar `semNono`/`telefoneValido`/fuso para
   outra função do painel.
3. **Fronteira nova nasce com DTO** em `api/lib/dto/dto.js`, com teste do campo
   errado nomeado.
4. **Schema do banco muda só por migration SQL numerada nova** em
   `painel/api/migrations/`, com teste em `painel/testes/banco.js`.
   Migration aplicada não se edita.
5. **Erro corrigido ganha teste** que reproduz o erro real (unitário se
   a regra é pura, mock se envolve rede/estado), nomeado com o sintoma.
6. **Mudança sem mudar comportamento** (refatoração) roda a suíte
   inteira antes e depois: `npm --prefix painel test`.
7. **Documentação junto**: `CHANGELOG.md` a cada mudança, manual e este
   documento quando o comportamento ou a estrutura mudarem,
   `ERROS-E-CORRECOES.md` quando for erro real.
8. **Sem segredo no repositório**, nunca: `.env` só na máquina, valores
   de exemplo são placeholders, log mascara telefone e remove segredo.
9. **Commits por tema** ao publicar no GitHub, em português, descrevendo
   o que mudou em cada parte — igual ao Sistema de Pedidos.
10. **Falha fechada**: sem configuração, sem painel ou com número
    divergente, nada é enviado. Interruptores nascem desligados.
11. **Dependência só com justificativa**: o painel tem uma única, o
    driver `pg` do PostgreSQL. Pacote novo só com decisão registrada
    aqui e no changelog.

## Exceções conhecidas (dívida assumida, com plano)

- **Workflows do n8n repetem `telefoneValido`/`semNono`/horário** dentro
  do Code node: o n8n não importa módulos deste repositório, e o
  sandbox dele nem tem `process`/`URLSearchParams`. A fonte canônica da
  regra é `painel/api/lib/`; ao mudar a regra lá, espelhar nos dois
  workflows e registrar no changelog. *Rodada futura:* gerar os
  workflows a partir de uma fonte única versionada, com teste de
  paridade que compara o código embutido com `api/lib/`.
- **Frontend em módulos por aba (Etapa 4, 25/12/2026):** o antigo
  `web/app.js` (954 linhas) virou `web/js/` — `comum`, `inicio`,
  `fila`, `historico`, `mensagem`, `promocoes`, `seguranca` e
  `navegacao` (carrega por último), sem build e sem mudar
  comportamento.
- **Scripts de instalação repetem trechos** entre notebook e VPS.
  *Rodada futura:* biblioteca shell comum, se um terceiro ambiente
  aparecer.

## Estado da refatoração

- **Rodada 1 (21/12/2026):** extraídos `api/lib/domain/telefones.js`,
  `api/lib/seguranca/senha.js`, `api/lib/domain/datas.js`, `api/lib/domain/textos.js` e `api/lib/domain/conversa.js`
  do `api/server.js` (1.108 → 993 linhas), `gerar-hash.js` usando a mesma
  fonte do hash, 21 testes unitários novos e os 57 de mocks verdes,
  sem mudar comportamento nem telas. Dockerfile copia `api/lib/`.
- **Rodada 2 (21/12/2026):** camadas completas no padrão do Sistema de
  Pedidos, sem mudar comportamento nem telas e sem dependência nova:
  DTOs em `api/lib/dto/dto.js` (tela, webhook, workflow e respostas externas),
  `estado.json` versionado com migrations numeradas e backup
  automático (`api/lib/repositories/repositorio-estado.js`), clientes externos
  (`api/lib/clientes/cliente-waha|gestao|n8n.js` + `api/lib/http/http-json.js`), serviços de
  aplicação (`api/lib/services/servico-painel.js`,
  `api/lib/services/servico-resposta-automatica.js`), configuração validada na
  subida (`api/lib/http/configuracao.js`), erros com causa nomeada
  (`api/lib/http/erros.js`) e log estruturado (`api/lib/http/log.js`). `api/server.js`
  993 → ~280 linhas (fachada fina). Suíte: 32 unitários + 59 mocks
  verdes, incluindo migração de estado antigo com backup e DTO
  nomeando o campo errado.

- **Rodada 3 (21/12/2026):** banco de dados de verdade por decisão da
  Suelen — PostgreSQL no compose da VPS (só rede interna, healthcheck,
  volume `banco_data`, senha gerada no `.env`), migrations SQL
  numeradas em `painel/api/migrations/` com `schema_migrations`,
  repositório em `api/lib/repositories/repositorio-banco.js` + `api/lib/repositories/banco/` substituindo
  o `estado.json` (importação automática e idempotente do arquivo
  antigo, com backup), scripts `vps/atualizar-banco.sh`,
  `backup-banco.sh` e `restaurar-banco.sh`. Única dependência: driver
  `pg` (justificativa acima). Suíte: 33 unitários + 22 do banco
  (PostgreSQL temporário) + 59 mocks verdes. Não provado neste
  ambiente: PostgreSQL real no Docker da VPS — conferir na atualização
  dela (`docker compose ps`, logs do painel e do banco).

- **Rodada 4 (21/12/2026):** estrutura profissional `painel/api/`
  (backend: `server.js`, `api/lib/` em camadas, `api/migrations/` SQL)
  e `painel/web/` (frontend estático), testes em `painel/testes/`;
  **limpar banco** no painel na época (login + digitar `LIMPAR` +
  redigitar a senha, backup JSON antes) — **removido da tela e da API
  depois, em 21/12/2026**, por decisão da dona; ficou só a função
  interna de manutenção; **envelope de erro** `{ erro, codigo, campo? }`
  com códigos estáveis em pt-BR em toda a API; documentação completa
  (`AGENTS.md`, README estilo portfólio, índice em `docs/MANUAL.md`,
  `GUIA-PAINEL.md`, `OPERACAO.md`, `INSTALACAO.md`, `TESTES.md` e
  coleção em `docs/postman/`). Validação da estrutura nova na VPS real depende da dona — ver `CHANGELOG.md`.


## Anexo e promoções (21/12/2026)

- Regras puras novas: `api/lib/domain/anexos.js` (validação por assinatura do
  arquivo, limite de 5 MB, nome seguro) e `api/lib/domain/promocoes.js`
  (interpretar números colados/CSV, deduplicar sem o nono dígito,
  contador do limite diário).
- Serviço novo `api/lib/services/servico-promocoes.js`: CRUD das listas e
  execução da campanha com as travas; o cliente WAHA ganhou
  `enviarMensagem(telefone, texto, chatId, anexo)`
  (`sendText`/`sendImage`/`sendFile`, texto como legenda).
- Migration `002-anexos-e-promocoes.sql`: tabelas `anexos`,
  `listas_promocao`, `promocoes_historico` e `optouts`. O repositório
  continua gravando o retrato do estado em transação; a limpeza
  operacional interna apaga o histórico de promoções e preserva
  listas, anexos e opt-outs.
- O workflow da VPS recebe o anexo pela config interna do painel
  (token, rede do Docker) e envia com legenda; sem anexo, o envio é o
  `sendText` de sempre. O workflow do notebook não tem painel e segue
  só com texto — exceção documentada, igual à regra de telefone.
- Decisão: resposta a promoção entra na máquina de estados da
  resposta automática; SAIR registra opt-out permanente mesmo com a
  resposta automática desligada.

## Fase 1 — containers, 2FA, auditoria, schemas, saúde e backup (21/12/2026)

- **Containers separados:** `painel-web` (nginx alpine, só estáticos +
  proxy `/api`, `painel/web/Dockerfile` + `nginx.conf`) e `painel-api`
  (Node, regras/integrações, sem porta no host, apelido de rede
  `painel` para webhook/workflow antigos). `banco` só na rede interna
  `dados` (`internal: true`, sem internet); `waha`/`n8n` independentes
  na rede `app`. Volumes persistentes: `banco_data`, `painel_data`
  (anexos em `/data/anexos`), `n8n_data` e sessões do WAHA. Caddy
  (compose público, alternativa) e o `cloudflared` opcional
  (compose.cloudflare.yaml, caminho recomendado —
  [`ACESSO-PUBLICO-SEGURO.md`](ACESSO-PUBLICO-SEGURO.md)) entregam
  para o `painel-web`. A API não serve
  estáticos em produção (`PAINEL_SERVIR_ESTATICO=false`); `true` é só
  fallback local documentado. Atualização: `vps/atualizar.sh` (backup
  antes, só web/api, sem derrubar WAHA/n8n; `atualizar-banco.sh` é
  apelido compatível).
- **2FA TOTP opcional** (`lib/seguranca/totp.js` próprio: base32/HMAC-SHA1,
  janela ±1; `lib/services/servico-seguranca.js`): ativar/desativar logada
  confirmando senha (+ primeiro código na ativação), segredo e hashes
  de recuperação na configuração do banco (`seguranca2fa`), 8 códigos
  de recuperação de uso único mostrados uma vez. Login só pede código
  se ativado (`2FA_NECESSARIO`); quem não ativar não é afetado. UI no
  cartão Segurança da aba Início; rotas `/api/seguranca*`.
- **Auditoria** (migration `003`, tabela `auditoria`, retenção de 5000
  eventos): login sucesso/falha (sem senha), logout, interruptores,
  modo, mensagem, anexo, listas, envio de promoção, teste de fluxo,
  2FA e alertas de saúde. Consulta em `/api/auditoria` e na aba
  Histórico, sem dado sensível (DTO de saída sem IP).
- **Organização lógica do banco:** schemas `usuarios`, `contatos`,
  `conversas`, `protocolos`, `promocoes`, `anexos`, `auditoria` e
  `integracoes` com **views de leitura** sobre as tabelas atuais.
  Decisão segura: não mover tabelas (rollback para a imagem anterior
  continuaria consultando `public`; mover quebraria isso sem ganho
  funcional). **Anexos:** metadados no banco (`caminho_arquivo`,
  `sha256`), arquivo no volume (`600`); base64 antigo migra na subida,
  idempotente, com leitura compatível (base64 relido do volume).
- **Saúde** (`lib/services/servico-saude.js`, `GET /api/saude` logada;
  `GET /healthz` mínimo para healthcheck): banco, sessão WAHA, n8n e
  gestão, com alertas (sessão caída, número divergente, encaminhamento
  pendente, enviada-não-marcada, conversa travada, agendamento sem
  execução) no cartão Saúde do Início e registro na auditoria (máx.
  1/hora por alerta). Sem canal externo.
- **Backup** (`vps/backup.sh`): banco + anexos num pacote
  criptografado (openssl AES-256/PBKDF2) com a chave dela fora do
  repo; retenção `BACKUP_RETENCAO_DIAS` (7/14); destino externo
  opcional `BACKUP_DESTINO_RCLONE`/`BACKUP_DESTINO_SCP`/`BACKUP_COMANDO`;
  `vps/instalar-backup-automatico.sh` cria a chave e agenda diário
  03:30 America/Recife (systemd timer ou cron); backup antes de
  atualizar; `vps/testar-restauracao.sh` restaura em banco temporário.
  `backup-banco.sh` é apelido compatível; restauração aceita o pacote
  novo e o `.sql.gz` antigo.

## Fases 1/2/3 — fluxo de um envio real

O painel decide; o n8n executa. Prospecção (workflow da VPS) e
promoções (serviço do painel) passam pelo mesmo caminho:
consultar opt-out central → reservar em `servico-envios` (transação no
PostgreSQL: item da fila + contador global do dia, teto 15 somando os
dois canais) → `enviando` → WAHA → `aceito` → marcar na gestão →
`marcado`. WAHA recusando vira `falhou` e libera a reserva; marcação
falhando vira `incerto` (nunca reenvia sozinho; resolução manual no
Histórico). Na subida, item preso em `enviando` vira `incerto`.
Simulação e teste de fluxo não reservam nem consomem. Exceção
documentada: o workflow do **notebook** não tem painel/PostgreSQL e
não usa a fila — limite global e fila valem na rotina da VPS; não
rodar notebook e VPS no mesmo dia como contadores separados.

Alertas: `servico-saude` detecta (sessão caída, agendamento sem
execução, `backup-status/status.json` com falha, encaminhamento
pendente) e `servico-alertas` envia pela Brevo com anti-spam
persistido (1/hora/tipo) e auditoria; sem Brevo configurado, fica no
painel. Backup externo é o Google Drive dela via rclone, só com
pacote já criptografado. Integração protocolo→lead com o Sistema de
Pedidos é só desenho ([`INTEGRACAO-PEDIDOS.md`](INTEGRACAO-PEDIDOS.md)),
sem código acoplado.
