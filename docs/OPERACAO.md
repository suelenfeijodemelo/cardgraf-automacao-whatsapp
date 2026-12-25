# Operação

Como operar a automação no dia a dia e nas situações especiais:
modos, ritual, rotina, backup, restauração, manutenção, atualização
e sessão caída. Uso diário sem termos técnicos:
[`GUIA-PAINEL.md`](GUIA-PAINEL.md). Instalação:
[`INSTALACAO.md`](INSTALACAO.md). Regras e travas:
[`REGRAS.md`](REGRAS.md). Erros já conhecidos:
[`ERROS-E-CORRECOES.md`](ERROS-E-CORRECOES.md).

## Os modos

| Modo | O que faz |
|---|---|
| **Simulação** | Só lista quem receberia; não envia nem marca nada. **Modo seguro, padrão.** |
| **Teste com 1** | Envio real para 1 loja, em horário comercial. |
| **Liberado (15)** | Envio real para até 15 lojas por dia, em horário comercial. |

Na VPS, quem comanda é o **painel** (modo, interruptor de envios reais,
pausa, agendamento) — o workflow consulta o painel antes de qualquer
envio, e com o interruptor de envios reais desligado tudo roda em
simulação, mesmo em teste com 1/liberado. Sem painel no ar, valem as
variáveis do `.env`, que o instalador deixa em simulação (falha
fechada).

No notebook (sem painel), o modo fica nas variáveis `SIMULACAO`,
`LIMITE_POR_EXECUCAO` e `PERMITIR_FORA_HORARIO` do arquivo de ambiente
(`.env-cardgraf` no notebook adaptado, `.env` nos demais). Quem troca é
o `alternar-modo.sh` da pasta do ambiente, recriando só o container do
n8n (conta e workflows intactos):

| Comando | O que faz |
|---|---|
| `./alternar-modo.sh simulacao` | `SIMULACAO=true`, limite 15. Só lista. **Padrão seguro.** |
| `./alternar-modo.sh teste1` | Envio real, limite 1, horário comercial. |
| `./alternar-modo.sh quinze` | Envio real, limite 15, horário comercial. |
| `./alternar-modo.sh teste1-agora` | Só notebook: 1 envio real liberado fora do horário, para teste pontual. Voltar à simulação em seguida. |

O `alternar-modo.sh` da VPS continua existindo como emergência pelo
terminal, mas com o painel no ar quem manda é o painel: o script só faz
efeito se o painel estiver parado. Nenhum modo pede confirmação
digitada (decisão da dona em 20/12/2026 — nada de digitar `ENVIAR`).

## Ritual simulação → teste com 1 → 15

Vale para instalação nova, troca de número e troca de mensagem. Sem
pular etapas ([`REGRAS.md`](REGRAS.md), regra 19):

1. **Simulação.** Modo simulação, executar e conferir a lista: lojas
   certas, mensagens certas, `simulacao: true`, nada enviado nem
   marcado. Atenção: loja contatada manualmente sem atualizar o status
   continua "Não contatado" e pode aparecer na lista.
2. **Teste com 1** (horário comercial). Modo teste com 1 + interruptor
   de envios reais ligado (na VPS, pelo painel), executar uma vez.
   Esperado: `enviadas: 1`, números sem WhatsApp como `pulado` e a loja
   que recebeu como `enviado_e_marcado`. Conferir a conversa no
   WhatsApp e o status "Mensagem enviada" no sistema de gestão.
3. **Liberar os 15.** Modo liberado e, na VPS, ligar o **agendamento**
   seg–sáb às 9h no painel (o interruptor Active do workflow no n8n
   fica ligado para o webhook e o agendamento funcionarem; quem
   liga/desliga o envio das 9h é o painel). Depois dessa ativação
   inicial, o envio é **automático todo dia, sem confirmação
   digitada**.
4. **Pausar tudo:** desligar o **interruptor de envios reais** no painel
   (volta tudo para simulação na hora) ou pausar; pelo terminal,
   `./alternar-modo.sh simulacao`.

`Succeeded` na aba Executions do n8n só diz que o workflow terminou sem
quebrar. O resultado de verdade está no **OUTPUT** do nó "Buscar,
enviar e marcar" (`ok`, `simulacao`, `enviadas`, loja a loja) e no
Histórico do painel. Se a página do n8n cair no meio de uma execução
("Lost connection"), **não executar de novo** antes de conferir a aba
Executions, o WhatsApp e o sistema de gestão — reexecutar às cegas pode
duplicar mensagem.

## Rotina no notebook

1. Ligar o notebook e subir WAHA + n8n (Central de Automação, opção de
   iniciar, ou `docker compose up -d` na pasta `notebook/`).
2. Conferir `http://localhost:3000/dashboard`: sessão `default` em
   `WORKING`, no número esperado.
3. `./alternar-modo.sh quinze`, abrir `http://localhost:5678`, executar
   o workflow.
4. Manter notebook ligado e com internet durante o lote (15 envios com
   pausas levam de 15 a 30 minutos).
5. Ao terminar: `./alternar-modo.sh simulacao`.

Limitação conhecida: o notebook só é ligado após as 18h, fora da trava
de horário comercial. É por isso que a produção roda na VPS.

## Rotina na VPS (pelo painel)

Depois do ritual, não há rotina manual: com o interruptor de envios
reais e o agendamento ligados, o workflow roda sozinho de segunda a
sábado às 9h (Recife), envia até 15 e marca no sistema — sem confirmar
nada a cada dia. Para parar, desligar o interruptor (ou pausar) no
painel. De vez em quando:

- Conferir no painel se as execuções estão saindo e no sistema de
  gestão se as lojas estão sendo marcadas.
- Conferir a linha "Encaminha para" na tela inicial e se há
  encaminhamentos pendentes no Histórico.
- WAHA e n8n continuam só por túnel SSH (ver
  [`INSTALACAO-VPS.md`](INSTALACAO-VPS.md)) — só abrir para reconectar o
  QR Code ou mexer no workflow.
- Abrir o WhatsApp do número no celular de tempos em tempos, para a
  sessão conectada não expirar. O celular não precisa ficar perto do
  servidor nem ligado o tempo todo.
- Pagar o Pix mensal da VPS; sem pagamento, o servidor desliga e a
  automação para (sem multa, sem fidelidade).
- Fazer backup do banco e guardar fora da VPS (abaixo).

## Resposta automática (quando a loja responde)

Com o interruptor **Resposta automática** ligado no painel (e o webhook
configurado com `vps/configurar-webhook-waha.sh` na VPS), quem responder
à prospecção recebe na hora o "aguarde um momento" pedindo qual é o
pedido, de onde é e se já possui a arte pronta. Quando a loja responder
com os detalhes, o painel gera um protocolo (ex.: `CG-0001`) e encaminha
a resposta, o WhatsApp do cliente e o protocolo para o número da
CardGraf configurado (aba Mensagem do painel ou `ENCAMINHAMENTO_NUMERO`
no `.env`). A loja é marcada **Respondeu** no sistema de gestão; se
responder `SAIR`, vira **Sem interesse** e nada é encaminhado. Depois do
encaminhamento, a automação não fala mais com aquele contato — o
atendimento é humano. Acompanhe tudo no Histórico do painel; aviso que
falhar fica pendente com botão **"Reenviar encaminhamento"**.

**Testar com um celular de casa:** cartão "🧪 Testar fluxo completo" da
tela inicial — digitar o número (DDD + número), confirmar, responder da
conversa e mandar os detalhes; o encaminhamento com protocolo chega no
número da CardGraf marcado como teste. Precisa da resposta automática
ligada e do WhatsApp conectado. Não conta no limite de 15, não marca
loja e funciona fora do horário comercial só nesse teste explícito.
Nenhum número de teste fica salvo no código: digita na hora, toda vez.

Hoje a sessão é um número temporário e o encaminhamento vai para o
número público da CardGraf. Quando a sessão passar a ser o próprio
número da CardGraf, encaminhar para si mesmo não faz sentido: o painel
percebe e deixa a resposta só no histórico — ou configure um número
alternativo para receber os avisos.

## Trocar a mensagem de todas as lojas

Pelo painel (aba **Mensagem** → "Gravar no cadastro de todas as lojas",
digitando `TROCAR`) ou, pelo terminal, `scripts/trocar-mensagem-todas.py`.
Os dois fazem backup das mensagens antigas antes e gravam o texto novo
aprovado em todas as lojas do sistema de gestão. Pelo script:

1. O script lê o login do arquivo de ambiente local (`.env-cardgraf` do
   notebook ou `.env` da VPS) — nenhuma senha é digitada ou exibida.
2. Mostra quantas lojas encontrou e o texto completo; só continua
   digitando `TROCAR`.
3. Antes de trocar, salva backup local das mensagens atuais
   (`backup-mensagens-antes-AAAAMMDD-HHMMSS.json`, fora do Git).
4. Troca a primeira loja e confere se só a mensagem mudou (nome e
   status intactos). Se não bater, para antes das demais.
5. No fim, confere quantas de quantas ficaram com a mensagem nova.

Depois da troca, repetir o ritual: simulação conferindo o texto novo,
teste com 1, só então 15. Estado conhecido: a primeira tentativa pelo
notebook parou com HTTP 403 no login (ver
[`ERROS-E-CORRECOES.md`](ERROS-E-CORRECOES.md)); a troca é feita pelo
painel ou pelo script de dentro da VPS, antes de liberar os 15.

## Trocar o número do WhatsApp

Plano futuro: sair do número temporário para o número comercial
divulgado da CardGraf, **(81) 99624-3106**. Só dá para fazer com o
celular desse número em mãos, para ler o QR Code:

1. Voltar para simulação e desligar o agendamento (na VPS, pelo painel).
2. No WAHA, desconectar/parar a sessão `default` atual.
3. Mudar `NUMERO_ESPERADO` no arquivo de ambiente para o número novo
   (só dígitos, com 55) e recriar o n8n/painel conforme o ambiente.
4. Iniciar a sessão `default`, ler o QR Code com o celular do número
   novo até ficar `WORKING`.
5. Repetir o ritual: simulação, teste com 1, só então 15 e agendamento.
6. Revisar o encaminhamento: com a sessão no próprio número da
   CardGraf, o aviso para si mesmo é suprimido — configure número
   alternativo se quiser continuar recebendo aviso por WhatsApp.

Lembrar: a partir daí, um bloqueio por denúncia atinge o contato
público da gráfica.

## Backup do banco

O banco do painel (configuração, contatos, histórico, protocolos,
sessões) tem backup próprio. Na VPS, dentro da pasta `vps/`:

```bash
./backup.sh
./instalar-backup-automatico.sh   # uma vez: chave + agendamento diário
./testar-restauracao.sh           # prova que o backup restaura
```

Gera `backups/cardgraf-backup-<data>.tar.gz.enc` (banco + anexos do
volume, criptografado com a chave dela fora do repo, permissão `600`,
retenção `BACKUP_RETENCAO_DIAS` local e no destino). Destino externo
decidido em 21/12/2026: **Google Drive dela via rclone**, pasta
`CardGraf SG — Backups privados/automacao-whatsapp`, privada, sem link
e sem compartilhamento — `./instalar-backup-drive.sh` guia a
autorização dela no terminal da VPS (token nunca no chat/repo),
confere a privacidade com ela digitando `PRIVADO` e grava
`BACKUP_DESTINO_RCLONE`; a retenção apaga no Drive só pacotes
`cardgraf-backup-*` mais velhos que a retenção. A chave de
criptografia fica fora da VPS, fora do repo e fora do Drive. Sem
chave, o backup
automático recusa. Guarde a chave fora da VPS: sem ela, nada abre.
Nunca compartilhar nem subir para repositório.

O pacote criptografado também leva a **sessão do WhatsApp**
(`waha-sessions/`, regra 67): para cópia consistente, o backup diário
(03:30, fora do horário de envio) para o WAHA por instantes, copia,
religa e confere se voltou `WORKING` — se não voltar, o pacote é
criado mas o backup sai com erro e o painel alerta. Arquivo de sessão
é credencial (quem tem, está logado): só entra no pacote
criptografado; `--antes-atualizacao`, `--sem-sessao-waha` e modo sem
criptografia geram pacote **sem** a sessão, e nada sem criptografia
sai para Drive/scp. Não faça tar manual aberto de `waha-sessions/`
nem do `.env`. Perdendo a VPS: reinstala a partir deste repositório,
restaura o banco e a sessão (abaixo) — se o vínculo ainda for
válido, volta sem ler QR Code; se tiver expirado/desvinculado, só
lendo o QR no celular.

## Restaurar o banco

Na VPS, dentro da pasta `vps/`:

```bash
./restaurar-banco.sh backups/<arquivo>.tar.gz.enc
```

O script pede digitar `RESTAURAR`, faz backup de segurança do estado
atual antes, para só painel-api/painel-web, restaura banco e anexos e
sobe de novo. WAHA e
n8n não são tocados e a sessão do WhatsApp continua conectada. Depois
de restaurar, conferir no painel se configuração e histórico voltaram
e rodar simulação antes de qualquer envio real.

## Limpeza operacional de manutenção (fora do painel)

Por decisão da Suelen em 21/12/2026, **não há botão nem rota no painel
para limpar o banco**: o cartão "Área de perigo" saiu da tela e
`POST /api/banco/limpar` foi removida (responde 404 mesmo logada). Não
recriar botão escondido nem rota equivalente sem decisão nova dela.

A função interna de limpeza continua no repositório
(`limparDadosOperacionais`/`limparOperacionais`) só para manutenção
deliberada fora da tela/API, por quem mantém o código, sempre nesta
ordem: envios reais desligados e nenhuma execução em andamento;
backup SQL completo com `backup-banco.sh`; só então a limpeza, que
grava backup JSON do que será apagado no volume antes de apagar (se o
backup falhar, nada é apagado).

**Apaga:** contatos da resposta automática, histórico de respostas,
histórico de execuções, histórico de promoções e mensagens
processadas; **reinicia a sequência de protocolo** (`CG-0001`).

**Preserva:** configuração (modo, interruptores, mensagens,
encaminhamento, menu/pausa), sessões de login, estrutura e migrations,
listas de promoção, anexos, opt-out central, fila de envios, limite
diário, alertas enviados, marcações do funil e a sessão do WhatsApp.
Não toca no cadastro nem nos status das lojas na gestão — loja já
marcada "Mensagem enviada" continua marcada lá e não volta para a fila.

Depois de uma manutenção dessas, conferir o backup gerado, abrir o
painel e rodar simulação antes de liberar envio real. O backup JSON é
do estado operacional para conferência/recuperação manual; ele não
substitui o backup SQL completo de [`backup-banco.sh`](#backup-do-banco).

## Atualizar a automação

Atualização não derruba o que funciona: subir serviço novo ou
reconstruir o painel não derruba WAHA nem n8n nem perde a sessão do
WhatsApp ([`REGRAS.md`](REGRAS.md), regra 45).

1. Enviar o pacote novo e descompactar por cima, do jeito de sempre
   (`cd ~ && unzip -o cardgraf-automacao-whatsapp.zip` — sempre a partir
   da pasta inicial, para não criar pasta dentro de pasta; o `.env` da
   VPS não vem no zip e fica preservado).
2. Se a atualização trouxer script próprio (ex.:
   `vps/atualizar-banco.sh` na virada para o PostgreSQL), rodar o
   script na pasta `vps/` — ele é idempotente: rodar de novo é seguro.
3. Para atualizar o painel: `./atualizar.sh` na pasta `vps/`. Ele faz
   **pré-voo antes de parar/remover qualquer coisa** (resolve as
   imagens do compose, confere/baixa waha/n8n/banco e constrói
   `painel-api`/`painel-web`; imagem inexistente ou build quebrado
   para nomeando a imagem e a correção, sem derrubar o que funciona —
   erro real de 21/12/2026 em
   [`ERROS-E-CORRECOES.md`](ERROS-E-CORRECOES.md), erro 9), depois
   backup, e só então remove o painel antigo e sobe o novo, esperando
   a raiz `/` e o `/healthz` responderem. Na subida, a API aplica
   migrations novas sozinha (migration aplicada não se edita; ver
   [`ARQUITETURA.md`](ARQUITETURA.md)).
4. Conferir: `docker compose ps` (serviços saudáveis),
   `docker compose logs --tail=30 painel-api` e abrir o painel confirmando
   configuração, histórico e WhatsApp conectado. Rodar simulação antes
   de liberar envio real.

### Atualização automática a partir do GitHub (vigia, 25/12/2026)

Decisão da Suelen: parar de baixar pacotes na mão. Como o agente não
tem acesso de entrada à VPS, quem puxa é a própria VPS.

- Instalar uma vez, na pasta `vps/`:
  `./instalar-atualizacao-automatica.sh` — agenda o vigia a cada
  15 minutos (systemd timer; cron se não houver systemd), instala o
  `git` se faltar e confere o GitHub sem aplicar nada.
- O vigia (`vps/atualizar-do-github.sh`) busca o repositório público
  (sem token), compara o commit e, havendo novidade, copia o código
  por cima preservando `.env`, backups e volumes, e roda o
  `./atualizar.sh` de sempre (pré-voo + backup). Commit só é marcado
  como aplicado depois que a atualização termina verde; falha tenta
  de novo no próximo ciclo, sem derrubar os serviços.
- **Não atualiza dentro da janela de envio** (seg–sáb, 8h–18h,
  America/Recife): commit novo entra à noite ou no domingo. Para
  aplicar na hora, manualmente: `./atualizar-do-github.sh --agora`.
  Só comparar, sem aplicar: `--verificar`.
- Log e estado em `vps/.atualizacao-automatica/` (`atualizacao.log`,
  `commit-aplicado`, `ultimo-resultado`), fora do Git.
- Desligar/revogar: `./instalar-atualizacao-automatica.sh --remover`
  (remove timer/cron; código, configurações e serviços intactos).

## Se a sessão do WhatsApp cair

Sintoma: alerta no painel (sessão não está `WORKING` ou número não
confere) e nenhuma execução envia — é a trava funcionando, não defeito.
Nada é enviado com a sessão caída ou em outro número.

1. **Não executar de novo às cegas.** Conferir primeiro o Histórico do
   painel e o sistema de gestão para saber o que já saiu.
2. Abrir o WAHA pelo túnel SSH (ver
   [`INSTALACAO-VPS.md`](INSTALACAO-VPS.md#acessar-os-painéis-túnel-ssh))
   e olhar o estado da sessão `default`:
   - `STARTING`: esperar ~30s e atualizar — estado transitório se
     espera, não se corrige.
   - `STOPPED`: clicar no play ▶ até `SCAN_QR_CODE`.
   - `SCAN_QR_CODE` / desconectada: ler o QR Code com o celular do
     número da automação (WhatsApp → Aparelhos conectados → Conectar um
     aparelho) até voltar `WORKING`. Nunca compartilhar print do QR.
   - `WORKING` em número diferente do esperado: desconectar e conectar
     o número certo; conferir `NUMERO_ESPERADO` no `.env` se o número
     tiver sido trocado de propósito (ver
     [Trocar o número](#trocar-o-número-do-whatsapp)).
3. Lembrar que o mesmo número não fica conectado em dois lugares: se a
   sessão do notebook estiver ligada com o mesmo número, desligar lá
   antes de conectar na VPS (e vice-versa).
4. Com a sessão `WORKING` e o número conferindo no painel, rodar
   **simulação** e conferir a fila antes de voltar ao envio real. Se a
   queda foi no meio de um lote, conferir loja a loja no Histórico e na
   gestão antes de executar de novo, para não duplicar mensagem.
5. Se a sessão cair repetidas vezes, abrir o WhatsApp no celular do
   número e conferir se a conta está normal (sem aviso de restrição).
   Bloqueio por denúncia não se resolve reconectando: parar os envios
   (interruptor desligado) e avaliar antes de retomar — ver o risco do
   WAHA em [`REGRAS.md`](REGRAS.md#risco-conhecido).

## Manutenção e correção (para quem mexe no código)

As regras de arquitetura do Sistema de Pedidos valem aqui também:
camadas separadas (tela `painel/web/` → fachada HTTP `painel/api/` →
DTOs → serviços → clientes externos/repositório → regras puras), DTO
validando toda entrada e resposta de API externa com erro nomeando o
campo, **banco de dados PostgreSQL com migrations SQL numeradas**
(decisão da dona em 21/12/2026: nada de estado em arquivo), envelope de
erro `{ erro, codigo, campo? }`, configuração validada na subida,
módulos pequenos com teste, erro corrigido ganha teste e entrada em
[`ERROS-E-CORRECOES.md`](ERROS-E-CORRECOES.md), telefone/data com regra
única, documentação e changelog junto de cada mudança e commits por
tema ao publicar. Instruções completas em
[`../AGENTS.md`](../AGENTS.md); o mapa em
[`ARQUITETURA.md`](ARQUITETURA.md) e as regras obrigatórias em
[`REGRAS.md`](REGRAS.md) (regras 30–45). Antes de entregar qualquer
correção, rodar a suíte inteira (ver [`TESTES.md`](TESTES.md)).

## Variáveis de ambiente (tabela completa, sem valores)

Modelo comentado em [`../.env.example`](../.env.example). Valores reais
vivem só no `.env` da máquina onde a automação roda (permissão `600`,
fora do Git e do chat); esta tabela diz **o que cada variável é**, quem
a cria e o que acontece se faltar — nunca o valor. Mudou variável,
recriar o serviço afetado (`docker compose up -d <serviço>` na pasta
`vps/`); senha/hash/token nunca se cola em documento nem em conversa.

| Variável | Para quê | Quem cria / onde | Se faltar ou errar |
|---|---|---|---|
| `NUMERO_ESPERADO` | Número da automação (só dígitos, com 55); trava de sessão | Instalador pergunta; `.env` | Nada é enviado (falha fechada) |
| `ENCAMINHAMENTO_NUMERO` | Número que recebe aviso com protocolo | Instalador ou aba Mensagem | Aviso fica só no painel |
| `GESTAO_URL` / `GESTAO_USUARIO` / `GESTAO_SENHA` | Login da API do sistema de gestão (lojas/status) | Digitados só na instalação | Fila e marcações indisponíveis |
| `WAHA_API_KEY` | Chave da API do WAHA | Instalador gera | Painel/workflow não falam com o WAHA |
| `WAHA_DASHBOARD_USERNAME` / `WAHA_DASHBOARD_PASSWORD` | Login do dashboard do WAHA (túnel SSH) | Instalador gera | Dashboard não abre |
| `WHATSAPP_SWAGGER_USERNAME` / `WHATSAPP_SWAGGER_PASSWORD` | Login da documentação da API do WAHA | Instalador gera | Só a tela de API do WAHA fica fechada |
| `WAHA_SESSION` | Nome da sessão do WhatsApp (`default`) | `.env`/compose | Assume `default` |
| `WAHA_URL` / `N8N_URL` / `PAINEL_URL` | Endereços internos entre containers | Compose fixa | Padrão interno do compose |
| `WAHA_IMAGE` / `N8N_IMAGE` / `POSTGRES_IMAGE` / `CADDY_IMAGE` / `CLOUDFLARED_IMAGE` | Imagens com **versão fixa** (sem `latest`/`stable` soltos; WAHA versionado é `latest-AAAA.M.D`) | `.env.example` | Padrão fixo do compose; quem já roda outra versão trava nela aqui (`docker inspect`) antes de atualizar |
| `BREVO_API_KEY` | Chave Brevo dos alertas por e-mail | Ela gera no Brevo, só no `.env` da VPS | Alertas ficam só no painel/auditoria |
| `ALERTA_EMAIL_REMETENTE` / `ALERTA_EMAIL_REMETENTE_NOME` | Remetente verificado dos alertas | Ela define no Brevo/`.env` | Sem remetente, nenhum e-mail sai |
| `ALERTA_EMAIL_DESTINO` | Quem recebe os alertas | Padrão `suelenfeijodesigner@gmail.com` (21/12/2026) | Usa o padrão |
| `BREVO_URL` | Endpoint do Brevo (**só mock/teste local**) | Testes | Padrão oficial da Brevo; nunca apontar na VPS |
| `PAINEL_ALERTAS_INTERVALO_MINUTOS` | Conferência periódica de saúde/alertas | `.env` | Padrão 15; `0` desliga |
| `BACKUP_STATUS_ARQUIVO` | Arquivo de status do backup lido pela saúde | Compose fixa | Padrão `/backup-status/status.json` |
| `WAHA_WEBHOOK_TOKEN` | Token do webhook do WAHA para a API | Instalador gera (vazio = usa `PAINEL_TOKEN`) | Webhook recusado se divergir |
| `N8N_ENCRYPTION_KEY` | Chave que cifra credenciais do n8n | Instalador gera | n8n não lê as credenciais salvas |
| `SIMULACAO` / `LIMITE_POR_EXECUCAO` / `PERMITIR_FORA_HORARIO` | Modo seguro do workflow sem painel (notebook/emergência) | Instalador + `alternar-modo.sh` | Nasce em simulação |
| `INTERVALO_MIN_SEGUNDOS` / `INTERVALO_MAX_SEGUNDOS` | Pausa entre envios (60–120s) | `.env` | Padrão seguro 60/120 |
| `ADICIONAR_OPCAO_SAIR` | Acrescenta "responda SAIR" à mensagem | `.env` | Padrão ligado no instalador |
| `PAINEL_USUARIO` | Usuário do login do painel | Instalador (`admin`) | Assume `admin` |
| `PAINEL_SENHA_HASH` | Hash scrypt da senha do painel (`scrypt:salt:hash`, sem `$`) | Instalador ou `redefinir-senha-painel.sh`, da senha digitada lá | Login desativado |
| `PAINEL_TOKEN` | Token interno workflow → API (`x-painel-token`) | Instalador gera | Chamadas internas recusadas |
| `PAINEL_COOKIE_SECURE` | Cookie de sessão só via HTTPS | `true` no acesso público | Cookie sem trava de transporte |
| `PAINEL_DOMINIO` | Subdomínio da alternativa Caddy | Ela cria e grava no `.env` | Caddy não sobe (nomeia a variável) |
| `CLOUDFLARE_TUNNEL_TOKEN` | Token do túnel Cloudflare (caminho recomendado) | Ela cola só no `.env` da VPS | `cloudflared` não sobe (nomeia a variável) |
| `BANCO_SENHA` | Senha do PostgreSQL do painel | Instalador/atualizar gera | Banco/API não sobem |
| `DATABASE_URL` | URL do PostgreSQL montada pelo compose a partir de `BANCO_SENHA` | Compose | API não sobe e nomeia a causa |
| `BACKUP_CHAVE_ARQUIVO` | Caminho da chave de criptografia do backup (fora do repo) | `instalar-backup-automatico.sh` | Backup automático recusa (fail-closed) |
| `BACKUP_RETENCAO_DIAS` | Dias de retenção dos backups (7 ou 14) | `.env` | Padrão do script |
| `BACKUP_SESSAO_TIMEOUT_SEGUNDOS` | Espera pela volta da sessão do WAHA após o backup religar | `.env` (opcional) | Padrão 300s; estourar grava `sucesso_com_aviso`, não falha |
| `BACKUP_SESSAO_INTERVALO_SEGUNDOS` | Intervalo entre conferências da sessão no backup | `.env` (opcional) | Padrão 5s |
| `BACKUP_DESTINO_RCLONE` | Google Drive dela via rclone (pasta privada) | `instalar-backup-drive.sh`, após o clique dela | Backup fica só na VPS |
| `BACKUP_DESTINO_SCP` / `BACKUP_COMANDO` | Destino externo alternativo | Ela configura, se quiser | Backup fica só na VPS |
| `BACKUP_SEM_CRIPTOGRAFIA` | Exceção consciente para backup local sem criptografia | Só decisão explícita dela | Não usar no automático |
| `PORT` / `PAINEL_DATA_DIR` / `PAINEL_SERVIR_ESTATICO` | Porta/dados/estáticos da API (uso local e testes) | Compose fixa na VPS | Padrões internos |
| `TZ` / `GENERIC_TIMEZONE` / `N8N_SECURE_COOKIE` / `N8N_BLOCK_ENV_ACCESS_IN_NODE` / `WAHA_PRINT_QR` | Fuso America/Recife e ajustes internos de n8n/WAHA | Compose fixa | Não mexer sem registrar |
| `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` | Banco interno do compose (senha vem de `BANCO_SENHA`) | Compose | Não editar à mão |
| `PAINEL_BANCO_MEMORIA` / `PAINEL_RELOGIO_TESTE` | **Só testes automatizados** | Suíte de testes | **Nunca configurar na VPS** |

## Acesso público no dia a dia (Tunnel + Access) — fica para depois

Decisão de 21/12/2026: **não ativar agora**; painel só pelo túnel SSH.
O guia [`ACESSO-PUBLICO-SEGURO.md`](ACESSO-PUBLICO-SEGURO.md) fica como
opção futura, sem implementar/ligar Tunnel ou Access nesta rodada.
Na operação: o `cloudflared` sobe junto com o compose
(`-f compose.yaml -f compose.cloudflare.yaml`); se o endereço público
cair mas o túnel SSH abrir o painel, o problema é túnel/Access, não o
painel — conferir `docker compose ps`, logs do `cloudflared` e o
estado do túnel na Cloudflare antes de mexer em qualquer interruptor.
Desligar o público não apaga dado nenhum e o painel segue pelo SSH.

## Esqueci a senha do painel

A recuperação é pelo terminal da VPS — não há botão de redefinir senha
na tela de login. Entre na VPS por SSH e rode:

```bash
cd ~/cardgraf-automacao-whatsapp/vps
chmod +x redefinir-senha-painel.sh
./redefinir-senha-painel.sh
```

O script pede a nova senha duas vezes sem mostrar o que foi digitado
(mínimo de 10 caracteres), gera o hash scrypt no formato atual
(`scrypt:salt:hash`, sem `$`), guarda backup do `.env` anterior com
permissão `600`, troca **somente** `PAINEL_SENHA_HASH` e recria
**somente** o `painel-api`. Senha e hash nunca aparecem na tela, no
chat ou como argumento do comando. Se a senha for curta, não bater na
confirmação, o `.env` estiver fora do formato esperado ou a recriação
falhar, o script para sem deixar a troca pela metade: antes da troca,
o `.env` original fica intacto; depois dela, o backup é restaurado e
uma nova recriação é tentada.

Depois, entre no painel com o usuário `admin` e a nova senha. Isso
troca só a senha do painel da automação — não muda os logins da
gestão, do WAHA nem do n8n. Se o 2FA estiver ativo, ele continua
ativo e o código (ou um código de recuperação) continua sendo pedido.
Guarde a nova senha em gerenciador de senhas; não envie pelo chat.

## Recuperação (quando algo quebra de verdade)

Ordem segura, sem pular: **parar o envio → diagnosticar → restaurar →
simulação**. Desligar o interruptor de envios reais primeiro em
qualquer cenário abaixo.

| Cenário | Caminho |
|---|---|
| Painel não abre, VPS de pé | Túnel SSH + `docker compose ps`/logs de `painel-web` e `painel-api`; cartão Saúde quando abrir. Não reinstalar por cima sem diagnóstico. |
| Esqueceu a senha do painel | Na VPS, `cd ~/cardgraf-automacao-whatsapp/vps && ./redefinir-senha-painel.sh`; ver “Esqueci a senha do painel” acima. Não editar o hash na mão nem mandar senha/hash pelo chat. |
| Banco não responde | Conferir serviço `banco` (healthcheck) e volume `banco_data`; restaurar do backup criptografado mais recente só se o volume se perdeu (`restaurar-banco.sh`, digitar `RESTAURAR`). |
| Perdeu a VPS inteira | Reinstalar pelo repositório em outra máquina, restaurar banco + anexos do backup externo, colar segredos novos no `.env`, reconectar o WhatsApp pelo QR Code e repetir o ritual. Lojas/status vivem no sistema de gestão. |
| Perdeu a chave do backup | Backup criptografado não abre — sem atalho. É por isso que a cópia da chave fora da VPS faz parte da instalação; gerar chave nova só protege backups futuros. |
| Token do túnel vazou | Rotacionar no painel da Cloudflare, colar o novo só no `.env`, recriar o `cloudflared` e conferir a política Access. |
| Sessão do WhatsApp caiu/bloqueou | Seguir "Se a sessão do WhatsApp cair" abaixo; bloqueio por denúncia não se resolve reconectando — envios parados e avaliação antes de retomar. |
| Atualização deu errado | `./rollback.sh --simular` mostra o plano; `./rollback.sh` (digitar `ROLLBACK`) volta painel-api/web às imagens guardadas pelo `atualizar.sh`, sem tocar WAHA/n8n/banco/sessão. Migrations são aditivas: rollback de código não restaura banco. |

Backup que nunca foi restaurado é só uma esperança: rodar
`./testar-restauracao.sh` depois de instalar o backup automático e de
tempos em tempos (restaura em banco temporário, sem tocar na produção).

## Problemas comuns

Ver [`ERROS-E-CORRECOES.md`](ERROS-E-CORRECOES.md): `process is not
defined`, `access to env vars denied`, `URLSearchParams is not
defined`, trava do nono dígito, loja sem WhatsApp, remetente `@lid`,
encaminhamento recusado, hash quebrado pelo Compose, painel em
Restarting e HTTP 403 na troca de mensagem.

## Alertas por e-mail, limite global, fila e campanha

- **Alertas (Brevo):** sessão caída/número divergente, agendamento que
  não rodou, backup que falhou e encaminhamento pendente geram e-mail
  para `ALERTA_EMAIL_DESTINO` (padrão da dona), no máx. 1/hora por
  tipo, com registro em auditoria. A conferência roda a cada
  `PAINEL_ALERTAS_INTERVALO_MINUTOS` (padrão 15). Sem
  `BREVO_API_KEY`/`ALERTA_EMAIL_REMETENTE` no `.env`, nada sai e o
  alerta fica no painel — botão **Testar alerta** no Início prova a
  configuração. `backup.sh` grava `backup-status/status.json`
  (sucesso/falha, mesmo se o painel estiver fora) e chama
  `POST /api/interno/backup-status`.
- **Limite global/fila:** prospecção + promoções somam 15/dia; todo
  envio real reserva no painel antes de sair. Item `incerto` no
  Histórico exige conferência manual (botões de resolução) e nunca
  reenvia sozinho. Depois de atualizar, **reimportar o workflow da
  VPS** no n8n.
- **Pausa por SAIR/menu:** configuráveis na aba Mensagem; campanha
  pausada só volta com **Retomar campanha** no Início. Menu numerado
  nasce desligado.
- **Versões fixas:** antes de `docker compose pull` ou de atualizar,
  conferir a imagem que já roda
  (`docker inspect cardgraf-waha --format '{{.Config.Image}}'`, idem
  `cardgraf-n8n`/`cardgraf-banco`) e travar `WAHA_IMAGE`/`N8N_IMAGE`/
  `POSTGRES_IMAGE` no `.env` nela se a tag do pacote for diferente —
  pinagem não é upgrade surpresa, e tag nova só entra conferida no
  registro (WAHA versionado é `latest-AAAA.M.D`; data pura não
  existe — erro 9 de [`ERROS-E-CORRECOES.md`](ERROS-E-CORRECOES.md)).
  O `atualizar.sh` confere/baixa as imagens no pré-voo, antes de
  remover qualquer coisa; se ele parar nomeando uma imagem, a
  correção é essa trava no `.env` e rodar de novo.

## Rollback

`./atualizar.sh` guarda em `.versao-anterior` as imagens do painel
antes de reconstruir. Para voltar:
`./rollback.sh --simular` (só mostra) e depois `./rollback.sh`
(digitar `ROLLBACK`). Só painel-api/web voltam, por override de
compose; WAHA, n8n, banco e sessão não são tocados e nenhuma
migration é desfeita (são aditivas). Sem `.versao-anterior`, o script
recusa — falha fechada, sem adivinhar versão.

## Janela de envio e sessão do WhatsApp (21/12/2026)

**Janela de envio:** aba Início, cartão "Janela de envio" — marque os
dias e as horas (Recife) e salve. Vale para prospecção e promoções;
o cartão mostra a janela atual e se agora está dentro ou fora.
Padrão: seg–sáb, 8h–18h. O agendamento das 9h respeita a janela:
janela sem as 9h (ex.: 18h–21h) não dispara sozinho — nesse horário
o envio é manual ("Executar agora" ou promoção). Depois de atualizar
o painel, **reimporte o workflow da VPS** no n8n (cron diário +
trava nova); até lá a reserva do painel já barra fora da janela.

**Sessão do WhatsApp:** aba Início, cartão "Sessão do WhatsApp" —
status, número conectado e botões Iniciar, Reconectar, Reiniciar e
Parar (parar pede confirmação). Se estiver aguardando leitura, o QR
Code aparece no próprio painel (só logada) com botão de atualizar;
leia com o celular do número da automação. Reconectar reaproveita a
sessão salva no volume: reinício de container/VPS volta sem QR
enquanto o vínculo for válido.

**Plano B — recuperar a sessão após troca de VPS:**

```bash
./restaurar-sessao-waha.sh --simular backups/<arquivo>.tar.gz.enc
./restaurar-sessao-waha.sh backups/<arquivo>.tar.gz.enc
```

Só aceita pacote criptografado, pede digitar `RESTAURAR`, guarda a
sessão atual criptografada antes, troca a pasta, sobe o WAHA e
confere `WORKING` + número esperado. Se pedir QR, o vínculo não
valia mais: leia o QR no painel com o celular — **não existe
reconexão sem o celular quando o WhatsApp desvincula ou a sessão
expira de verdade** (regra 67). Nunca rode a mesma sessão em dois
WAHA ao mesmo tempo. Acompanhe o primeiro backup diário com sessão
e rode `./testar-restauracao.sh` depois dele.
