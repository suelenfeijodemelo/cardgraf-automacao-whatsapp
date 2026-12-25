# Painel de gerenciamento — implementação

> **Decisão da Suelen em 20/12/2026: painel completo, acessível do celular
> e de qualquer lugar, como o painel do Sistema de Pedidos.** Implementado
> na pasta [`painel/`](../painel/) — backend em `painel/api/`
> (`server.js`, `api/lib/` em camadas, `api/migrations/` SQL), frontend
> estático em `painel/web/` (`index.html`, módulos `js/` por aba, `style.css` e o
> favicon CG da aba do navegador — `favicon.svg`, `favicon-16.png`,
> `favicon-32.png`, mesmo ícone do Sistema CardGraf, ligados no
> `index.html` com versão na URL contra cache) e testes
> em `painel/testes/` — e testado localmente com mocks de WAHA, sistema de
> gestão e n8n. Uso diário sem termos técnicos em
> [`GUIA-PAINEL.md`](GUIA-PAINEL.md); rotas e envelope de erro no
> [`../README.md`](../README.md#api-do-painel) e na coleção em
> [`postman/`](postman/). A validação final na VPS de verdade é da dona.

## Para que serve

Hoje, para saber se a automação está bem, seria preciso abrir três lugares:
o dashboard do WAHA (sessão), o n8n (execuções e agendamento) e o sistema de
gestão (lojas marcadas) — e trocar de modo exigiria terminal na VPS. O painel
junta tudo numa tela só, pensada para o celular (abas embaixo: Início, Fila,
Histórico, Mensagem), sem precisar entrar no n8n nem no WAHA no dia a dia.

## O que a tela mostra e faz

- **WhatsApp:** status da sessão `default` do WAHA e número conectado,
  conferido contra o `NUMERO_ESPERADO` (sem o nono dígito). Sessão caída,
  número errado ou `NUMERO_ESPERADO` ausente viram alerta em destaque:
  nada será enviado.
- **Modo atual** (simulação / teste com 1 / liberado 15), **pausado ou não**,
  **agendamento** seg–sáb 9h ligado/desligado com a próxima execução, e se
  agora está dentro do horário de envio (8h–18h).
- **Enviadas hoje** e **última execução** (origem, enviadas, puladas, erros).
  Loja `ENVIADO_MAS_NAO_MARCADO` pendente gera alerta até marcar manualmente.
- **Fila:** próximas 15 lojas que a automação contataria, na ordem, mais as
  que estão fora da fila e o motivo (sem telefone utilizável, sem mensagem,
  já conferida sem WhatsApp) — lido da API do sistema de gestão.
- **Interruptor de envios reais (ligado/desligado)** em destaque na tela
  inicial, além de pausar/retomar e do agendamento. **Decisão da Suelen em
  20/12/2026: envio real é automático, sem digitar `ENVIAR`** — ativado o
  interruptor (depois do ritual simulação → teste com 1 → 15 da
  instalação), roda sozinho todo dia; desligar o interruptor volta tudo
  para simulação na hora. Nasce desligado.
- **Comandos:** pausar/retomar, ligar/desligar o agendamento, executar agora
  e alternar o modo (simulação/teste com 1/liberar 15), com confirmação de
  um toque — sem confirmação digitada.
- **Histórico:** execuções com data, origem (painel/agendamento/manual),
  modo e detalhe loja a loja (enviada e marcada / pulada / erro).
- **Mensagem:** editar a mensagem padrão com prévia de como chega no
  WhatsApp (incluindo a frase “responda SAIR”), usando `{nome}` para o nome
  da loja. Dá também para **gravar no cadastro de todas as lojas** pelo
  painel (digitando `TROCAR`), com backup automático das mensagens antigas
  no volume de dados da VPS — substitui o script Python no dia a dia.
- **Sem limpar banco na tela:** por decisão da Suelen em
  21/12/2026, não há cartão, botão nem rota para apagar o banco.

## Arquitetura (leve, para a VPS de 4 GB)

- **Node com uma única dependência** (driver `pg`; `painel/api/server.js`
  + HTML/CSS/JS em `painel/web/`). Desde a fase 1 (21/12/2026), tela e
  API são containers separados: **painel-web** (nginx, só estáticos +
  proxy `/api`, única porta do painel) e **painel-api** (regras,
  integrações e banco, sem porta no host; apelido de rede `painel` para
  webhook/workflow antigos). Banco só na rede interna `dados` (sem
  internet); WAHA e n8n independentes. A API só serve estáticos no
  fallback local `PAINEL_SERVIR_ESTATICO=true`.
- **Os dados moram no PostgreSQL** (decisão da Suelen em 21/12/2026:
  banco de dados de verdade, não arquivo): configuração viva (modo,
  interruptor de envios reais, pausa, agendamento, mensagem padrão),
  contatos, histórico, protocolos e sessões em tabelas, com migrations
  SQL numeradas em `painel/api/migrations/`. O banco só existe na rede
  interna do Docker, sem porta publicada; backup com
  `vps/backup-banco.sh` (ver `docs/INSTALACAO-VPS.md`).
- **O workflow obedece ao painel:** antes de qualquer envio, o código do
  workflow consulta `GET http://painel-api:8080/api/interno/config` (rede
  interna do Docker, com o token `PAINEL_TOKEN` do `.env`). Execução das 9h
  com agendamento desligado é ignorada; pausado não envia; o limite vem do
  modo escolhido no painel (teto de 15 continua no código); e **com o
  interruptor de envios reais desligado, a config entrega
  `simulacao: true`** mesmo em teste com 1/liberar 15 — nada sai.
- **Falha fechada:** se o painel estiver fora do ar, valem as variáveis do
  `.env`, que o instalador deixa em `SIMULACAO=true` — sem painel, nada é
  enviado. Todas as travas de sempre continuam no workflow (horário
  comercial, número esperado, marcação só depois do aceite do WAHA, pausa
  de 60–120s, parada no primeiro erro sério).
- **Histórico:** ao terminar (inclusive simulação, pausa e recusas), o
  workflow registra o resultado em `POST /api/interno/execucao`, com o mesmo
  token. Se o registro falhar, o envio não é desfeito — só falta a linha no
  histórico.
- **Executar agora:** o painel chama o webhook interno do workflow
  (`POST http://n8n:5678/webhook/cardgraf-executar`, com o token no
  cabeçalho, conferido pelo próprio workflow). Para o webhook e o
  agendamento funcionarem, o interruptor **Active** do workflow fica ligado
  no n8n — quem liga/desliga o envio das 9h é o painel, não esse
  interruptor.
- O `alternar-modo.sh` continua existindo como emergência pelo terminal,
  mas com o painel no ar quem manda é o painel: o script só faz efeito se
  o painel estiver parado.

## Resposta automática à prospecção

Pedido da Suelen em 20/12/2026. Arquitetura: **webhook do WAHA direto no
painel** (`POST /api/waha/webhook`, rede interna do Docker, token no
cabeçalho `x-webhook-token`), sem workflow novo no n8n — o painel já guarda
estado e histórico e já fala com WAHA e sistema de gestão. Para ligar o
webhook na sessão, rode `vps/configurar-webhook-waha.sh` na VPS depois de
conectar o WhatsApp; a resposta em si nasce **desligada** e quem liga é o
interruptor "Resposta automática" na tela inicial.

Máquina de estados por contato (telefone sem o nono dígito):

1. `aguardando_resposta` — recebeu a prospecção de verdade (execução real
   registrada no painel, ou loja marcada "Mensagem enviada" no sistema de
   gestão). Quem nunca recebeu prospecção **não** recebe resposta automática.
2. Primeira resposta → envia o "aguarde um momento, os nossos atendentes já
   irão lhe responder" pedindo o pedido, de onde é (cidade/bairro — sem dizer
   que é para calcular entrega) e se já possui a arte pronta; marca a loja
   como **Respondeu** no sistema de gestão; vira `aguardando_detalhes`.
   Texto editável na aba Mensagem (`{nome}` = nome da loja; vazio = padrão).
3. Resposta com os detalhes → gera **protocolo sequencial** (`CG-0001`, …),
   encaminha para o número da CardGraf (`ENCAMINHAMENTO_NUMERO` no `.env`,
   ou o número salvo no painel) a resposta do cliente, o WhatsApp dele e o
   protocolo; vira `encaminhado` e a automação não interfere mais — quem
   atende é humano.
4. `SAIR` em qualquer ponto antes do encaminhamento → marca **Sem interesse**
   e encerra, sem encaminhar.

Anti-loop: mensagens do próprio número, grupos, status e canais são
ignorados; mensagem duplicada do WAHA (mesmo id) não responde de novo.
Tudo fica registrado na aba Histórico, seção "Respostas da prospecção".

O destino do encaminhamento é resolvido pelo `check-exists` do WAHA
(com e sem o nono dígito), usando o `chatId` que ele devolver — nunca
montado como `telefone@c.us` na mão. Se o WAHA recusar o envio mesmo
assim, o aviso com protocolo fica guardado, o histórico registra a
falha (e o log do painel guarda o motivo devolvido pelo WAHA, sem
segredos), a tela inicial avisa quantos encaminhamentos estão
pendentes e a aba Histórico mostra o botão **"Reenviar
encaminhamento"** para tentar de novo com um toque.

### Testar o fluxo com um celular de casa

Pedido da Suelen em 20/12/2026: cartão **"🧪 Testar fluxo completo"** na
tela inicial. Ela digita um número (DDD + número, ex.: um celular de casa
— nenhum número de teste fica gravado no código nem no repositório),
confirma com um toque vendo o número formatado, e o painel envia a
mensagem de prospecção (a padrão salva, ou o texto padrão do código) para
esse número, registrando o contato como `aguardando_resposta`. A partir
daí é exatamente o fluxo real: ao responder, o celular recebe o "aguarde
um momento" com as 3 perguntas; ao mandar os detalhes, gera protocolo e
encaminha para o número da CardGraf, com o aviso marcado como
**🧪 TESTE do painel**.

Seguranças do teste: só atrás do login do painel; exige sessão WAHA
`WORKING` com o número conectado conferindo contra o `NUMERO_ESPERADO` e
o interruptor da resposta automática ligado (senão recusa explicando);
confere se o número de teste tem WhatsApp (com e sem o nono dígito);
recusa testar para o próprio número conectado. O teste **não conta no
limite de 15 nem nas enviadas hoje, não marca loja nenhuma no sistema de
gestão** (o contato de teste não tem loja) e **funciona fora do horário
comercial** — só para esse teste explícito, sem afrouxar a trava de
horário da prospecção de verdade. Repetir o teste no mesmo número reinicia
o contato para `aguardando_resposta`. Fica registrado no Histórico como
"🧪 teste iniciado" (o protocolo gerado é da sequência normal).

**Quando a sessão passar a ser o próprio número da CardGraf:** encaminhar
para si mesmo não faz sentido, então o painel detecta destino igual ao
número da sessão e **não envia** — a resposta fica só no painel (histórico +
contadores na tela inicial). Para voltar a receber aviso por WhatsApp,
configure um número alternativo no painel ou em `ENCAMINHAMENTO_NUMERO`.

## Sem opção de limpar banco

O painel não mostra cartão de "área de perigo" e a API não tem rota
de limpeza: `POST /api/banco/limpar` foi removida e responde 404,
mesmo logada. A limpeza dos dados operacionais ficou só como função
interna de manutenção fora da tela/API, com backup antes — ver
[`OPERACAO.md`](OPERACAO.md#limpeza-operacional-de-manutenção-fora-do-painel).

## Segurança do painel

- **Login próprio** (usuário `PAINEL_USUARIO`, padrão `admin`), senha
  guardada só como **hash scrypt** em `PAINEL_SENHA_HASH`, definida no
  instalador da VPS e digitada só lá. Sem hash configurado, o login nasce
  desativado.
- Sessão em cookie `HttpOnly` + `SameSite=Lax` (7 dias), `Secure` quando
  `PAINEL_COOKIE_SECURE=true` (obrigatório atrás de HTTPS público).
- **Limite de tentativas:** 5 senhas erradas do mesmo endereço bloqueiam o
  login por 15 minutos.
- Ações que mudam estado exigem o cabeçalho próprio do painel
  (`x-painel: 1`, proteção contra CSRF). Envio real não pede confirmação
  digitada (decisão de 20/12/2026): quem comanda é o interruptor de
  envios reais, atrás do login. Confirmação digitada só onde destrói ou
  reescreve cadastro: `TROCAR` (mensagem de todas as lojas). Limpar
  banco não é ação do painel.
- Toda resposta de erro da API usa o envelope `{ erro, codigo, campo? }`,
  com código estável em pt-BR (tabela no
  [`../README.md`](../README.md#envelope-de-erro)) — a tela mostra a
  mensagem e o campo, nunca só "algo deu errado".
- Nenhuma chave (WAHA, gestão, token interno) vai para o navegador; o
  painel lê WAHA/gestão no servidor. Nenhum segredo, IP ou dado de loja
  neste repositório.
- **2FA TOTP opcional** (cartão Segurança do Início): ativar exige a
  senha atual e confirmar com o primeiro código do aplicativo; gera 8
  códigos de recuperação de uso único (só os hashes ficam no banco,
  mostrados uma vez). Login só pede código se o 2FA estiver ativo
  (`2FA_NECESSARIO`/`2FA_CODIGO_INVALIDO`); desativar exige senha +
  código. Rotas: `GET /api/seguranca`,
  `POST /api/seguranca/2fa/iniciar|confirmar|desativar`.
- **Auditoria:** login (sucesso/falha, sem senha), logout,
  interruptores, modo, mensagem, anexo, listas, promoção, teste de
  fluxo, 2FA e alertas de saúde ficam na tabela `auditoria`
  (retenção de 5000 eventos), visíveis no Histórico e em
  `GET /api/auditoria`, sem senha, código ou conteúdo de mensagem.
- **Saúde:** cartão Saúde dos serviços no Início e `GET /api/saude`
  conferem banco, sessão WAHA, n8n e gestão, com alertas (sessão
  caída, número divergente, encaminhamento pendente,
  enviada-não-marcada, conversa travada, agendamento sem execução).
  `GET /healthz` é a versão mínima para o healthcheck do Docker.
  Sem canal externo: o alerta aparece no painel e na auditoria.

## Acessar do celular e de qualquer lugar

> **Decisão da Suelen em 20/12/2026: link público com login e HTTPS, sem
> Tailscale por enquanto** — abrir do celular ou de qualquer computador,
> como o painel do Sistema de Pedidos. A tela é responsiva (celular
> primeiro, grade larga no computador).

O painel escuta só em `127.0.0.1:8080` na VPS. WAHA e n8n **nunca** são
expostos; só o `painel-web` ganha caminho público.

### Recomendado: Cloudflare Tunnel + Access

Nenhuma porta aberta na VPS e só o e-mail dela passa pelo Access antes
do login do painel. Passo a passo completo, com o que depende dos
cliques dela na conta Cloudflare, em
[`ACESSO-PUBLICO-SEGURO.md`](ACESSO-PUBLICO-SEGURO.md) (serviço pronto
em `vps/compose.cloudflare.yaml`, hostname → `painel-web:80`).

### Escolhido em 25/12/2026: DuckDNS + Caddy (grátis, link fixo)

Decisão da Suelen em 25/12/2026: publicar agora com DuckDNS + Caddy,
sem domínio próprio e sem cartão; migrar para Tunnel + Access quando
registrar um domínio. Roteiro executável, nesta ordem:

0. **Antes de expor:** atualizar a VPS com o pacote atual
   (`./atualizar.sh`, inclui correção do backup e do alerta falso),
   rodar `./backup.sh` uma vez e conferir a Saúde verde; ativar o
   **2FA do painel** (cartão Segurança no Início) e guardar os 8
   códigos de recuperação fora do celular.
1. Criar um **subdomínio gratuito** apontando para o IP da VPS — por
   exemplo no [DuckDNS](https://www.duckdns.org) (grátis, login com
   Google/GitHub): algo como `cardgraf-painel.duckdns.org`. O IP fica só
   lá e no `.env` da VPS, nunca neste repositório.
2. No `.env` da VPS, gravar:
   - `PAINEL_DOMINIO=cardgraf-painel.duckdns.org` (o subdomínio criado)
   - `PAINEL_COOKIE_SECURE=true` (cookie de sessão só via HTTPS)
3. Liberar no firewall as portas **80 e 443 só para o proxy**
   (`ufw allow 80,443/tcp`). As portas do WAHA (3000), do n8n (5678) e do
   painel (8080) continuam fechadas para a internet.
4. Subir com o arquivo de acesso público que já vai no repositório:

   ```bash
   cd vps
   docker compose -f compose.yaml -f compose.publico.yaml up -d
   ```

   O **Caddy** (`vps/Caddyfile`) faz o proxy para o painel e obtém/renova
   o **certificado HTTPS sozinho** (Let's Encrypt, gratuito), com cabeçalhos
   de segurança (HSTS, sem iframe, sem revelar servidor).
5. Abrir `https://cardgraf-painel.duckdns.org` no celular ou computador e
   entrar com o login do painel. Dá para salvar como atalho na tela inicial
   do celular, igual a um aplicativo.
6. **Testes obrigatórios:** celular com **dados móveis** (Wi-Fi desligado)
   abre o link, pede senha + código do 2FA e mostra a Saúde; senha errada
   é recusada (5 erros bloqueiam 15 min); WAHA, n8n e banco **não**
   abrem pelo endereço público de jeito nenhum.
7. **Rollback (fechar o link):** `docker compose up -d` sem o
   `compose.publico.yaml` (o Caddy sai), `ufw delete allow 80,443/tcp`
   e voltar ao túnel SSH. Nada de dado se perde.

**Domínio próprio no futuro é só trocar o endereço:** comprar o domínio,
apontar um subdomínio dele (ex.: `painel.seudominio.com.br`) para o IP da
VPS, trocar `PAINEL_DOMINIO` no `.env` e recriar o Caddy. O painel, o
login e os dados não mudam nada.

### Segurança do acesso público (reforço)

Com link público, a senha do painel é a porta de entrada — por isso:

- **Senha forte e única** (mínimo 10 caracteres no instalador; use uma
  frase longa que só você sabe, diferente das outras senhas), guardada só
  como **hash scrypt** no `.env` da VPS.
- **Limite de tentativas com bloqueio temporário:** 5 senhas erradas do
  mesmo endereço bloqueiam o login por 15 minutos.
- **HTTPS obrigatório:** o proxy só serve o painel cifrado e redireciona
  HTTP para HTTPS; o cookie de sessão vai com `Secure` + `HttpOnly` +
  `SameSite=Lax`.
- **WAHA e n8n continuam só em `127.0.0.1`** — o proxy conhece apenas o
  painel. Quem varrer o endereço encontra uma tela de login, nada mais.
- Mesmo logada, o envio real só sai com o interruptor ligado e dentro das
  travas (horário, limite, número esperado); a troca da mensagem de todas
  as lojas continua exigindo digitar `TROCAR`.

### Migração futura para Tailscale (fechar a exposição pública)

Quando ela quiser, dá para fechar o link público e acessar só pela rede
privada, **sem mudar o painel** — é só trocar o caminho de acesso:

1. Criar conta em [tailscale.com](https://tailscale.com) (plano pessoal
   gratuito) e instalar na VPS (`curl -fsSL https://tailscale.com/install.sh | sh`,
   depois `tailscale up`), no celular e no notebook, todos na mesma conta.
2. Conferir o painel pelo endereço privado (`http://<nome-da-vps>:8080`
   com MagicDNS, ou o IP `100.x.y.z` do `tailscale status`), ainda com o
   login do painel por cima.
3. Fechar o público: subir só o compose principal
   (`docker compose up -d`, sem o `compose.publico.yaml` — o Caddy sai) e
   fechar 80/443 no firewall (`ufw delete allow 80,443/tcp`).
4. Opcional: apagar o subdomínio gratuito. `PAINEL_COOKIE_SECURE` pode
   voltar para `false`, porque o tráfego já vai cifrado pela rede
   Tailscale — ou ficar `true` se um dia voltar o link público.

### Emergência — túnel SSH

Sem subdomínio nem Tailscale, do notebook:
`ssh -L 8080:127.0.0.1:8080 root@IP` e abrir `http://localhost:8080`
(igual aos painéis do WAHA e do n8n).

## Testes

Três suítes (detalhe em [`TESTES.md`](TESTES.md)): unitários das regras
puras e DTOs (`painel/testes/unitarios.js`), banco/migrations contra
PostgreSQL temporário (`painel/testes/banco.js`, incluindo a
limpeza operacional interna preservando configuração e sessões) e o painel inteiro com mocks de
WAHA, gestão e n8n (`painel/testes/mock-e-teste.js`) — o guarda-chuva de
rotas: login/logout, resumo, fila, histórico, comandos e interruptores,
mensagem e aplicar em todas, resposta automática completa (inclusive
`@lid`, `SAIR`, falha e reenvio de encaminhamento), testar fluxo com as
recusas, ausência do cartão/rota de limpar banco, rotas internas
com token e webhook. Rota nova nasce com teste nessa suíte, entrada no
README e na coleção do Postman.

**Ainda falta na VPS de verdade (validação da dona):** estrutura
`api/` + `web/` reconstruída e aberta do celular pelo link público com
HTTPS, conferir que não há opção de limpar banco, conectar o
WhatsApp, importar o workflow, ligar o Active e repetir o ritual
simulação → teste com 1 → 15 pelo painel, ligando o interruptor de
envios reais só no teste com 1 em diante. Depois de ativado, o envio
diário é automático, sem confirmação digitada.

## Fora do escopo (por enquanto)

- Mais de um número de WhatsApp ou automações de clientes no mesmo painel.
- Substituir o sistema de gestão: cadastro e status das lojas continuam lá;
  o painel lê a fila e, na troca de mensagem, grava só o campo mensagem.
- Avisos push quando algo falhar (o alerta hoje é na tela, ao abrir).


## Anexo da mensagem e listas de promoção (21/12/2026)

- **Anexo:** aba Mensagem, imagem JPG/PNG/WebP ou PDF até 5 MB,
  validado por conteúdo em `api/lib/domain/anexos.js`; metadados na tabela
  `anexos` e arquivo no volume de dados (migrations `002`/`003`). Enviado com o texto como legenda via
  `sendImage`/`sendFile` do WAHA no teste de fluxo e no workflow da
  VPS (a config interna entrega o anexo ao workflow; reimportar o
  workflow depois de atualizar). Falha do anexo não marca como
  enviado e registra o motivo. Notebook sem painel: só texto.
- **Promoções:** aba Promoções, listas nomeadas com mensagem própria,
  números colados/CSV deduplicados sem o nono dígito
  (`api/lib/domain/promocoes.js`), anexo opcional por campanha e serviço
  `api/lib/services/servico-promocoes.js` com todas as travas e o limite de
  **15 envios/dia no total** (histórico em `promocoes_historico`, data
  de Recife). Opt-out permanente em `optouts`: SAIR vale mesmo com a
  resposta automática desligada, e a limpeza do banco preserva
  listas, anexos e opt-outs. Resposta a promoção entra na máquina de
  estados da resposta automática.
- Rotas: `POST /api/mensagem/anexo`, `POST /api/mensagem/anexo/remover`,
  `GET /api/mensagem/anexo/conteudo`, `GET`/`POST /api/promocoes`,
  `POST /api/promocoes/:id`, `/:id/excluir`, `/:id/executar` — todas
  atrás do login, DTO na fronteira e entrada no Postman.

## Fases 1/2/3 no painel (21/12/2026)

- **Início:** cartão **Hoje (limite global)** — prospecção + promoções
  somam no máximo 15/dia, com total e restantes; cartão **Funil**
  (enviadas → respostas → SAIR → protocolos → orçamentos → pedidos,
  com taxas); cartão **Alertas por e-mail** com botão de teste (Brevo;
  sem chave no servidor, o alerta fica no painel); aviso de
  **campanha pausada por SAIR** com botão de retomada manual.
- **Histórico:** **fila de envios** com estado de cada envio
  (`pendente/enviando/aceito/marcado/falhou/incerto`) e botões para
  resolver `incerto` sem reenviar; **quem pediu SAIR** (opt-out
  central, vale para prospecção e promoções); protocolos com botões
  **marcar orçamento/pedido** para o funil.
- **Mensagem:** menu numerado liga/desliga e texto; percentual e
  mínimo de envios da pausa automática por SAIR. Desligado o menu,
  vale o fluxo das 3 perguntas de sempre.
- **Promoções:** o limite mostrado é o global do dia (prospecção +
  promoções); reexecutar a mesma lista no mesmo dia não reenvia para
  quem já recebeu.

## Janela de envio e sessão do WhatsApp (21/12/2026)

- **Janela de envio configurável** (aba Início): dias da semana +
  hora de início/fim (Recife, horas inteiras), padrão seg–sáb
  8h–18h preservado, validação nomeando o campo, auditoria
  `janela_envio_salvar`. A reserva do limite global recusa fora da
  janela (`fora_da_janela`) para prospecção e promoções; a config
  interna expõe `janelaEnvio`/`dentroDaJanela` ao workflow, cujo
  cron virou diário às 9h ignorado fora da janela. Sem painel ou
  com configuração inválida, vale o padrão em simulação (falha
  fechada). Persistência em `config.janelaEnvio` na tabela
  `configuracao` existente, sem migration nova.
- **Cartão Sessão do WhatsApp**: status traduzido, número
  conectado/esperado e iniciar/parar (confirmação)/reiniciar/
  reconectar via `servico-sessao-whatsapp.js` →
  `POST /api/sessions/{session}/start|stop|restart`, atrás do login
  e do cabeçalho CSRF, com auditoria `sessao_whatsapp_<acao>`. QR
  Code em `GET /api/sessao-whatsapp/qr` (login + cabeçalho, imagem
  `no-store`, busca do WAHA com reserva para a rota antiga em 404);
  a tela busca via `fetch`→blob, nunca `<img src>` direto, e a
  chave do WAHA nunca chega ao navegador nem o QR a log/banco.
- **Plano B**: sessão persiste no volume `waha-sessions/`, entra só
  no backup criptografado e restaura com
  `vps/restaurar-sessao-waha.sh`; limite honesto na regra 67 de
  `REGRAS.md` e no passo a passo de `OPERACAO.md`.
