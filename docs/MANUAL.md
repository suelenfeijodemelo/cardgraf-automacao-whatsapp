# Manual — índice da documentação

Este é o índice de tudo que está documentado sobre a automação de
prospecção da CardGraf SG (n8n + WAHA + painel Node/PostgreSQL).
Cada assunto mora num documento só; aqui fica o mapa para achar rápido.

## Para usar no dia a dia (sem termos técnicos)

- [`FASE-0-CHECKLIST.md`](FASE-0-CHECKLIST.md) — **roteiro da dona
  antes da rotina**: atualizar a VPS, Saúde/Auditoria/2FA, alertas,
  backup automático + Drive, testar restauração, repetir o teste de
  fluxo, decidir a mensagem, publicar os repositórios e o acesso pelo
  celular (que fica para depois). Envios reais/agendamento desligados
  até o ritual final.
- [`GUIA-PAINEL.md`](GUIA-PAINEL.md) — o painel explicado em linguagem
  simples: as 5 abas, os interruptores, saúde dos serviços, 2FA,
  auditoria, testar o fluxo e o que fazer quando algo parecer errado.
- [`ACESSO-PUBLICO-SEGURO.md`](ACESSO-PUBLICO-SEGURO.md) — abrir o
  painel de qualquer lugar pelo caminho recomendado (Cloudflare
  Tunnel + Access, só o e-mail dela, nenhuma porta aberta), o que
  depende dos cliques dela e as alternativas (Caddy, túnel SSH).

## Para operar

- [`OPERACAO.md`](OPERACAO.md) — operação completa: modos, ritual
  simulação → teste com 1 → 15, rotina no notebook e na VPS, resposta
  automática, trocar a mensagem de todas as lojas, trocar o número do
  WhatsApp, atualizar, **backup e restauração do banco** e o que fazer se a sessão do WhatsApp cair.
- [`REGRAS.md`](REGRAS.md) — regras e travas definidas pela dona que
  não podem quebrar (quem pode ser contatado, limites, horário,
  número/sessão, envio e marcação, segurança, arquitetura, custo).

## Para instalar

- [`INSTALACAO.md`](INSTALACAO.md) — índice de instalação: qual
  ambiente escolher (notebook × VPS) e o caminho de cada um.
  - [`INSTALACAO-NOTEBOOK.md`](INSTALACAO-NOTEBOOK.md) — notebook
    Linux Mint, inclusive adaptar containers WAHA/n8n que já existiam.
  - [`INSTALACAO-VPS.md`](INSTALACAO-VPS.md) — VPS de produção 24h:
    contratação, instalador, túnel SSH, acesso público (Tunnel +
    Access recomendado), atualização e backup/restauração.

## Para entender e mexer no código

- [`../AGENTS.md`](../AGENTS.md) — instruções para agentes de código:
  mapa de pastas, camadas, regras invioláveis, comandos de teste e
  checklist de entrega. **Leia antes de alterar qualquer coisa.**
- [`ARQUITETURA.md`](ARQUITETURA.md) — padrão oficial e etapas,
  diagrama de arquitetura (Mermaid + imagem), camadas (`painel/api/` +
  `painel/web/`), DTOs, banco e migrations, fluxo de dados
  (prospecção, webhook, resposta automática, encaminhamento), envelope de erro, onde mexer para cada tipo de correção e
  exceções conhecidas.
- [`BANCO-DE-DADOS.md`](BANCO-DE-DADOS.md) — diagrama ER das tabelas
  do PostgreSQL (Mermaid + imagem, migrations `001`–`004`), FK real ×
  referência lógica, schemas/views, anexos em volume e o papel de
  cada tabela em linguagem simples.
- [`PAINEL.md`](PAINEL.md) — o painel em detalhe: o que a tela mostra e
  faz, resposta automática, teste de fluxo, segurança do login, 2FA,
  saúde, auditoria, acesso público e migração futura para Tailscale.
- [`TESTES.md`](TESTES.md) — as quatro suítes (unitários, banco,
  falhas, mocks) e o CI,
  como rodar, o que cada uma cobre e a regra do guarda-chuva de rotas.
- [`postman/`](postman/) — coleção Postman da API do painel e ambientes
  local/VPS sem segredos, para exercitar as rotas na mão.
- [`ERROS-E-CORRECOES.md`](ERROS-E-CORRECOES.md) — erros reais já
  acontecidos, com sintoma, causa, correção e lição. Consulte antes de
  investigar um problema do zero; o que ainda depende de validação no
  aparelho/servidor real está marcado como pendente.

## Para estudar o projeto

- [`estudo/MAPA.md`](estudo/MAPA.md) — **mapa e dicionário de
  estudo** em linguagem simples: o que cada pasta faz, onde alterar
  cada funcionalidade, relação frontend/backend, fluxo de
  comunicação, as 17 tabelas do banco e o significado dos termos
  (API, rota, service, repository, migration, token, autenticação,
  autorização, testes). Material de aprendizado, separado da versão
  principal; comentários de código entram um arquivo por vez.

## Histórico e visão geral

- [`../README.md`](../README.md) — visão geral estilo portfólio:
  problema, funcionalidades, arquitetura, stack, API, banco, segurança,
  decisões e limitações.
- [`../CHANGELOG.md`](../CHANGELOG.md) — histórico de mudanças, da mais
  nova para a mais antiga.

## Atalhos por pergunta

| Pergunta | Onde |
|---|---|
| "Como uso o painel hoje?" | [`GUIA-PAINEL.md`](GUIA-PAINEL.md) |
| "Posso ligar os envios reais?" | Ritual em [`OPERACAO.md`](OPERACAO.md#ritual-simulação--teste-com-1--15) |
| "O WhatsApp desconectou, e agora?" | [`OPERACAO.md`](OPERACAO.md#se-a-sessão-do-whatsapp-cair) |
| "Como faço backup / restauro?" | [`OPERACAO.md`](OPERACAO.md#backup-do-banco) |
| "Quero zerar os dados do painel" | Não há botão no painel; manutenção em [`OPERACAO.md`](OPERACAO.md#limpeza-operacional-de-manutenção-fora-do-painel) |
| "Deu um erro que já vi antes" | [`ERROS-E-CORRECOES.md`](ERROS-E-CORRECOES.md) |
| "Vou mexer no código" | [`../AGENTS.md`](../AGENTS.md) e [`ARQUITETURA.md`](ARQUITETURA.md) |
| "Quero entender/aprender o projeto" | [`estudo/MAPA.md`](estudo/MAPA.md) |
| "Quais são as rotas da API?" | [`../README.md`](../README.md#api-do-painel) e [`postman/`](postman/) |
| "Como abro o painel do celular, de qualquer lugar?" | [`ACESSO-PUBLICO-SEGURO.md`](ACESSO-PUBLICO-SEGURO.md) (Tunnel + Access) |
| "Como ativo o 2FA / vejo a saúde e a auditoria?" | [`GUIA-PAINEL.md`](GUIA-PAINEL.md) e [`PAINEL.md`](PAINEL.md) |
| "Quais variáveis de ambiente existem?" | Tabela completa em [`OPERACAO.md`](OPERACAO.md#variáveis-de-ambiente-tabela-completa-sem-valores) |
| "Qual é o roteiro antes de ligar a rotina?" | [`FASE-0-CHECKLIST.md`](FASE-0-CHECKLIST.md) |
| "Como o protocolo vira lead no Sistema de Pedidos?" | Só desenho: [`INTEGRACAO-PEDIDOS.md`](INTEGRACAO-PEDIDOS.md) |


## Anexo e promoções

Imagem/PDF junto da mensagem e listas de promoção estão no
[guia do painel](GUIA-PAINEL.md) para o uso diário e em
[PAINEL.md](PAINEL.md) para a implementação; regras em
[REGRAS.md](REGRAS.md) (regras 48 e 49, e 55–64 das fases 1/2/3:
limite **global** de 15/dia prospecção + promoções, fila idempotente,
opt-out central, alertas, funil, pausa por SAIR e menu numerado).
