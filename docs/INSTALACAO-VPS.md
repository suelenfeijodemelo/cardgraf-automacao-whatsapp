# Instalação na VPS (EletricHost)

Produção 24h: a automação roda em horário comercial com o notebook desligado,
com agendamento de segunda a sábado às 9h (Recife). Índice de instalação:
[`INSTALACAO.md`](INSTALACAO.md). Operação e ritual:
[`OPERACAO.md`](OPERACAO.md).

## Por que VPS (e por que esta)

O notebook só é ligado após as 18h, fora da trava seg–sáb 8h–18h. A saída é
um servidor alugado ligado 24h (VPS — não confundir com VPN, que é conexão
privada).

Opções avaliadas em 17 e 20/12/2026:

- **Contabo Cloud VPS 4** (4 vCPUs, 8 GB, 100 GB, Europa): € 6,40/mês +
  € 2,00 de instalação no primeiro mês, preços sem imposto, renovação
  automática, cancelamento com 4 semanas de antecedência e pagamento só com
  cartão internacional. Assinatura mensal recorrente, não pagamento único.
- **EletricHost VPS 4 GB** (São Paulo, 2 vCPUs, 4 GB, 40 GB SSD, root e IPv4
  dedicado): **R$ 35,92/mês no Pix** com o cupom `VPS` (20% recorrente sobre
  R$ 44,90, também nas renovações), sem fidelidade e reembolso de 7 dias
  segundo o site. Empresa nova, poucas avaliações públicas: testar 1 mês e
  não deixar nada crítico só nela sem backup externo.
- **Hostinger** em real/Pix exigia pagamento adiantado de 24 meses.
- **Oracle Always Free** foi tentada e encerrada em 17/12/2026 por falta de
  capacidade da instância gratuita em São Paulo; não reabrir sem decisão nova.

**Escolha da Suelen em 20/12/2026: EletricHost**, pelo Pix mensal sem
fidelidade. Memória é suficiente com folga: no notebook, WAHA usava ~320 MB e
n8n ~310 MB; juntos, menos de 700 MB dos 4 GB. Automações novas no mesmo n8n
são praticamente ilimitadas; o que pesa é número de WhatsApp conectado
(cada sessão consome algumas centenas de MB — 1 número tranquilo, 2–3
monitorando, acima disso subir de plano).

## Contratação

1. Em [eletrichost.com.br](https://eletrichost.com.br), plano **VPS 4 GB**,
   botão “Assinar com 20% off”.
2. Sistema **Linux → Ubuntu 24.04 LTS** (Windows só comeria memória), ciclo
   **mensal**, nenhum extra pago marcado.
3. Carrinho com cupom `VPS` e total de **R$ 35,92**. Valor diferente = parar
   e conferir antes de pagar.
4. Criar a conta na área do cliente e pagar o Pix. A instalação começa
   sozinha após a confirmação; IP e dados de acesso aparecem na área do
   cliente. A senha de root fica só com a dona — nunca vai para o chat.

Contratada em 20/12/2026 (plano ativo, R$ 35,92, vencimento em 31 dias). O IP
do servidor não fica registrado neste repositório.

## Instalar WAHA + n8n + painel + banco PostgreSQL

Do notebook, levar a pasta `vps/` para o servidor e rodar o instalador lá
dentro (trocar `IP` pelo IP real da área do cliente):

```bash
ssh root@IP
# de outro terminal do notebook:
scp -r vps painel scripts root@IP:~/cardgraf-automacao/
# de volta na VPS:
cd ~/cardgraf-automacao/vps
chmod +x instalar-vps.sh alternar-modo.sh
./instalar-vps.sh
```

O `instalar-vps.sh`:

1. Se já existir `.env`, para sem alterar nada.
2. Instala o Docker se faltar.
3. Fecha o firewall (`ufw`) liberando só o SSH. WAHA (3000), n8n (5678) e
   painel (8080) nascem só em `127.0.0.1` pelo compose — nada aberto na
   internet nesta etapa.
4. Pergunta o número da automação, o login do sistema de gestão e a **senha
   do painel** (tudo digitado só ali; a senha do painel vira hash scrypt),
   gera as chaves dentro da VPS e cria o `.env` com permissão `600`. O hash
   da senha é gravado como `scrypt:salt:hash` (sem `$`, que o Docker Compose
   interpretaria como variável — erro real de 20/12/2026). Instalação antiga
   com avisos "variable is not set": rodar `./corrigir-hash-painel.sh` na
   pasta `vps/` (converte sem trocar a senha e recria o painel).
5. Sobe WAHA + n8n + painel + **PostgreSQL** (serviço `banco`, só na
   rede interna do Docker, sem porta publicada; senha gerada pelo
   instalador e guardada só no `.env` como `BANCO_SENHA`) já em
   **simulação** e espera o n8n responder. Na primeira subida o painel
   cria as tabelas pelas migrations SQL de `painel/api/migrations/`.

## Acessar os painéis (túnel SSH)

Do notebook, deixar este terminal aberto enquanto usa os painéis:

```bash
ssh -L 5678:127.0.0.1:5678 -L 3000:127.0.0.1:3000 -L 8080:127.0.0.1:8080 root@IP
```

Aí, no navegador, igual ao notebook: `http://localhost:3000/dashboard`
(WAHA), `http://localhost:5678` (n8n; na primeira vez, criar a conta de
dona) e `http://localhost:8080` (painel, usuário `admin` e a senha
criada no instalador — não é o login do sistema de gestão). Sem o
túnel, esses endereços não abrem — é assim de propósito.

Se o notebook já tiver WAHA/n8n próprios nas portas 3000/5678 (caso
real de 20/12/2026), usar portas locais diferentes — a ordem do `-L`
é `porta-local:destino:porta-da-VPS`, não inverter:

```bash
ssh -L 8080:127.0.0.1:8080 -L 3001:127.0.0.1:3000 -L 5679:127.0.0.1:5678 root@IP
```

Aí o WAHA abre em `http://localhost:3001/dashboard` e o n8n em
`http://localhost:5679`. No primeiro acesso ao dashboard do WAHA:
usuário `admin`, senha gerada pelo instalador (pegar no terminal da
VPS com `grep WAHA_DASHBOARD ~/cardgraf-automacao-whatsapp/vps/.env`,
nunca pelo chat); depois clicar em **Connect** no servidor, colando a
chave `WAHA_API_KEY` do mesmo `.env` e a URL do túnel
(`http://localhost:3001`). O aviso de `http` inseguro é esperado: o
tráfego vai dentro do túnel SSH.

## Abrir o painel de qualquer lugar (acesso público seguro)

Decisão da Suelen: painel acessível do celular e de qualquer lugar, sem
Tailscale por enquanto. **Caminho recomendado: Cloudflare Tunnel +
Cloudflare Access** — nenhuma porta aberta na VPS, só o e-mail dela
chega à tela de login do painel, hostname público apontando só para o
`painel-web`. Passo a passo com os cliques que dependem dela (conta e
domínio Cloudflare, política Access, túnel, token só no `.env`) em
[`ACESSO-PUBLICO-SEGURO.md`](ACESSO-PUBLICO-SEGURO.md); o serviço já vai
pronto em `vps/compose.cloudflare.yaml`:

```bash
# depois dos cliques na Cloudflare e do token no .env (600):
docker compose -f compose.yaml -f compose.cloudflare.yaml up -d
```

Alternativa que continua valendo, sem domínio na Cloudflare:
subdomínio gratuito (ex.: DuckDNS) → `PAINEL_DOMINIO` e
`PAINEL_COOKIE_SECURE=true` no `.env` → liberar 80/443 só para o proxy →
`docker compose -f compose.yaml -f compose.publico.yaml up -d` (Caddy com
certificado automático, só na frente do `painel-web` — ver
[`PAINEL.md`](PAINEL.md)). WAHA, n8n e banco continuam só em
`127.0.0.1`/rede interna nos dois caminhos, nunca expostos. Não usar
Tunnel e Caddy para o mesmo hostname ao mesmo tempo.

## Conectar, importar e ritual

1. **Desligar a sessão do notebook** antes de conectar o mesmo número na VPS
   (stop na sessão `default` do WAHA de lá).
2. No WAHA da VPS: sessão `default`, play até `SCAN_QR_CODE`, ler o QR Code
   com o celular do número da automação até ficar `WORKING`.
3. No n8n da VPS: importar `vps/workflow-cardgraf-prospeccao-vps.json`,
   **conferir o Path do nó "Executar pelo painel"** (clique duplo no nó:
   o campo **Path** precisa ser `cardgraf-executar` — na importação o n8n
   pode trocar por um UUID aleatório e o painel recebe HTTP 404, erro 12
   em `ERROS-E-CORRECOES.md`; se estiver errado, corrigir e publicar de
   novo) e ligar o interruptor **Active** dele (necessário para o webhook do painel
   e para o agendamento das 9h; quem liga/desliga o envio das 9h é o
   painel, que nasce com agendamento desligado, modo simulação e
   interruptor de envios reais desligado).
4. Ritual pelo painel, igual ao do notebook: **Executar agora** em
   simulação conferindo a fila → modo **Teste com 1** + **interruptor de
   envios reais ligado** em horário comercial, executar e conferir
   `enviadas: 1` no histórico e a loja marcada → modo **Liberado (15)** →
   ligar o **agendamento** seg–sáb às 9h. Depois dessa ativação, o envio
   diário é automático, sem confirmação digitada (decisão de 20/12/2026);
   para parar, desligar o interruptor de envios reais no painel.
5. **Resposta automática:** com a sessão `WORKING`, rodar
   `./configurar-webhook-waha.sh` na pasta `vps/` para o WAHA avisar o
   painel das mensagens recebidas, e ligar o interruptor **Resposta
   automática** no painel quando quiser (nasce desligado). O número que
   recebe os encaminhamentos é o informado no instalador
   (`ENCAMINHAMENTO_NUMERO`) ou o salvo na aba Mensagem do painel.
6. Antes de liberar os 15, fazer a troca da mensagem de todas as lojas
   pela aba Mensagem do painel (ou pelo script, de dentro da VPS), que no
   notebook parou com HTTP 403 — ver
   [`ERROS-E-CORRECOES.md`](ERROS-E-CORRECOES.md).

## Custo e saída

R$ 35,92/mês no Pix enquanto quiser manter. Não pagou, o servidor desliga,
sem multa nem cancelamento com antecedência. Nada crítico vive só na VPS: as
lojas e os status estão no sistema de gestão, e este repositório reinstala
tudo em outra máquina. Backup: ver [`OPERACAO.md`](OPERACAO.md#backup-do-banco).


## Atualizar uma VPS já instalada (fase 1: web/api separados)

Na pasta `vps/`, depois de descompactar o pacote novo por cima:

```
chmod +x atualizar.sh backup.sh instalar-backup-automatico.sh testar-restauracao.sh
./atualizar.sh
```

O script faz **pré-voo antes de parar/remover qualquer coisa**
(resolve as imagens do compose, confere/baixa waha/n8n/banco e
constrói `painel-api`/`painel-web`; se alguma imagem não existir —
tag errada já quebrou a atualização de 21/12/2026, ver
[`ERROS-E-CORRECOES.md`](ERROS-E-CORRECOES.md) erro 9 — ou o build
falhar, ele para nomeando a imagem e a correção: travar
`WAHA_IMAGE`/`N8N_IMAGE`/`POSTGRES_IMAGE` no `.env` na versão que já
roda, conferida com
`docker inspect cardgraf-waha --format '{{.Config.Image}}'`), depois
**backup** (banco + anexos; se falhar, para), só então remove o
container antigo `cardgraf-painel`, sobe o painel novo e espera a
raiz `/` e o `/healthz` responderem — WAHA, n8n e a sessão do
WhatsApp não são tocados. Instalação nova usa as tags fixas do
compose (WAHA `devlikeapro/waha:latest-2026.11.1`, formato
`latest-AAAA.M.D`); quem já roda outra versão não é atualizado à
força. Webhook/workflow antigos (`http://painel:8080`)
seguem pelo apelido de rede; `./configurar-webhook-waha.sh` deixa o
webhook explícito para `painel-api` (fora do horário de envio).
`./atualizar-banco.sh` continua existindo como apelido do `atualizar.sh`.
Depois: `./instalar-backup-automatico.sh` (backup diário criptografado,
chave fora do repo — copie a chave para fora da VPS) e
`./testar-restauracao.sh` (restaura em banco temporário, sem tocar na
produção). Destino externo opcional no `.env`: `BACKUP_DESTINO_RCLONE`
ou `BACKUP_DESTINO_SCP`; retenção em `BACKUP_RETENCAO_DIAS` (7 ou 14).
Conferir também os cartões **Saúde dos serviços** e **Segurança — 2FA**
no Início e a **Auditoria recente** no Histórico; ativar o 2FA é
opcional (guarde os códigos de recuperação fora do celular).

**Atualização da fase 2 (documentação + acesso público):** descompactar
o pacote novo por cima (o `.env` da VPS fica preservado), rodar
`./atualizar.sh` como acima e, para o acesso recomendado, seguir os
cliques guiados de [`ACESSO-PUBLICO-SEGURO.md`](ACESSO-PUBLICO-SEGURO.md)
— nada muda sozinho na conta Cloudflare dela, e o Caddy/túnel SSH
continuam funcionando enquanto ela não ativar o Tunnel.

## Atualizar uma VPS já instalada para o banco PostgreSQL

Para a VPS que já roda WAHA + n8n + painel com `estado.json`
(decisão da Suelen em 21/12/2026: banco de dados de verdade, não
arquivo). O WAHA e o n8n **não são derrubados** e a sessão do WhatsApp
continua conectada:

1. Enviar o pacote novo e descompactar por cima, do jeito de sempre
   (`cd ~ && unzip -o cardgraf-automacao-whatsapp.zip`).
2. Na pasta `vps/`:

   ```
   chmod +x atualizar-banco.sh backup-banco.sh restaurar-banco.sh
   ./atualizar-banco.sh
   ```

   O script gera a senha do banco no `.env` se ainda não existir (com
   backup do `.env` anterior), sobe só o PostgreSQL, espera ele ficar
   saudável e reconstrói só o painel. Na primeira subida, o painel
   aplica as migrations e **importa o `estado.json` antigo**
   automaticamente — configuração, contatos, histórico, protocolos e
   sessões — guardando backup do arquivo no volume de dados
   (`estado.json.antes-banco-<data>`). Rodar de novo é seguro.
3. Conferir: `docker compose ps` (banco `healthy`), 
   `docker compose logs --tail=30 painel` (migration aplicada e estado
   carregado do PostgreSQL) e abrir o painel para confirmar que
   configuração e histórico continuam lá.

## Backup e restauração do banco

- `./backup.sh` gera `backups/cardgraf-backup-<data>.tar.gz.enc`
  (banco + anexos, criptografado com a chave dela, permissão 600;
  `./backup-banco.sh` é apelido). Sem chave configurada, o backup
  automático recusa — rode `./instalar-backup-automatico.sh`.
- `./testar-restauracao.sh` prova o backup em banco temporário.
- `./restaurar-banco.sh backups/<arquivo>.tar.gz.enc` pede digitar
  `RESTAURAR`, faz backup de segurança do estado atual, para só
  painel-api/painel-web, restaura banco e anexos e sobe de novo.
  WAHA e n8n não são tocados. Formato antigo `.sql.gz` ainda restaura.
