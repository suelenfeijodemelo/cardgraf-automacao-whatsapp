# Erros reais e correções

Tudo aqui aconteceu de verdade entre 20 e 22/12/2026: instalação do
notebook e da VPS, atualização da VPS, estreia agendada e primeira
execução completa com 15 lojas enviadas e marcadas. Registrar para não
repetir — e para reconhecer
rápido se voltar. Cada erro traz sintoma, causa, correção e lição; o que
ainda depende de validação no aparelho real está marcado como pendente.

## 1. `process is not defined` (linha 6 do nó Code)

**Causa:** o código lia as variáveis com `process.env`, que não existe no
sandbox do Code node do n8n.

**Correção:** no n8n, variáveis de ambiente são **`$env`**:

```js
const env = $env;
```

## 2. `access to env vars denied`

**Causa:** no n8n 2.x, a leitura de variáveis de ambiente pelos nós é
bloqueada por padrão. E, no caso real, os containers em uso eram os antigos
(`waha`/`n8n` de semanas atrás), não a pilha nova do pacote — as portas já
estavam ocupadas, então as variáveis do pacote nunca tinham sido carregadas.

**Correção:** `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` — exatamente `false`
minúsculo, sem aspas — no ambiente do container, com o container **recriado**
para valer. Conferir com
`docker compose exec n8n printenv N8N_BLOCK_ENV_ACCESS_IN_NODE`.
No notebook da Suelen, quem resolveu foi o
`notebook/adaptar-containers-antigos.sh`, preservando os dados existentes.

## 3. `URLSearchParams is not defined` (linha 81)

**Causa:** o sandbox do Code node também não oferece `URLSearchParams`. O
erro, aliás, era sinal de progresso: variáveis lidas e login na gestão já
tinham passado; o workflow tropeçou ao montar a busca das lojas.

**Correção:** montar a query string na mão, com `encodeURIComponent`:

```js
const qs = 'tipo=WhatsApp&status=' + encodeURIComponent('Não contatado') + '&tamanho=100&pagina=' + pagina;
```

Ao editar o nó na mão, apagar a linha antiga inteira: um fragmento que sobrou
(`contatado', tamanho:'100', ...`) quebrou a sintaxe na tentativa seguinte.

## 4. Trava barrou o número certo (nono dígito)

**Sintoma:** execução real recusada com número conectado diferente do
esperado — mas era o mesmo número. O WhatsApp informou o número conectado
**sem o nono dígito**, enquanto `NUMERO_ESPERADO` estava com ele.

**Correção:** comparar ignorando o nono dígito dos dois lados:

```js
const semNono = (v) => { const d = String(v || '').replace(/\D/g, ''); return (d.length === 13 && d[4] === '9') ? d.slice(0,4) + d.slice(5) : d; };
```

Regra geral: número brasileiro no WhatsApp/WAHA pode estar guardado sem o
nono dígito. Vale para a trava de número e para a verificação de existência
(erro 5). Ao colar o bloco corrigido no nó, colar o bloco inteiro — apagar
uma linha junto gerou `meBruto is not defined` no caminho.

## 5. Primeira loja sem WhatsApp parava o teste

**Sintoma:** a primeira loja da fila não tinha WhatsApp (confirmado nas duas
formas do número, com e sem nono dígito) e o teste com limite 1 terminava
com `enviadas: 0`.

**Correção (pedido da Suelen):** tratamento para seguir para o próximo
número até completar o limite de envios:

- `check-exists` testa o número **com e sem** o nono dígito antes de concluir
  que não tem WhatsApp.
- Sem WhatsApp: resultado `pulado`, anotação “Sem WhatsApp confirmado” com
  data no cadastro, status continua “Não contatado”, lote segue.
- Reserva de candidatas maior que o limite (teste de 1 → até 15 candidatas;
  modo 15 → até 85; fórmula `Math.min(100, LIMITE * 5 + 10)`).
- Pausa de 60–120s só **entre envios reais**, não depois de número pulado.
- Erro sério de envio continua parando o lote.

Com isso, o teste real com limite 1 enviou e marcou na noite de 20/12/2026.

## 6. HTTP 403 ao trocar a mensagem de todas as lojas

**Sintoma:** `scripts/trocar-mensagem-todas.py` parou no login com HTTP 403 a
partir do notebook, embora o mesmo login funcionasse dentro do n8n. Nada foi
trocado.

**Hipótese:** bloqueio da Cloudflare ao script Python por se apresentar como
robô. O script foi ajustado para enviar `User-Agent` de navegador, `Accept`,
`Origin` e `Referer` do sistema de gestão, e para mostrar o motivo devolvido
em caso de nova falha.

**Estado:** troca ainda não concluída; próxima tentativa é rodar o script de
dentro da VPS (outro IP), antes de liberar os 15. Até lá, sai a mensagem
antiga personalizada por loja.

## 7. Armadilhas de operação (não são bugs do código)

- **OUTPUT antigo:** depois de corrigir o nó, o painel continua mostrando a
  execução anterior até clicar em **Execute step** de novo. “O erro continua”
  geralmente é isso.
- **`Succeeded` ≠ enviou:** só significa que o workflow terminou. O resultado
  está no OUTPUT (`ok`, `simulacao`, `enviadas`, loja a loja).
- **Página do n8n “Offline” / “Lost connection”** no meio da execução: não
  reexecutar antes de conferir Executions, WhatsApp e sistema de gestão.
- **n8n recriado demora a voltar:** “A conexão foi reiniciada” logo após o
  `alternar-modo.sh` é o container subindo; esperar ~20s e abrir
  `http://localhost:5678`.
- **Sessão WAHA `STOPPED` não está travada:** sessão nova nasce parada;
  clicar no play ▶ até `SCAN_QR_CODE`.
- **Arquivo de ambiente na lixeira:** o `.env-cardgraf` chegou a ir para a
  lixeira junto com uma cópia antiga da pasta e foi recuperado de lá. O
  arquivo de ambiente mora na pasta do ambiente e não deve ser apagado —
  sem ele, os scripts não têm login nem variáveis.
- **Aspas faltando no instalador:** a cópia inicial do `notebook/instalar.sh`
  tinha uma aspa faltando na linha `WAHA_SESSION` (compensada por uma aspa a
  mais na linha seguinte). Corrigido na montagem deste repositório em
  20/12/2026 e registrado no `CHANGELOG.md`.

- **Hash da senha do painel quebrado pelo Compose (VPS, 20/12/2026):** o
  hash era gravado no `.env` como `scrypt$salt$hash` e o Docker Compose
  interpretava os trechos `$salt...`/`$hash...` como variáveis, avisando
  "variable is not set" e entregando o hash mutilado ao painel — login
  quebrado mesmo com a senha certa. Correção na raiz: o formato virou
  `scrypt:salt:hash` (sem `$`) no instalador, no `gerar-hash.js` e na
  verificação do painel, que ainda aceita o formato antigo na leitura.
  Para VPS já instalada, `vps/corrigir-hash-painel.sh` converte a linha
  existente sem trocar a senha (com backup do `.env`) e recria o painel.
  Lição: valor gravado em `.env` do Compose não pode conter `$` sem escape.

- **Painel em Restarting com EACCES (VPS, 20/12/2026):** o container do
  painel subia, caía e tentava de novo; o log mostrava
  `Error: EACCES: permission denied, open '/app/server.js'`. Causa: os
  arquivos do projeto foram gerados com permissão restrita (660) e o zip
  preservou isso; dentro da imagem, o usuário `node` (sem privilégio, de
  propósito) não conseguia ler o próprio código. Correção na raiz: o
  `painel/api/Dockerfile` copia com `COPY --chown=node:node` e roda
  `chmod -R a+rX /app`, então a leitura não depende mais da permissão de
  origem; os arquivos do repositório/zip também passaram a ir legíveis
  (644/755). Para a VPS já instalada: atualizar o projeto e reconstruir
  só o painel (`docker compose up -d --build painel` na pasta `vps/`).
  Lição: imagem que roda como usuário sem privilégio tem que garantir a
  leitura dos próprios arquivos no build, não confiar na permissão da
  máquina que gerou o pacote.

- **Resposta automática não disparou no teste real (VPS, 20/12/2026
  23h36):** a prospecção de teste chegou ao celular de casa, a pessoa
  respondeu, o WAHA entregou o webhook ao painel com HTTP 200 (confirmado
  nos logs do WAHA) — e nada aconteceu, sem registro nenhum. Causa: o
  WhatsApp trocou o identificador das conversas diretas; a mensagem
  recebida vem de `123456789012345@lid` (identidade oculta), não mais de
  `5581...@c.us`, e o painel ignorava em silêncio tudo que não terminava
  em `@c.us`. Correção: aceitar `@lid` (e `@s.whatsapp.net`) resolvendo o
  telefone real em camadas — campos alternativos do payload
  (`_data.key.remoteJidAlt`, `senderPn`, `_data.Info.SenderAlt`, conforme
  a engine) e a Lids API do WAHA (`GET /api/{session}/lids/{lid}` →
  `{lid, pn}`); casar também pelo `@lid`/`chatId` guardado no envio do
  teste; responder para o mesmo identificador de onde a mensagem veio.
  Grupos, canais, status/broadcast e mensagem própria continuam
  ignorados. E toda mensagem ignorada agora deixa rastro no log do
  painel (`[resposta-automatica] mensagem ignorada: <motivo> (remetente
  ***1234@lid)`), sem gravar o conteúdo — silêncio nunca mais.
  Lição: identificador de remetente do WhatsApp não é telefone; tratar
  `@lid` como identidade de primeira classe e logar o motivo de cada
  descarte.

- **Abas Início/Fila fora da tela no notebook (erro real, 20/12/2026):**
  no Firefox do notebook, a barra inferior do painel mostrava só
  Histórico e Mensagem, mesmo com zoom em 20% — sem caminho de volta
  para a tela inicial. A centralização da barra em telas largas usava
  `left: 50%` + `transform: translateX(-50%)`, frágil e dependente de
  contexto de posicionamento. Correção: barra fixa com `left/right: 0`,
  `width: 100%`, `max-width: 560px` e `margin-inline: auto` (sem
  transform), colunas `repeat(4, minmax(0, 1fr))` e botões com
  `min-width: 0` e fonte `clamp(13px, 3.5vw, 16px)` — as 4 abas sempre
  visíveis e clicáveis, sem rolagem horizontal, em celular e computador.
  Arquivos estáticos agora vão com `Cache-Control: no-store` e versão na
  URL (`style.css?v=...`), para o navegador não segurar CSS antigo após
  atualizar o painel. Lição: navegação principal não pode depender de
  transform para caber na tela; conferir no aparelho real.

- **Encaminhamento para o número da CardGraf recusado com HTTP 500
  (erro real, VPS, 20/12/2026 23:59):** depois da correção do `@lid`, a
  resposta automática funcionou no teste com o celular de casa — o
  "aguarde um momento" chegou e os detalhes voltaram —, mas o aviso com
  protocolo não chegou ao WhatsApp da CardGraf. O log do painel mostrava
  só `Erro na resposta automática: WAHA recusou o envio (HTTP 500)`, duas
  vezes (a segunda era a retentativa do webhook, que caía em "mensagem já
  processada"), sem o motivo que o WAHA devolveu. Causa provável: o
  encaminhamento montava o destino como `telefone@c.us` direto, sem
  conferir existência/formato — diferente do "Testar fluxo", que já
  resolvia pelo `check-exists`. O identificador aceito nem sempre é o
  telefone digitado (nono dígito/@lid). Correção: todo envio por telefone
  sem chatId conhecido resolve antes pelo `check-exists` (com e sem o
  nono dígito) e usa o `chatId` retornado; número sem WhatsApp confirmado
  não é tentado. O corpo do erro do WAHA agora vai para o log do painel
  (`[waha] envio recusado (HTTP 500) para ***1111@c.us: <motivo>`), com
  segredos removidos e dígitos mascarados. E a falha não perde mais o
  aviso: o protocolo é gerado, o histórico registra
  `encaminhamento_falhou`, o aviso fica guardado no contato e a aba
  Histórico mostra **"Reenviar encaminhamento"** (a tela inicial avisa os
  pendentes) — reenvio atrás do login, resolvendo o destino de novo.
  Lição: destino de WhatsApp se resolve pela API, nunca se monta na mão;
  e erro de envio sem o corpo da resposta é diagnóstico cego.

## 8. Erros de operação da noite na VPS (20/12/2026)

- **Containers antigos e portas ocupadas (notebook):** o pacote previa
  subir WAHA/n8n novos, mas o notebook já tinha `waha` e `n8n` rodando
  havia semanas nas mesmas portas — a pilha nova nunca subiu e as
  variáveis do pacote não existiam no ambiente em uso (foi o que
  apareceu como erro 2). Decisão da Suelen: manter os antigos, que têm
  coisas dela. Correção: `notebook/adaptar-containers-antigos.sh`
  adapta ao redor do que existe (mesmo volume, rede do WAHA, variáveis
  em arquivo próprio), sem apagar nada. Lição: antes de entregar pacote
  para a máquina dela, perguntar o que já roda lá (containers, portas,
  scripts). Diagnosticar: `docker ps` e conferir quem escuta nas portas
  antes de instalar.

- **Comando do túnel SSH com portas invertidas (erro do assistente):**
  o comando passado foi `-L 3000:127.0.0.1:3001`, ou seja, porta local
  3000 apontando para a 3001 da VPS, onde nada escuta — o navegador
  mostrou "A conexão foi reiniciada". O certo é porta do notebook
  primeiro, porta da VPS depois: `-L 3001:127.0.0.1:3000` (local 3001
  porque o notebook já tem WAHA na 3000; idem `-L 5679:127.0.0.1:5678`
  para o n8n). Lição: em `-L`, a ordem é `local:destino:porta-remota`;
  conferir o comando antes de passar, principalmente quando as portas
  locais precisam diferir das remotas.

- **WAHA dashboard "No connected server" e login desconhecido:** ao
  abrir o dashboard pela primeira vez, ele pediu usuário/senha (usuário
  `admin`, senha gerada pelo instalador e guardada só no `.env` da VPS)
  e depois mostrou "1 not connected": o painel do WAHA precisa conectar
  no próprio servidor com a chave da API (`WAHA_API_KEY` do `.env`),
  preenchendo nome e URL `http://localhost:3001` (pelo túnel). O aviso
  de conexão `http` insegura é esperado nesse caminho: o tráfego vai
  dentro do túnel SSH criptografado. Lição: documentar o primeiro
  acesso inteiro (login, conectar servidor, chave), não só "abra o
  dashboard". As senhas se pegam no terminal da VPS
  (`grep WAHA_DASHBOARD .env`), nunca pelo chat nem por print.

- **Sessão `STARTING` e erro de screenshot:** ao criar a sessão
  `default`, o dashboard mostrou erro ao capturar a tela do WhatsApp
  interno. Não era falha: a sessão estava iniciando (`STARTING`) e o
  navegador interno ainda não tinha acordado. Esperar ~30s e atualizar
  a lista até `SCAN_QR_CODE`/`WORKING`. Lição: estado transitório do
  WAHA se espera, não se corrige; só investigar se passar de alguns
  minutos.

- **Zip descompactado dentro da pasta `vps/`:** o `unzip` foi rodado de
  dentro de `cardgraf-automacao-whatsapp/vps/`, criando
  `vps/cardgraf-automacao-whatsapp/...` (pasta dentro de pasta) e os
  comandos seguintes não acharam os scripts novos
  (`configurar-webhook-waha.sh: No such file or directory`). Correção:
  sempre `cd ~` antes de `unzip -o`, para sobrescrever o projeto no
  lugar certo, preservando o `.env` (que o zip não traz). Lição:
  comando de atualização começa voltando para a pasta inicial; e "inflating"
  na tela é só o unzip listando os arquivos extraídos, comportamento
  normal.

- **Usuário errado no login do painel (confusão de telas):** a tela de
  login do painel recusou com "Usuário ou senha incorretos" porque foi
  digitado o usuário do sistema de gestão. São três logins diferentes:
  gestão (lojas/mensagens), painel da automação (usuário `admin`, senha
  criada na instalação da VPS) e WAHA dashboard (usuário `admin`, senha
  gerada no `.env`). Correção: nomear cada tela e cada login pelo que
  são ao orientar; o painel mostra o nome do sistema no topo para
  diferenciar. Lição: quando há vários sistemas parecidos, dizer sempre
  "este login é o do painel, não o da gestão".

- **Senha do painel esquecida (21/12/2026):** ao abrir o painel pelo
  túnel, a dona não lembrava a senha criada na instalação. Não havia
  recuperação na tela — de propósito, porque quem redefine precisa já
  ter acesso à VPS por SSH — mas também não havia um caminho simples
  documentado, e editar `PAINEL_SENHA_HASH` na mão repetiria o risco
  do hash quebrado pelo Compose. Correção:
  `vps/redefinir-senha-painel.sh` pede a nova senha duas vezes sem
  aparecer (mínimo de 10), gera o hash scrypt `scrypt:salt:hash` sem
  `$`, faz backup do `.env` com permissão `600`, troca somente
  `PAINEL_SENHA_HASH`, recria somente o `painel-api` e nunca imprime
  senha/hash; se algo falhar, mantém ou restaura a configuração
  anterior. O 2FA, se ativo, não é desligado pela troca. Lição:
  recuperação de acesso se documenta antes de precisar, e a senha
  nova vai para gerenciador de senhas — nunca para o chat.

- **Encaminhamento não configurado na hora do teste:** no primeiro
  teste de fluxo que respondeu, os detalhes chegaram antes de o número
  de encaminhamento ser salvo na aba Mensagem — o protocolo foi gerado
  e ficou só no painel, sem aviso no WhatsApp da CardGraf. Não é bug:
  sem destino configurado, o painel guarda e avisa na tela inicial
  ("Encaminha para: não configurado"). Correção de processo: configurar
  o encaminhamento **antes** de testar; e, com a correção do erro de
  HTTP 500 acima, aviso sem destino também fica pendente com botão de
  reenvio no Histórico. Lição: conferir a linha "Encaminha para" na
  tela inicial antes de qualquer teste ou liberação.

- **Mensagem antiga ainda nas lojas:** a troca da mensagem de todas as
  lojas (erro 6) não foi concluída, então a prospecção — inclusive o
  teste real com limite 1 no notebook — saiu com a mensagem antiga
  personalizada por loja, não com o texto novo genérico aprovado.
  Pendente: rodar a troca pela aba Mensagem do painel ou pelo script
  de dentro da VPS, com backup, e conferir em simulação antes de
  liberar os 15. Lição: texto aprovado ≠ texto gravado; conferir a
  mensagem que a simulação mostra antes de envio real.

## 9. Atualização da VPS: tag do WAHA inexistente e 404 na raiz (21/12/2026)

### 9a. `devlikeapro/waha:2025.10.4` não existe — e o painel antigo já tinha sido removido

**Sintoma (02:41):** rodando `./atualizar.sh` na VPS, o script removeu
o container antigo `cardgraf-painel` e em seguida falhou ao subir o
painel novo: a imagem fixada `devlikeapro/waha:2025.10.4` retornou
`not found`. A VPS ficou sem painel até ela ajustar o `.env` na mão
(`WAHA_IMAGE=devlikeapro/waha:latest`,
`N8N_IMAGE=n8nio/n8n:stable`,
`POSTGRES_IMAGE=postgres:16.4-alpine`) e rodar de novo — aí concluiu,
com os 5 containers de pé.

**Causa (duas, juntas):**

1. **Tag fixada sem conferir existência.** As tags versionadas do
   WAHA têm o formato `latest-AAAA.M.D` (ex.: `latest-2026.11.1`,
   que existe); data pura (`2025.10.4`) nunca existiu. A pinagem foi
   escrita de cabeça, sem conferir no registro.
2. **Remover antes de validar.** O `atualizar.sh` construía o painel
   e removia o container antigo antes de qualquer conferência das
   imagens externas. Como o `painel-api` depende do serviço `waha`
   (`depends_on`), a subida tentou baixar a imagem inexistente só
   depois da remoção — o erro apareceu no pior momento possível.

**Correção:**

- Padrão corrigido para a tag real `devlikeapro/waha:latest-2026.11.1`
  no `vps/compose.yaml`, no `notebook/compose.yaml`, no `.env.example`
  e no instalador do notebook (x86_64; ARM mantém a variante `arm`,
  sem pinagem conferida). As demais tags fixadas foram conferidas e
  são reais: `n8nio/n8n:1.123.104`, `postgres:16.4-alpine`,
  `nginx:1.27.3-alpine`, `node:22.14-alpine`, `caddy:2.8.4-alpine`,
  `cloudflare/cloudflared:2025.11.1`.
- **Sem upgrade surpresa:** quem já roda outra versão (inclusive o
  `latest`/`stable` que ela colocou para destravar) trava
  `WAHA_IMAGE`/`N8N_IMAGE`/`POSTGRES_IMAGE` no `.env` na versão que já
  roda — `docker inspect cardgraf-waha --format '{{.Config.Image}}'`
  (idem `cardgraf-n8n`/`cardgraf-banco`) — e trocar de versão continua
  sendo decisão separada, com rollback.
- **Pré-voo no `atualizar.sh`:** antes de parar/remover qualquer coisa
  (e antes de subir o banco), o script guarda a referência de
  rollback, resolve as imagens com `docker compose config`,
  confere/baixa as imagens externas (waha, n8n, banco; já estando na
  máquina, não baixa de novo) e constrói `painel-api`/`painel-web`.
  Imagem inexistente ou build quebrado para ali, nomeando a imagem e
  a correção, com tudo que funciona ainda de pé. A remoção do
  `cardgraf-painel` antigo só acontece depois do pré-voo e do backup.
- Teste com stub de Docker em `painel/testes/falhas.js` provando que
  imagem inexistente (e build quebrado) para antes de remover
  `cardgraf-painel`, e que o caminho feliz segue.

**Lição:** tag fixada se confere no registro antes de gravar no
compose — formato plausível não é tag existente. E script de
atualização valida tudo que pode falhar (imagens, build) **antes** de
remover/parar o que está funcionando: remover é o último passo, não o
primeiro.

### 9b. Raiz do painel em 404 do nginx logo após atualizar

**Sintoma (02:47):** com os 5 containers de pé,
`http://localhost:8080/` respondia **404 do nginx 1.27.3** — a tela
não abria, embora a API estivesse saudável.

**Causa:** `painel/web/nginx.conf` tinha `try_files $uri =404` sem
`$uri/`. Para a raiz `/`, o `$uri` casa com o diretório, mas sem
`$uri/` o nginx nunca aplica o `index index.html` e cai direto no
`=404`. Arquivos nomeados (`/app.js`, `/style.css`) funcionavam, e o
`/healthz` (proxy para o `painel-api`) respondia — por isso o
`atualizar.sh`, que só esperava o `/healthz`, deu a atualização como
pronta com a tela quebrada.

**Correção:** `try_files $uri $uri/ =404` (a raiz serve o
`index.html`; asset que não existe continua 404 de propósito, sem
fallback que esconda arquivo quebrado) e o `atualizar.sh` passou a
esperar a **raiz `/` e o `/healthz`** antes de dizer "pronto". Teste
em `painel/testes/falhas.js` simulando a semântica do `try_files`
contra os arquivos reais da tela: `/` → 200, `/app.js` → 200, asset
ausente → 404, `/api/` continua proxied para o `painel-api`.

**Lição:** conferir saúde não é conferir a tela: a verificação de
"subiu" tem que pedir a página que a pessoa abre (`/`), não só o
endpoint de saúde da API atrás do proxy.

**Estado:** a VPS dela já está funcionando com os ajustes que ela fez
no `.env`; nada urgente. O pacote corrigido é para a próxima
atualização — aí o pré-voo confere as imagens antes de qualquer
remoção, e vale travar as `*_IMAGE` nas versões que já rodam em vez
de `latest`/`stable`. Validação pendente dela: abrir a raiz do painel
após a próxima atualização e confirmar a tela (não só os containers).

## 10. Alerta "execução agendada não rodou" na estreia (21/12/2026 04:40)

- **Sintoma:** ao ligar o agendamento de madrugada, antes do primeiro
  disparo das 9h, chegou o e-mail "[CardGraf SG] Execução agendada
  não rodou" dizendo que não havia execução nas últimas 26h. Era
  falso positivo: ainda não era hora de rodar.
- **Causa:** a saúde cobrava pela **idade da última execução**
  (> 26h ou nenhuma), sem saber quando o agendamento foi ligado nem
  quais dias a janela configurada inclui. Na estreia não existe
  execução anterior, e fora dos dias da janela (ex.: domingo no
  padrão seg–sáb) nenhum disparo é devido — nos dois casos a regra
  antiga alertava sem falha nenhuma.
- **Correção:** ligar o agendamento grava `agendamentoAtivadoEm` na
  configuração (repetir o comando já ligado não reinicia; desligar
  limpa). A saúde só cobra depois do **primeiro disparo das 9h após
  ligar, nos dias da janela configurada, + margem de 2h** para a
  execução rodar e ser registrada; depois disso, cobra o último
  disparo devido na janela, exigindo execução registrada a partir
  dele. Agendamento ligado antes do campo existir ganha a graça da
  primeira conferência após a atualização, gravada para não
  reiniciar a cada leitura. Se 9h estiver fora da janela, nenhum
  disparo é devido e esse alerta não dispara (a tela já avisa que o
  agendamento não envia assim).
- **Lição:** alerta de ausência precisa conhecer o horário esperado
  e desde quando ele é devido; "faz tempo que não roda" sem agenda
  vira falso positivo justamente na estreia, quando a confiança no
  alerta está sendo construída. Testes de regressão em
  `painel/testes/falhas.js` (estreia às 04:40, margem, falha real
  depois da margem, janela de um dia só, legado sem data) e
  `painel/testes/unitarios.js` (último disparo devido).

## 11. Estreia enviou 1 loja e parou: timeout de 60s do Code (21/12/2026 09:00)

- **Sintoma:** primeira execução real agendada (modo Liberar 15) enviou
  para 1 loja e morreu em 1m0,452s com `Problem in node 'Buscar, enviar
  e marcar': Task execution timed out after 60 seconds`. Nenhuma
  execução foi registrada no painel (o registro era só no fim do lote),
  e os alertas de "agendamento não rodou"/backup seguiram repetindo.
- **Causa:** a pausa de 60–120s entre envios era um `setTimeout` **dentro**
  do Code node. A task do Code no n8n tem limite de 60s: a primeira
  pausa já estourava o limite, sempre — em simulação e no teste com 1
  não aparecia porque não há pausa depois do único envio.
- **Correção:** pausa fora do Code, nos dois workflows (VPS e notebook).
  Cada volta do Code envia **no máximo 1 loja**, devolve
  `pausaSegundos` (60–120s sorteados) e o nó **Pausa entre envios
  (Wait)** espera antes de voltar ao Code (IF "Continuar após a
  pausa?"). O estado da volta (limite da execução, enviadas, ids já
  processados) viaja assinado com segredo do `.env` (SHA-256 embutido;
  volta forjada pelo webhook é recusada). Todas as travas são
  reconferidas a cada volta (painel, janela, pausa, limite global,
  opt-out, fila idempotente, número esperado); cada volta registra só
  os resultados dela no painel (resposta automática e enviadas-hoje sem
  duplicar). Teto por volta (20 resultados ou 45s) evita estourar os
  60s com muitas lojas puladas seguidas. `executionTimeout` do workflow
  em 7200s cobre as pausas do Wait. De quebra, a conexão do agendamento
  apontava para um nome de nó antigo e foi corrigida.
- **Reexecutar sem duplicar:** a loja já enviada está marcada "Mensagem
  enviada" na gestão e na fila/limite do painel; reimportar o workflow
  corrigido, publicar e executar de novo no mesmo dia envia só para as
  próximas, até completar o limite global de 15/dia (a já enviada
  conta). Não reexecutar a execução antiga com erro.
- **Lição:** espera longa nunca dentro do Code node — quem espera é o
  nó Wait. Limite de task (60s) é teto de desenho: cada volta do Code
  precisa caber nele com folga, inclusive no caminho das puladas.
  Testes em `painel/testes/workflow.js` (estrutura/paridade dos dois
  workflows + comportamento com HTTP falso: limite 3 um por volta sem
  duplicar, teste com 1 sem loop, limite global parando em 2).
  Validação pendente dela: reimportar na VPS, publicar e conferir a
  execução completa no painel/n8n.

## 12. "Executar agora" com HTTP 404: Path do webhook importado virou UUID (21–22/12/2026)

- **Sintoma:** workflow novo importado e **Published** no n8n da VPS, mas o
  botão **Executar agora** do painel recusava com `O n8n recusou a execução
  (HTTP 404)`. Reiniciar o n8n e arquivar os workflows das tentativas não
  resolveu.
- **Causa:** ao importar, o n8n trocou o **Path** do nó Webhook
  "Executar pelo painel" por um UUID aleatório, embora o arquivo traga
  `cardgraf-executar`. O painel chama `POST /webhook/cardgraf-executar`;
  como nenhum workflow publicado escutava esse caminho, o n8n respondia
  404. Workflow Published não basta: o Path precisa conferir.
- **Correção:** abrir o nó "Executar pelo painel" (clique duplo), apagar o
  UUID do campo **Path**, escrever `cardgraf-executar` e **publicar de
  novo**. Em 22/12/2026, depois disso, a execução completa rodou: 15
  lojas enviadas e marcadas, uma por volta com pausa no nó Wait, sem
  erro — validação real da correção do erro 11.
- **Lição:** toda importação/reimportação de workflow inclui conferir o
  Path do nó Webhook antes de publicar, não só no JSON. Roteiro em
  `docs/INSTALACAO-VPS.md` ("Conectar, importar e ritual").

## Estado em arquivo em vez de banco de dados (decisão corrigida)

- **O que aconteceu:** o painel nasceu guardando configuração,
  histórico, contatos, protocolos e sessões num arquivo `estado.json`
  no volume de dados. Funcionava, mas não é o padrão do Sistema de
  Pedidos e concentra tudo num arquivo só: sem consulta SQL, sem
  transação de verdade e com backup manual do arquivo inteiro.
- **Correção (decisão da Suelen em 21/12/2026: "precisa ser adicionado
  banco de dados, não pode ficar em um arquivo"):** PostgreSQL como
  serviço `banco` do compose da VPS, só na rede interna, com migrations
  SQL numeradas (`painel/api/migrations/`, controle em
  `schema_migrations`), tabelas próprias para configuração, contatos,
  respostas, execuções, mensagens processadas, sessões e sequência de
  protocolo, gravação transacional e importação automática e
  idempotente do `estado.json` antigo com backup do arquivo. Sem banco
  o painel não sobe e o erro nomeia a causa — nada de voltar para
  arquivo em silêncio. Atualização da VPS já instalada com
  `vps/atualizar-banco.sh`, sem derrubar WAHA/n8n; backup e restauração
  com `vps/backup-banco.sh` e `vps/restaurar-banco.sh`.
- **Lição:** estado que importa (histórico, protocolo, sessão) nasce em
  banco de dados com migration numerada, igual ao Sistema de Pedidos;
  arquivo JSON serve para backup/exportação, não como fonte da
  verdade. Dependência nova (driver `pg`) só com justificativa
  registrada em `docs/ARQUITETURA.md`.

## Pendente de validação dela (não dar como resolvido)

- Repetir o teste de fluxo após a correção do encaminhamento e
  confirmar o aviso com protocolo chegando no WhatsApp da CardGraf.
- Conferir as 4 abas do painel no notebook após a correção de layout.
- Troca da mensagem de todas as lojas e conferência em simulação.
- ~~Importar o workflow na VPS, ritual simulação → teste com 1 → 15~~ — feito: execução completa com 15 lojas enviadas e marcadas em 22/12/2026 (erro 12).
- Endereço público do painel (subdomínio + HTTPS) e teste no celular.
- Atualização para o PostgreSQL na VPS (`./atualizar-banco.sh`):
  conferir banco `healthy`, logs do painel (migration + importação do
  estado antigo) e que configuração/histórico continuam no painel.
  Neste ambiente o banco foi testado contra PostgreSQL temporário
  (pg-mem), não contra o Docker real da VPS.
- Estrutura profissional `painel/api/` + `painel/web/` (21/12/2026):
  reconstruir só o painel na VPS e conferir as 4 abas, login e resumo
  no celular e no computador — caminho de arquivo novo só se prova no
  servidor dela (a lição do EACCES acima vale aqui também: conferir
  permissão de leitura na imagem).
- Retirada do limpar banco (21/12/2026): a dona pediu para tirar a
  opção visível; cartão, botão, DTO, serviço e rota foram removidos e
  a limpeza ficou só como manutenção interna fora da tela/API.
  Conferir na VPS/celular que a aba Início não mostra mais a opção.
- Envelope de erro `{ erro, codigo, campo? }` (21/12/2026): conferir
  na tela uma recusa real (ex.: campo errado na aba Mensagem) mostrando
  a mensagem com o campo, sem "algo deu errado".

## Como o código foi testado antes do uso real

- JSON dos workflows validado; scripts shell com `bash -n`; sintaxe do nó
  Code conferida.
- Lógica da simulação testada com mocks, sem rede e sem envio: selecionou
  exatamente 15 lojas válidas e ignorou loja sem telefone.
- Script de troca de mensagem testado com API falsa local (7 lojas: backup,
  conferência da primeira, 7 de 7 atualizadas).
- Depois, os testes reais no notebook: simulação com 15 lojas e teste com 1
  envio, ambos em 20/12/2026.

## Armadilhas do acesso público (Cloudflare Tunnel + Access) — preventivo

Ainda não aconteceram aqui; ficam registradas antes da ativação para
não virarem o próximo erro real (guia em
[`ACESSO-PUBLICO-SEGURO.md`](ACESSO-PUBLICO-SEGURO.md)):

- **Hostname apontando para `localhost:8080`:** dentro do container do
  `cloudflared`, `localhost` é ele mesmo — o sintoma é erro 502 no
  endereço público com o painel abrindo normal pelo túnel SSH. O
  Service do hostname é **`painel-web:80`** (nome e porta internos do
  Docker).
- **Publicar o hostname antes da política Access:** por minutos, o
  endereço existe aberto para a internet e a primeira porta vira só o
  login do painel. Ordem segura: Access (só o e-mail dela) primeiro,
  hostname depois; testar com e-mail errado que não pode passar.
- **Token do túnel fora do `.env`:** token em chat, nota compartilhada
  ou repositório é senha vazada — quem tem o token roda um conector do
  túnel. Colar só no `.env` da VPS (600); vazou, rotacionar no painel
  da Cloudflare e recriar o `cloudflared`.
- **Expor o serviço errado "só para testar":** hostname para
  `waha:3000`, `n8n:5678` ou banco nunca, nem temporário. Só o
  `painel-web` ganha hostname; WAHA/n8n continuam por túnel SSH.
- **Cookie `Secure` esquecido:** sem `PAINEL_COOKIE_SECURE=true` atrás
  do HTTPS público, o cookie de sessão anda sem a trava de transporte.
  Com ela ligada, o túnel SSH em `http://localhost` pode pedir login
  de novo — esperado, não é defeito.

## Sessão do WhatsApp: o que o plano B não faz (21/12/2026)

- **Achar que backup de sessão revive vínculo revogado:** copiar
  `waha-sessions/` só reconecta sem QR enquanto o WhatsApp considerar
  o aparelho vinculado válido. Desvinculou no celular, expirou ou
  houve restrição: backup velho não revive e **só QR/código de
  pareamento no celular** resolve (regra 67). Prometer o contrário
  seria vender truque que não existe com segurança.
- **Tratar arquivo de sessão como arquivo comum:** sessão é
  credencial — quem tem os arquivos está logado. Por isso ela só
  entra no backup criptografado; tar aberto, Drive sem criptografia,
  repo ou chat com sessão é vazamento: desvincular no celular e
  gerar chave nova. Mesma sessão em dois WAHA ao mesmo tempo também
  derruba/invalida o vínculo.
- **Copiar a sessão com o WAHA escrevendo:** arquivo pela metade
  restaura pedindo QR. O backup diário para o WAHA por instantes,
  copia, religa e confere `WORKING`; se não voltar, sai com erro e
  alerta em vez de silêncio.
- **Backup marcado FALHOU com a sessão só lenta (21/12/2026 03:45):**
  o pacote criptografado foi criado, mas a espera de 90s pela volta
  a `WORKING` estourou com a sessão em `STARTING`; minutos depois ela
  estava `WORKING` no painel e o status continuava FALHOU. Correção:
  espera padrão de 300s (`BACKUP_SESSAO_TIMEOUT_SEGUNDOS`, conferência
  a cada `BACKUP_SESSAO_INTERVALO_SEGUNDOS`, padrão 5s) e status
  `sucesso_com_aviso` — backup criado, sessão demorou — que o painel
  resolve sozinho quando a sessão volta a `WORKING`, sem alerta de
  backup falhado. Pedir QR Code continua nomeado à parte. Lição:
  sessão lenta ao religar não é falha de backup; status precisa
  distinguir pacote inválido de reconexão demorada.
