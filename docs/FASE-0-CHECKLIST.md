# Fase 0 — checklist da Suelen (antes da rotina)

Roteiro passo a passo para colocar a automação em rotina com
segurança, depois das fases 1/2/3 de código (limite global, fila
idempotente, alertas, funil — ver [`CHANGELOG.md`](../CHANGELOG.md)).
**Envios reais e agendamento continuam DESLIGADOS** durante todo este
checklist: só ligam no fim, pelo ritual simulação → teste com 1 → 15
([`OPERACAO.md`](OPERACAO.md#ritual-simulação--teste-com-1--15)).

Marque cada caixa e registre o que o passo pede (data, resultado,
print sem segredo/QR Code). Se um passo falhar, pare nele: o próximo
depende dele.

## 1. Atualizar a VPS

- [ ] Na VPS, na pasta `vps/` da instalação, subir o pacote novo e rodar
      `./atualizar.sh` (ele faz pré-voo das imagens/build antes de
      remover qualquer coisa, backup, guarda a referência da versão
      anterior para rollback e reconstrói só o painel; se parar
      nomeando uma imagem inexistente, travar a `*_IMAGE` dela no
      `.env` na versão que já roda e rodar de novo).
- [ ] Conferir `docker compose ps`: `painel-web`, `painel-api`, `banco`,
      `waha` e `n8n` de pé; sessão do WhatsApp continua conectada
      (não precisou ler QR Code de novo). Abrir a **raiz do painel**
      (`http://localhost:8080/` pelo túnel) e confirmar a tela de
      login — container de pé com a raiz em 404 já aconteceu
      (21/12/2026).
- [ ] Reimportar o workflow `vps/workflow-cardgraf-prospeccao-vps.json`
      no n8n (ele passou a reservar na fila/limite global do painel) e
      deixar o workflow **desativado** por enquanto.
- [ ] Conferir as versões fixas das imagens: antes de qualquer
      `docker compose pull`, comparar com o que já roda
      (`docker inspect cardgraf-waha --format '{{.Config.Image}}'`, idem
      n8n/banco). Se a tag do compose for diferente da que roda, ajuste
      `WAHA_IMAGE`/`N8N_IMAGE`/`POSTGRES_IMAGE` no `.env` para a versão
      atual primeiro — atualizar versão é decisão separada, com
      rollback ([`OPERACAO.md`](OPERACAO.md#rollback)). Tag do WAHA
      versionado é `latest-AAAA.M.D` (data pura não existe); se o
      `.env` estiver com `latest`/`stable` do destrave de 21/12/2026,
      travar nas versões que já rodam nesta conferência.
- Registrar: data/hora da atualização, saída resumida do
  `atualizar.sh`, versões das imagens que estão rodando.

## 2. Conferir Saúde, Auditoria e 2FA no painel

- [ ] Abrir o painel (túnel SSH, como hoje) e entrar com seu login.
- [ ] Aba Início → **Saúde dos serviços**: banco, WAHA/WhatsApp, n8n,
      gestão e backup sem problema crítico. Se houver alerta, anotar o
      texto exato antes de mexer.
- [ ] Aba Histórico → **Auditoria recente**: seu login e as operações
      aparecem, sem senha/código.
- [ ] Cartão **Segurança — 2FA**: ativar se quiser (senha atual +
      aplicativo autenticador; guardar os códigos de recuperação fora
      do celular). Sem ativar, nada muda.
- [ ] Conferir os cartões novos: **Hoje (limite global)** mostra
      prospecção + promoções de 15; **Funil** e **Alertas por e-mail**
      aparecem; nenhum aviso de campanha pausada.
- Registrar: o que a Saúde mostrou, se o 2FA foi ativado e onde os
  códigos de recuperação ficaram guardados (não o código em si).

## 3. Alertas por e-mail (Brevo)

- [ ] Criar/usar a conta Brevo e gerar uma chave de API **nova, só para
      os alertas** (não reaproveitar a do Sistema de Pedidos sem decidir).
- [ ] Na VPS, no `.env` (permissão 600, nunca no chat/repo), definir
      `BREVO_API_KEY` e `ALERTA_EMAIL_REMETENTE` (remetente verificado
      no Brevo). O destinatário padrão já é
      `suelenfeijodesigner@gmail.com` (decisão de 21/12/2026; trocável
      com `ALERTA_EMAIL_DESTINO`).
- [ ] Recriar só o painel-api (`docker compose up -d painel-api`) e, no
      painel, cartão **Alertas por e-mail → Testar alerta**.
- [ ] Confirmar que o e-mail de teste chegou.
- Registrar: data do teste e se chegou (não a chave).

## 4. Backup automático + externo no Google Drive

- [ ] Rodar `./instalar-backup-automatico.sh` (chave de criptografia
      fora do repo, backup diário 03:30, retenção 14 dias).
- [ ] **Copiar a chave de criptografia para fora da VPS** (gerenciador
      de senhas ou pen drive). Sem a chave, nenhum backup abre. A chave
      **não** vai para o Drive junto dos backups.
- [ ] Instalar/autorizar o rclone no terminal da VPS (clique seu):
      `sudo apt install -y rclone` e `rclone config` criando o remoto
      `gdrive` com a sua conta Google. Token/código só no terminal da
      VPS — nunca no chat nem no repositório.
- [ ] Conferir no Google Drive que a pasta
      `CardGraf SG — Backups privados/automacao-whatsapp` está
      **privada, sem link e sem compartilhamento** (só você com acesso).
- [ ] Rodar `./instalar-backup-drive.sh` e digitar `PRIVADO` só depois
      da conferência acima.
- [ ] Rodar `./backup.sh` e conferir no Drive que chegou um
      `cardgraf-backup-*.tar.gz.enc` (criptografado) e que a pasta
      continua privada.
- Registrar: data do primeiro backup no Drive, retenção escolhida e
  onde a cópia da chave ficou (não a chave).

## 5. Testar a restauração

- [ ] Rodar `./testar-restauracao.sh` (restaura em banco temporário,
      sem tocar o de produção).
- [ ] Se falhar, não seguir: backup que não restaura não é backup.
- Registrar: data e resultado do teste de restauração.

## 6. Repetir o teste de fluxo completo

- [ ] Interruptor da **resposta automática ligado**; envios reais e
      agendamento **desligados**.
- [ ] Aba Início → **Testar fluxo completo** com um celular seu:
      recebe a prospecção, responde, recebe o “aguarde um momento” com
      as 3 perguntas (ou o menu numerado, se você ligar), manda os
      detalhes e o encaminhamento com protocolo chega ao número da
      CardGraf.
- [ ] Conferir na aba Histórico: protocolo, fila de envios sem item
      `incerto` esquecido e funil contando.
- [ ] Se alguém responder **SAIR** no teste, conferir em “Quem pediu
      SAIR (opt-out central)” — e lembrar que esse número não recebe
      mais prospecção nem promoção.
- Registrar: data, protocolo do teste e se o encaminhamento chegou.

## 7. Decidir a mensagem das lojas

- [ ] Decidir o texto final da prospecção (o genérico novo ou o
      cadastrado por loja) e salvar na aba Mensagem.
- [ ] Se for gravar em todas as lojas: botão “Gravar no cadastro de
      todas as lojas”, digitando `TROCAR` (backup automático das
      antigas fica na VPS).
- [ ] Depois de trocar a mensagem, repetir **simulação → teste com 1**
      antes de liberar os 15 (regra 19 de [`REGRAS.md`](REGRAS.md)).
- Registrar: texto decidido, data da troca e resultado da simulação.

## 8. Publicar os repositórios (clique seu)

- [ ] Criar os dois repositórios vazios e públicos no seu GitHub
      (`cardgraf-automacao-whatsapp` e o da gestão) e marcá-los no
      GitHub App — a integração não cria repositório sozinha.
- [ ] Antes de publicar, conferir a sanitização: nenhum IP, número
      temporário/de teste ou segredo; o único telefone é o comercial
      público já presente. O CI (`.github/workflows/testes.yml`) roda
      as suítes e a conferência de sanitização a cada push/PR.
- Registrar: links dos repositórios publicados e data.

## 9. Acesso ao painel pelo celular — fica para depois

Decisão de 21/12/2026: **não ativar agora**. O painel continua só pelo
túnel SSH. Quando quiser abrir do celular, o caminho recomendado já
está documentado em
[`ACESSO-PUBLICO-SEGURO.md`](ACESSO-PUBLICO-SEGURO.md) (Cloudflare
Tunnel + Access, só o seu e-mail, nenhuma porta aberta; WAHA, n8n e
banco nunca expostos). É uma decisão separada, com os cliques na sua
conta Cloudflare — nada disso foi ligado neste roteiro.

- [ ] (Futuro, quando decidir) Seguir o guia de acesso público e
      testar do celular com 2FA ligado.

## 10. Só então: rotina

- [ ] Simulação conferida (fila certa, ninguém que já foi contatado).
- [ ] Modo **teste com 1** + interruptor de envios reais ligado, em
      horário comercial: 1 envio real, marcado na gestão, item
      `marcado` na fila, limite global contando 1.
- [ ] Liberar **15** e, por último, ligar o **agendamento seg–sáb 9h**
      (interruptor no painel + workflow Active no n8n).
- [ ] Lembrar do teto único: prospecção + promoções somam no máximo
      **15/dia**. Promoção no mesmo dia consome o mesmo limite.
- Registrar: data da estreia, primeira execução agendada e qualquer
  item `incerto` resolvido no caminho.
