# Instalação — índice

Dois ambientes, o mesmo repositório. Este documento é o índice: qual
escolher e onde está o passo a passo de cada um. Operação e ritual
depois de instalar: [`OPERACAO.md`](OPERACAO.md).

| Ambiente | Para quê | Passo a passo |
|---|---|---|
| **Notebook** (Linux Mint) | Teste e uso manual, com o notebook ligado. Só WAHA + n8n, sem painel nem banco. | [`INSTALACAO-NOTEBOOK.md`](INSTALACAO-NOTEBOOK.md) |
| **VPS** (Ubuntu 24.04) | Produção 24h em horário comercial: WAHA + n8n + painel + PostgreSQL, agendamento seg–sáb às 9h. | [`INSTALACAO-VPS.md`](INSTALACAO-VPS.md) |

## Qual escolher

- **Começando ou testando:** notebook. Custo zero, tudo em `127.0.0.1`,
  workflow executado na mão. Limitação: só roda com o notebook ligado —
  se ele só liga à noite, fora da trava seg–sáb 8h–18h, a prospecção
  não sai em horário comercial.
- **Produção:** VPS. Roda sozinha de manhã com o notebook desligado,
  com painel acessível do celular e banco de dados próprio. Custo
  mensal pequeno, sem fidelidade (detalhes e alternativas avaliadas em
  [`INSTALACAO-VPS.md`](INSTALACAO-VPS.md#por-que-vps-e-por-que-esta)).

O mesmo número de WhatsApp **não** fica conectado nos dois ao mesmo
tempo: ao migrar do notebook para a VPS, desligar a sessão de um lado
antes de ler o QR Code do outro.

## O que os dois ambientes têm em comum

- WAHA e n8n escutam **só em `127.0.0.1`** — nunca abertos para a rede
  ou para a internet. Na VPS, só o `painel-web` ganha caminho público
  (recomendado: Cloudflare Tunnel + Access, sem porta aberta — ver
  [`ACESSO-PUBLICO-SEGURO.md`](ACESSO-PUBLICO-SEGURO.md); alternativa:
  subdomínio + Caddy); banco, WAHA e n8n seguem fechados.
- Segredos são **gerados na máquina onde a automação roda** e ficam só
  no arquivo de ambiente local (permissão `600`, fora do Git). Número
  da automação e login do sistema de gestão são perguntados na
  instalação e digitados só lá — nunca vão para o chat nem para o
  repositório.
- Tudo nasce em **simulação**, com interruptores desligados. A
  ativação passa pelo ritual **simulação → teste com 1 → 15** (e só
  depois o agendamento), descrito em
  [`OPERACAO.md`](OPERACAO.md#ritual-simulação--teste-com-1--15).
- Pré-requisitos dos dois: Docker (o instalador instala se faltar),
  conta de administradora do sistema de gestão da prospecção e o
  celular do número da automação em mãos para ler o QR Code. QR Code
  nunca é compartilhado.

## Depois de instalar

1. Conectar a sessão `default` do WAHA pelo QR Code até `WORKING`.
2. Importar o workflow no n8n (manual no notebook; agendado na VPS,
   com o Active ligado para webhook/agendamento — quem comanda o envio
   é o painel).
3. Na VPS: configurar o webhook da resposta automática
   (`vps/configurar-webhook-waha.sh`), conferir o número de
   encaminhamento no painel e, se quiser, abrir o acesso público
   seguro ([`ACESSO-PUBLICO-SEGURO.md`](ACESSO-PUBLICO-SEGURO.md)).
4. Trocar a mensagem de todas as lojas pelo texto aprovado (painel ou
   script, com backup), se ainda não tiver sido trocada.
5. Ritual completo e só então liberar os 15 e o agendamento.
6. Backup do banco fora da VPS de tempos em tempos
   ([`OPERACAO.md`](OPERACAO.md#backup-do-banco)).
