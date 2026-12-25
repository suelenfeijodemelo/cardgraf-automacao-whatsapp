# Acesso público seguro ao painel — Cloudflare Tunnel + Access (recomendado)

Como abrir o painel do celular ou de qualquer computador, com HTTPS e
uma **segunda porta de entrada** antes mesmo da tela de login do
painel — sem abrir nenhuma porta na VPS e sem expor WAHA, n8n ou o
banco. Este é o **caminho recomendado**; as alternativas que já
existiam (subdomínio + Caddy e túnel SSH) continuam documentadas no
fim deste guia e em [`PAINEL.md`](PAINEL.md).

> **O que depende da dona (cliques guiados depois):** tudo que é na
> conta Cloudflare dela — ter o domínio na conta, criar o túnel,
> copiar o token, criar a política do Access e conferir o e-mail.
> Nenhum desses cliques foi feito por esta documentação: o pacote só
> deixa o serviço `cloudflared` pronto no compose. Token, senha e
> e-mail real **nunca** vão para o repositório nem para o chat; o
> token é colado só no `.env` da VPS, na hora da ativação.

## Por que este caminho

| Caminho | Como chega | Portas abertas na VPS | Quem pode tentar o login |
|---|---|---|---|
| **Cloudflare Tunnel + Access (recomendado)** | O `cloudflared` na VPS disca **para fora** até a Cloudflare; o endereço público é um subdomínio do domínio dela, com HTTPS da Cloudflare | **Nenhuma** (só SSH, como já é) | Só o e-mail dela passa pelo Access (código por e-mail); depois ainda há o login do painel (+ 2FA opcional) |
| Subdomínio + Caddy (`compose.publico.yaml`, alternativa) | DNS aponta para o IP da VPS; Caddy faz proxy com certificado automático | 80 e 443 | Qualquer pessoa na internet chega à tela de login do painel |
| Túnel SSH (emergência/manutenção) | `ssh -L 8080:127.0.0.1:8080 root@IP` do notebook | Nenhuma (só SSH) | Só quem tem a chave SSH — mas só do notebook, não do celular |

Com o Tunnel + Access, o IP da VPS não aparece no DNS público, o
firewall continua só com SSH, e quem varrer o endereço encontra a
tela do Cloudflare Access — não a do painel. São **três camadas**:
Access (só o e-mail dela) → login do painel (senha com hash scrypt e
bloqueio de tentativas) → 2FA TOTP opcional do painel
([`GUIA-PAINEL.md`](GUIA-PAINEL.md)).

**Custo:** nenhum além da VPS, usando o plano gratuito do Cloudflare
Zero Trust para uma pessoa — **conferir na tela de planos na hora de
ativar**: se o painel pedir cartão ou plano pago, parar e decidir
antes de clicar (regra de custo zero do projeto). Se ela ainda não
tiver domínio próprio, registrar um é custo novo e decisão dela; sem
domínio na Cloudflare, o caminho continua sendo Caddy + subdomínio
gratuito ou túnel SSH.

## O que fica exposto (e o que nunca fica)

- **Expõe:** só o `painel-web` (tela + proxy `/api`), pelo hostname
  público do túnel, atrás do Access.
- **Nunca expõe:** WAHA (3000), n8n (5678), `painel-api` direto e o
  PostgreSQL. Não crie hostname público para nenhum deles, nem
  "temporário para testar". WAHA/n8n continuam só por túnel SSH.
- O serviço opcional já vai pronto em
  [`../vps/compose.cloudflare.yaml`](../vps/compose.cloudflare.yaml):
  imagem oficial `cloudflare/cloudflared`, sem porta publicada, na
  rede interna `app`, token lido do `.env`
  (`CLOUDFLARE_TUNNEL_TOKEN`). Sem o token no `.env`, o compose
  recusa subir nomeando a variável — falha fechada.

## Passo a passo (na conta dela, com cliques guiados)

Os nomes dos menus da Cloudflare mudam de tempos em tempos; a ordem
segura é sempre: **Access primeiro, hostname público depois** — assim
o endereço nunca existe aberto, nem por minutos.

### 0. Pré-requisitos

1. Conta Cloudflare da dona, com um domínio dela já ativo na conta
   (DNS gerenciado pela Cloudflare). É esse domínio que ganha o
   subdomínio do painel, por exemplo `painel.seu-dominio.com.br`
   (placeholder — o endereço real fica fora do repositório).
2. Painel já rodando na VPS pelo compose principal e acessível pelo
   túnel SSH (`http://localhost:8080`), com login conferido. Acesso
   público não conserta painel quebrado: primeiro o local, depois o
   público.
3. Um aplicativo autenticador no celular, se for ativar também o 2FA
   do painel (opcional, recomendado).

### 1. Ativar o Zero Trust e o login por código no e-mail

1. No painel da Cloudflare, abrir **Zero Trust** e escolher o plano
   **gratuito** (conferir o total: tem que ser zero; se pedir cartão
   ou upgrade, parar).
2. Na primeira vez, a Cloudflare pede um **nome de equipe** (vira o
   endereço da tela de login do Access). Escolher um nome simples e
   anotar fora do repositório.
3. Em **Integrations → Identity providers**, adicionar
   **One-time PIN** (código de uso único enviado por e-mail). É o
   método de entrada do Access: sem precisar de conta Google/empresa.
   O código vale poucos minutos e só é enviado para e-mail que a
   política permitir (passo 2).

### 2. Criar a política do Access (só o e-mail dela)

1. Em **Access controls → Applications**, criar uma aplicação do tipo
   **Self-hosted** (auto-hospedada) para o subdomínio escolhido
   (ex.: `painel.seu-dominio.com.br`), cobrindo o hostname inteiro.
2. Método de login: **One-time PIN**.
3. Política **Allow** com a regra **Include → Emails →** somente o
   e-mail dela. Nada de "qualquer e-mail do domínio", nada de país,
   nada de bypass. Sem política Allow que case, o Access nega todo
   mundo — inclusive ela, se o e-mail estiver digitado errado:
   conferir letra por letra antes de salvar.
4. Duração da sessão do Access: curta é mais seguro (ex.: 24 horas);
   ela refaz o código no e-mail quando expirar. O login do painel por
   dentro continua com a sessão própria dele.

### 3. Criar o túnel e pegar o token

1. Em **Networks → Tunnels** (em contas novas pode aparecer como
   **Networking → Tunnels / Published applications**), **Create a
   tunnel**, tipo **Cloudflared**, nome fácil de reconhecer (ex.:
   `cardgraf-painel-vps`).
2. Na tela de instalação do conector, escolher o ambiente **Docker**
   só para enxergar o comando — **não rodar o comando colado**: o que
   importa é o **token** (texto longo depois de `--token`). Ele é uma
   senha: quem tem o token roda um conector do túnel dela.
3. O token vai **direto para o `.env` da VPS** (passo 4), colado por
   ela no terminal da VPS. Não mandar pelo chat, não salvar em nota
   compartilhada, não commitar.

### 4. Ligar o conector na VPS

Na VPS, dentro da pasta `vps/` do pacote atualizado:

```bash
# Editar o .env (permissão 600) e acrescentar/ajustar só estas linhas:
#   CLOUDFLARE_TUNNEL_TOKEN=<token colado na hora, só aqui>
#   PAINEL_COOKIE_SECURE=true
docker compose -f compose.yaml -f compose.cloudflare.yaml up -d
docker compose -f compose.yaml -f compose.cloudflare.yaml ps
docker compose logs --tail=30 cloudflared
```

Esperado: `cloudflared` de pé e o túnel aparecendo como **Healthy**
no painel da Cloudflare. O cookie do painel passa a ser `Secure`
(só via HTTPS) — por isso o túnel SSH em `http://localhost` pode
pedir login de novo, sem quebrar nada.

Se o compose reclamar `defina CLOUDFLARE_TUNNEL_TOKEN no .env`, a
variável não entrou: conferir o nome exato no `.env` (sem aspas, sem
espaço depois do `=`) e rodar de novo. Token errado faz o
`cloudflared` reiniciar em loop com erro de autenticação no log —
gerar token novo no painel da Cloudflare (passo 7) em vez de insistir.

### 5. Publicar o hostname (só o painel-web)

1. De volta ao túnel criado, aba **Public Hostname** (ou **Routes →
   Published application**): **Add a public hostname**.
2. **Subdomain:** o nome escolhido (ex.: `painel`); **Domain:** o
   domínio dela na conta.
3. **Service:** tipo **HTTP**, endereço **`painel-web:80`**.
   - É o nome do serviço **dentro da rede do Docker**, na porta
     interna do nginx. `localhost:8080` aqui dentro aponta para o
     próprio container do `cloudflared` e dá erro 502 — é o erro mais
     comum deste passo.
   - Nunca `waha:3000`, `n8n:5678` ou `banco:5432`: só o painel-web
     ganha hostname.
4. Salvar. A Cloudflare cria o registro DNS do subdomínio apontando
   para o túnel, já com HTTPS. Não criar registro A para o IP da VPS
   para esse nome.

### 6. Testar de verdade (celular, fora da rede de casa)

1. No celular, com Wi-Fi desligado (dados móveis), abrir
   `https://painel.seu-dominio.com.br`.
2. Esperado, nesta ordem: tela do **Cloudflare Access** pedindo o
   e-mail → código chega no e-mail dela → tela de **login do painel**
   → (se o 2FA estiver ativo) código do aplicativo → painel com as
   abas e o cartão **Saúde dos serviços**.
3. Testar o caminho errado também: um e-mail que não é o dela **não**
   recebe código e não passa. Se passar, a política está errada —
   corrigir antes de usar.
4. Conferir no painel que WhatsApp, fila e histórico estão como pelo
   túnel SSH. Acesso público não muda modo nem interruptor: simulação
   continua simulação até o ritual
   ([`OPERACAO.md`](OPERACAO.md)).

### 7. Se algo der errado / desligar

- **Erro 502/503 no endereço público:** quase sempre o Service do
  hostname não é `painel-web:80`, ou o `painel-web`/`cloudflared`
  está parado. Conferir `docker compose ps` e os logs dos dois na
  VPS; pelo túnel SSH o painel tem que abrir antes de culpar o túnel.
- **Código do Access não chega:** conferir spam/lixo eletrônico,
  se o e-mail digitado é exatamente o da política e se o One-time PIN
  foi adicionado (passo 1). Pedir código novo invalida o anterior.
- **Token vazou ou trocou de VPS:** no painel da Cloudflare, abrir o
  túnel e **rotacionar/revogar o token**, colar o novo só no `.env`
  da VPS e recriar o `cloudflared`
  (`docker compose -f compose.yaml -f compose.cloudflare.yaml up -d`).
- **Desligar o acesso público:** subir sem o arquivo do túnel
  (`docker compose up -d` recria sem o `cloudflared`? Não: container
  antigo continua — remover com
  `docker compose -f compose.yaml -f compose.cloudflare.yaml stop cloudflared`
  e apagar o hostname/política na Cloudflare). O painel continua
  acessível pelo túnel SSH, sem perder dado nenhum.

## Alternativas que continuam valendo

- **Subdomínio + Caddy** (`vps/compose.publico.yaml` +
  `vps/Caddyfile`): para quando não há domínio na Cloudflare. Exige
  liberar 80/443 no firewall e o login do painel vira a primeira
  porta — por isso senha forte, bloqueio de tentativas e 2FA
  importam ainda mais. Passo a passo em
  [`PAINEL.md`](PAINEL.md#acessar-do-celular-e-de-qualquer-lugar).
  Não usar Caddy e Tunnel para o mesmo hostname ao mesmo tempo.
- **Túnel SSH:** manutenção e emergência (WAHA, n8n e painel), do
  notebook. Continua sendo o único caminho para WAHA/n8n.
- **Tailscale:** migração futura possível, documentada em
  [`PAINEL.md`](PAINEL.md); não é pré-requisito de nada aqui.

## Resumo do que depende dela

1. Domínio na conta Cloudflare dela (ou decidir registrar um — custo
   novo, decisão dela) e o subdomínio do painel.
2. Cliques do Zero Trust: plano gratuito, One-time PIN, aplicação
   Access só com o e-mail dela, criação do túnel e do hostname
   `painel-web:80`.
3. Colar o token só no `.env` da VPS e rodar o compose com o arquivo
   `compose.cloudflare.yaml` (comando no passo 4).
4. Teste no celular com dados móveis, incluindo o e-mail errado que
   não pode passar.
