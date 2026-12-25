# AGENTS.md — instruções para agentes de código

Este arquivo é a porta de entrada para qualquer agente (ou pessoa) que
for mexer neste repositório. Leia antes de alterar qualquer coisa.
As regras de negócio e travas completas estão em
[`docs/REGRAS.md`](docs/REGRAS.md); o mapa técnico, em
[`docs/ARQUITETURA.md`](docs/ARQUITETURA.md); os erros reais já
acontecidos, em [`docs/ERROS-E-CORRECOES.md`](docs/ERROS-E-CORRECOES.md)
— consulte esse arquivo antes de investigar um problema do zero.

## O que é o projeto

Automação de prospecção da **CardGraf SG** (gráfica online, Recife/PE):
envia a mensagem de apresentação da gráfica para lojas cadastradas no
sistema de gestão da prospecção, marca cada loja como "Mensagem
enviada" depois que o envio é aceito, e conduz a primeira resposta da
loja (resposta automática com protocolo e encaminhamento para o número
da CardGraf).

Peças:

- **n8n** — workflow de prospecção (busca lojas, envia em lote com
  travas, marca no sistema de gestão, registra a execução).
- **WAHA** — ponte não-oficial com o WhatsApp (sessão `default`).
  Não é a API oficial: denúncia de spam pode bloquear o número.
- **Painel** — Node + PostgreSQL: tela responsiva com login próprio
  para comandar a automação (modo, interruptores, fila, histórico,
  mensagem, resposta automática, teste de fluxo, promoções) e API
  que o workflow e o webhook do WAHA consomem.
- **Sistema de gestão** (externo, outro repositório) — cadastro e
  status das lojas. Este projeto lê e marca; não substitui a gestão.

Ambientes: **notebook** (Linux Mint, teste e uso manual, só WAHA + n8n)
e **VPS** (Ubuntu 24.04, produção 24h com painel + PostgreSQL +
agendamento seg–sáb às 9h, America/Recife). A dona do produto é a
Suelen; as decisões dela estão registradas em `docs/REGRAS.md` e no
`CHANGELOG.md`, com data. Se um pedido contradisser as regras, pare e
pergunte antes de mudar.

## Mapa de pastas

```
.
├── AGENTS.md            # este arquivo
├── README.md            # visão geral estilo portfólio
├── CHANGELOG.md         # histórico de mudanças (Keep a Changelog)
├── .env.example         # modelo das variáveis, só placeholders
├── painel/
│   ├── api/             # backend do painel (Node)
│   │   ├── server.js    # montagem: serviços, login/sessão, despacho
│   │   ├── rotas/       # controllers por área (autenticação, painel,
│   │   │                # mensagem, promoções, sessão, interno, webhook)
│   │   ├── lib/         # camadas (ver Arquitetura abaixo)
│   │   │   └── banco/   # conexão, migrations e repositório PostgreSQL
│   │   ├── migrations/  # migrations SQL numeradas (NNN-descricao.sql)
│   │   ├── gerar-hash.js
│   │   └── Dockerfile   # imagem do painel-api (sem a tela)
│   ├── web/             # frontend estático + Dockerfile/nginx (painel-web)
│   └── testes/          # unitários + workflow + banco + falhas + mocks
├── notebook/            # compose, instaladores e workflow manual
├── vps/                 # compose (+ cloudflare/caddy opcionais),
│                        # instalador, atualização, backup, workflow
├── scripts/             # utilitários (ex.: trocar mensagem de todas as lojas)
└── docs/                # MANUAL (índice), GUIA-PAINEL, OPERACAO, REGRAS,
                         # ARQUITETURA, ACESSO-PUBLICO-SEGURO, PAINEL,
                         # BANCO-DE-DADOS, INSTALACAO*, TESTES,
                         # ERROS-E-CORRECOES, diagramas/, postman/
```

## Arquitetura e camadas

Princípio central: **decisão separada de efeito**. Quem decide é regra
pura testável; quem envia, salva e marca é serviço/cliente.

| Camada | Onde | Responsabilidade |
|---|---|---|
| Tela | `painel/web/` | Só mostra e pede. Nenhuma regra de negócio nem segredo no navegador. |
| Controllers | `painel/api/rotas/*.js` + `server.js` (montagem/despacho) | Rotas por área, login/sessão, arquivos da tela. Traduz HTTP ↔ DTO e chama o serviço; não decide regra nem fala com API externa. |
| DTOs | `painel/api/lib/dto/dto.js` | Validação e conversão em toda fronteira: tela, webhook do WAHA, execução do workflow e respostas das APIs externas. Campo errado = erro nomeando o campo. |
| Serviços | `painel/api/lib/servico-*.js` | Aplicação: `servico-painel.js` (resumo, fila, comandos, mensagem, teste de fluxo) e `servico-resposta-automatica.js` (conversa, protocolo, encaminhamento) e `servico-promocoes.js` (listas de promoção, limite de 15/dia, opt-out). |
| Infraestrutura | `painel/api/lib/cliente-*.js`, `http-json.js`, `repositorio-banco.js`, `lib/repositories/banco/`, `configuracao.js` | APIs externas (WAHA, gestão, n8n), persistência no PostgreSQL, ambiente validado na subida. |
| Regras puras | `painel/api/lib/domain/telefones.js`, `senha.js`, `datas.js`, `textos.js`, `conversa.js`, `anexos.js`, `promocoes.js` | Sem rede e sem estado: telefone/`@lid`/nono dígito, hash scrypt, America/Recife, textos padrão, máquina de estados da conversa, anexo validado por conteúdo (5 MB), números/limite de promoção. |
| Automação | `notebook/`, `vps/` (workflows n8n) | Envio em lote com travas. O workflow obedece ao painel; sem painel, vale o `.env` em simulação (falha fechada). |
| Erros e log | `painel/api/lib/http/erros.js`, `log.js` | Erro com causa nomeada e envelope `{ erro, codigo, campo? }`; log `[componente] mensagem`, sem segredo e sem conteúdo de mensagem. |

Exceção conhecida: os workflows do n8n repetem a regra de
telefone/horário dentro do Code node, porque o sandbox do n8n não
importa módulos deste repositório (e nem tem `process`/
`URLSearchParams`). A fonte canônica é `painel/api/lib/`; ao mudar a
regra lá, espelhe nos dois workflows (`notebook/` e `vps/`) e registre
no changelog.

## Regras invioláveis

1. **Nunca segredo, IP ou número temporário/de teste no repositório.**
   Senhas, chaves, tokens, IP da VPS, número temporário da automação e
   número de celular de teste vivem só no `.env` da máquina onde a
   automação roda (permissão `600`, bloqueado pelo `.gitignore`) ou são
   digitados na hora. Exemplo em documentação é sempre placeholder
   (`55DDD9XXXXXXXX`, `seu-subdominio.duckdns.org`, `root@IP`). O único
   número que pode aparecer é o comercial público divulgado da
   CardGraf, e só onde ele já aparece hoje. Antes de publicar, rode a
   conferência de sanitização (grep) descrita no checklist.
2. **Envio real só com o interruptor ligado e em horário comercial.**
   Envio real é automático, sem confirmação digitada (decisão da dona
   em 20/12/2026) — quem liga/desliga é o interruptor de envios reais
   do painel, além de pausar/retomar e do agendamento. As travas de
   `docs/REGRAS.md` valem sempre: máximo 15 envios/dia, dentro da
   janela de envio configurada no painel (padrão seg–sáb 8h–18h,
   America/Recife; regra 65), pausa de 60–120s entre envios, só loja
   "Não contatado", sessão `WORKING` no número esperado, marcação só
   depois que o WAHA aceita, parada no primeiro erro sério.
3. **Simulação é o padrão seguro.** Instalação nova, troca de número e
   troca de mensagem repetem o ritual **simulação → teste com 1 →
   só então 15** (e só depois ligar o agendamento). Interruptores
   nascem desligados; sem painel, sem configuração ou com número
   divergente, nada é enviado (falha fechada). Terminou o teste, volte
   para simulação.
4. **Migration aplicada não se edita.** Mudança de schema do
   PostgreSQL é migration SQL numerada nova em
   `painel/api/migrations/`, aplicada na subida e registrada em
   `schema_migrations`, com teste em `painel/testes/banco.js`. Estado
   que importa mora no banco, nunca em arquivo.
5. **Erro corrigido ganha teste e entrada em
   `docs/ERROS-E-CORRECOES.md`** (sintoma, causa, correção, lição). O
   teste reproduz o erro real: unitário se a regra é pura, mock se
   envolve rede/estado, nomeado com o sintoma. Não ajuste o teste para
   passar nem apague histórico de erro.
6. **Documentação e `CHANGELOG.md` junto de cada mudança** — nada de
   "documento depois". Comportamento ou estrutura mudou: atualize
   README, manual/índice e o documento do tema (`ARQUITETURA.md`,
   `PAINEL.md`, `OPERACAO.md`, `TESTES.md`...) no mesmo conjunto, com
   links internos válidos.
7. **Commits por tema, em português, com prefixos** `feat:`, `fix:`,
   `docs:`, `test:`, `chore:` (ex.: `fix(painel): aceitar remetente
   @lid na resposta automática`). Um tema por commit, descrevendo o
   que mudou em cada parte. **Regra permanente da Suelen
   (21/12/2026): sempre atualizar o repositório com commits e dizer
   cada alteração feita no código** — no relatório de entrega, listar
   cada commit com o que ele contém.
8. **Zero dependência nova sem justificar e sem OK da dona.** O painel
   tem uma única dependência de produção, o driver `pg` do PostgreSQL
   (justificativa em `docs/ARQUITETURA.md`). Biblioteca nova só com
   decisão e justificativa registradas em `docs/ARQUITETURA.md` e no
   changelog, fixada no `package-lock.json`.
9. **Custo zero é o padrão.** Serviço pago só com custo total,
   renovação, cancelamento e qualquer retenção no cartão explicitados
   antes da recomendação e da contratação. Hoje o único custo é a VPS
   mensal sem fidelidade (ver `docs/INSTALACAO-VPS.md`).
10. **Não publicar em produção/VPS sem ela pedir.** Nada de subir,
    reconstruir ou alterar a VPS, o link público ou o repositório
    público por iniciativa própria. Atualização na VPS é feita por ela
    (ou com pedido explícito), com script idempotente documentado e
    sem derrubar WAHA/n8n nem perder a sessão do WhatsApp.
11. **Sanitização para repositório público.** Este projeto é escrito
    para poder ser publicado: sem dado real de loja, sem conversa,
    sem print com QR Code, sem backup, sem `.env`, sem sessão do
    WhatsApp. Log mascara telefone e remove segredo; erro de API
    externa é resumido sem vazar chave nem telefone inteiro.
12. **Erro da API sempre no envelope** `{ erro, codigo, campo? }`, com
    `codigo` estável em pt-BR maiúsculas (tabela no README) e `campo`
    quando é
    validação de entrada. Nunca só "algo deu errado": a mensagem diz o
    que falhou (campo, serviço, status).
13. **Padrão oficial (regras 51–54 de `docs/REGRAS.md`).** Containers
    por responsabilidade sem microsserviços exagerados, integração
    centralizada no `painel-api` (clientes + DTO), sistema de
    gestão/pedidos sem acoplamento inventado, acesso público só do
    `painel-web` pelo Cloudflare Tunnel + Access recomendado (Caddy e
    túnel SSH são alternativas; WAHA/n8n/banco nunca expostos), 2FA
    opcional sem travar quem não ativar, auditoria/saúde sem dado
    sensível e backup criptografado com teste de restauração. Etapa
    nova só depois da validação dela na anterior; nada de publicar
    GitHub ou fazer deploy sem ela pedir.
14. **Ações destrutivas exigem confirmação digitada e backup antes.**
    Trocar a mensagem de todas as lojas exige digitar `TROCAR`;
    limpar o banco **não é ação do painel** — sem botão, sem rota e
    sem DTO (decisão da Suelen em 21/12/2026); a função interna de
    limpeza operacional só pode ser usada como manutenção deliberada
    fora da tela/API, com backup antes, preservando configuração,
    sessões, estrutura/migrations, listas, anexos e opt-outs. Não
    recriar botão escondido. Restaurar backup exige `RESTAURAR`.

## Comandos de teste

Da raiz do repositório:

```bash
npm --prefix painel test          # suíte completa: unitários + workflow + banco + falhas + mocks
node painel/testes/workflow.js    # workflows n8n: loop Wait, sem pausa no Code (erro 11)
node painel/testes/unitarios.js   # regras puras e DTOs, sem rede
node painel/testes/banco.js       # migrations e repositório (PostgreSQL temporário)
node painel/testes/falhas.js      # reinício, recusa, concorrência, opt-out, alertas, scripts
node painel/testes/mock-e-teste.js # painel inteiro com mocks de WAHA/gestão/n8n
```

Detalhe de cada suíte em [`docs/TESTES.md`](docs/TESTES.md). Refatoração
sem mudar comportamento roda a suíte inteira antes e depois. Teste com
mock não prova a VPS real: o que só se confirma no aparelho/servidor
dela fica marcado como pendente de validação, nunca dado como pronto.

## Checklist de entrega

Ao terminar qualquer mudança, relate:

- [ ] **O que mudou** — arquivos e comportamento, em linguagem simples.
- [ ] **O que foi testado de verdade** — comandos rodados e resultado
      (número de conferências), sem inflar.
- [ ] **O que não foi testado** — em especial o que depende da VPS, do
      celular ou do login dela.
- [ ] **Como ela testa** — passo a passo no aparelho dela (tela, botão,
      resultado esperado), incluindo voltar para simulação ao fim.
- [ ] Documentação e `CHANGELOG.md` atualizados; links internos
      conferidos.
- [ ] Sanitização conferida por grep: nenhum IP, número temporário/de
      teste ou segredo nos arquivos alterados (e, antes de publicar,
      no repositório inteiro).
- [ ] Nenhuma dependência nova sem justificativa e OK; nenhum custo
      novo sem ela decidir; nada publicado em produção/VPS sem pedido.

15. **Fases 1/2/3 (regras 55–64 de `docs/REGRAS.md`).** Limite global
    de 15/dia (prospecção + promoções) e fila idempotente no painel:
    envio real reserva antes de sair, `incerto` nunca reenvia
    sozinho, opt-out central único bloqueia os dois canais, alertas
    Brevo com anti-spam, imagens com versão fixa + `rollback.sh`,
    backup externo no Google Drive dela via rclone (pasta privada,
    pacote já criptografado), funil com marcação manual, pausa por
    SAIR com retomada manual e menu numerado opcional. Serviços:
    `servico-envios.js`, `servico-alertas.js`, `cliente-brevo.js`,
    regras puras em `fila-envios.js`, migration `004`, CI em
    `.github/workflows/testes.yml`, checklist em
    `docs/FASE-0-CHECKLIST.md` e desenho (sem código) em
    `docs/INTEGRACAO-PEDIDOS.md`. Acesso pelo celular (Tunnel +
    Access) fica para depois: não ativar sem decisão nova dela.
16. **Tag de imagem se confere no registro; atualização valida antes
    de remover (erro real de 21/12/2026, `docs/ERROS-E-CORRECOES.md`
    erro 9).** Nunca fixar tag de cabeça: conferir que ela existe no
    formato real do projeto (WAHA versionado é `latest-AAAA.M.D`;
    data pura não existe). Quem já roda outra versão trava `*_IMAGE`
    no `.env` nela (`docker inspect <container> --format
    '{{.Config.Image}}'`) — pinagem nova não é upgrade surpresa.
    Script de atualização/instalação faz pré-voo antes de parar ou
    remover qualquer coisa: resolver o compose, conferir/baixar as
    imagens externas e construir o que é local; imagem inexistente ou
    build quebrado para nomeando a imagem e a correção, sem derrubar
    o que funciona. E "subiu" se prova pedindo a raiz `/` da tela,
    não só `/healthz` atrás do proxy (a raiz já respondeu 404 com a
    API saudável: `try_files` sem `$uri/`).

17. **Janela configurável, sessão pelo painel e plano B (regras
    65–67 de `docs/REGRAS.md`, 21/12/2026).** Dias/horários de envio
    são configuração do painel (`config.janelaEnvio`, sem migration
    nova), com a regra pura em `painel/api/lib/domain/datas.js` espelhada no
    workflow da VPS (cron diário às 9h, ignorado fora da janela).
    Sessão `default` é comandada pelo cartão do painel via
    `servico-sessao-whatsapp.js`/`cliente-waha.js`, QR só logada e
    nunca gravado/logado. Sessão WAHA é credencial: entra só no
    backup criptografado (`vps/backup.sh` para/religa o WAHA às
    03:30 e confere `WORKING`), restaura com
    `vps/restaurar-sessao-waha.sh`, e desvinculação/expiração real
    exige QR no celular — documentar o limite, nunca prometer
    contorno. A espera pela volta a `WORKING` no backup é de 300s
    por padrão e sessão demorada grava `sucesso_com_aviso`, nunca
    falha de backup (erro real de 21/12/2026: 90s estourou com a
    sessão em `STARTING` e o FALHOU ficou depois da recuperação).
18. **Pausa longa nunca dentro do Code node (erro 11, estreia de
    21/12/2026 09:00).** A task do Code morre em 60s; a pausa de
    60–120s entre envios é do nó Wait: Code envia no máximo 1 loja
    por volta, devolve `pausaSegundos`, IF + Wait esperam e voltam.
    Estado da volta assinado com segredo do `.env`, travas
    reconferidas a cada volta, teto de 20 resultados/45s por volta.
    Mexeu em workflow: rode `node painel/testes/workflow.js` e
    espelhe VPS/notebook.
19. **Importou workflow, confira o Path do Webhook (erro 12,
    21–22/12/2026).** O n8n pode trocar o Path do nó "Executar pelo
    painel" por um UUID na importação, mesmo com `cardgraf-executar`
    no JSON; workflow Published com Path errado responde 404 ao
    painel. Conferir o Path no nó e publicar de novo faz parte do
    roteiro de importação.

## Regras de desenvolvimento (decisão da Suelen, 25/12/2026)

Valem para qualquer agente de IA ou pessoa trabalhando neste repositório,
no mesmo padrão do Sistema de Pedidos CardGraf:

### Branch dev e produção

- Trabalho novo entra na branch **`dev`**, em commits por tema em
  português. A branch **`main`** é produção: é ela que o vigia da VPS
  lê e aplica sozinho fora da janela de envio.
- Promoção `dev` → `main` só com aprovação da Suelen, após suíte verde,
  documentação atualizada e teste real dela. Correção urgente pode ir
  direto na `main` com registro no `CHANGELOG.md`, voltando depois
  para a `dev` para não divergir.
- Separação backend/frontend é regra: backend em `painel/api/`
  (rotas, serviços, repositório, DTOs, regras), frontend em
  `painel/web/` (tela estática). O navegador nunca fala direto com
  API, WAHA, n8n ou banco; quem conversa é o nginx do painel-web.

### Antes de implementar qualquer funcionalidade

1. Analisar a arquitetura atual do projeto.
2. Identificar módulos, componentes, serviços, rotas, banco de dados
   e dependências envolvidos.
3. Verificar se já existe funcionalidade semelhante.
4. Preservar as funcionalidades que estão funcionando.
5. Não alterar regras existentes sem antes explicar o impacto.
6. Não alterar vários módulos simultaneamente sem necessidade.
7. Trabalhar por etapas pequenas e verificáveis.
8. Executar os testes após cada implementação.
9. Documentar as alterações realizadas.
10. Não considerar funcionalidade concluída sem testar o
    funcionamento real.

Antes de começar cada módulo, apresentar para aprovação da Suelen:
o que será alterado, quais arquivos serão modificados, quais tabelas
do banco poderão ser afetadas, quais funcionalidades existentes
poderão sofrer impacto e como será realizado o teste.

### Testes

- Testes unitários e de integração fazem parte da entrega, não são
  opcionais: `npm --prefix painel test` verde após cada etapa.
- Erro corrigido ganha teste de regressão. Teste que só procura
  palavra no código não prova tela nem fluxo real.

### Estudo e comentários

- Material de estudo fica separado da versão principal, em
  `docs/estudo/` (mapa e dicionário em linguagem simples).
- Comentários de estudo: um arquivo por vez, em português simples,
  sem alterar nenhuma lógica — no topo para que serve, quem chama e
  o que chama; em cada função o que recebe, o que devolve e um
  exemplo; dentro, o porquê das regras e os cuidados, não o óbvio.
  Ao terminar, rodar a suíte e confirmar por diff que só comentários
  mudaram.
