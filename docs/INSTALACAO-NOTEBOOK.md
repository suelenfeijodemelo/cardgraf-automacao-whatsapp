# Instalação no notebook (Linux Mint)

Ambiente de teste e uso manual. Índice de instalação:
[`INSTALACAO.md`](INSTALACAO.md); para produção 24h, ver
[`INSTALACAO-VPS.md`](INSTALACAO-VPS.md). Operação e ritual:
[`OPERACAO.md`](OPERACAO.md).

Pré-requisitos: Linux Mint (ou outro Linux), Docker (o instalador instala se
faltar), conta de administradora do sistema de gestão da prospecção e o
celular do número da automação em mãos para ler o QR Code.

WAHA e n8n escutam só em `127.0.0.1:3000` e `127.0.0.1:5678` — nada aberto
para a rede de casa ou para a internet.

## Caminho A — instalação nova (sem WAHA/n8n anteriores)

```bash
cd notebook
chmod +x instalar.sh alternar-modo.sh
./instalar.sh
```

O `instalar.sh`:

1. Instala o Docker se necessário (pede a senha do notebook).
2. Escolhe a imagem do WAHA conforme o processador.
3. Pergunta o número de WhatsApp da automação e o login do sistema de gestão
   (a senha não aparece ao digitar) e cria o `.env` com permissão `600`,
   gerando as chaves localmente, sem exibir nenhuma.
4. Sobe WAHA + n8n já em **simulação** e mostra o estado dos containers.

## Caminho B — já existem containers `waha` e `n8n` (caso real da Suelen)

Quem já tinha WAHA e n8n rodando no notebook (com workflows e sessão que não
podem ser perdidos) **não** sobe a pilha nova — as portas 3000/5678 já estão
ocupadas e os dados estão nos containers antigos. O caminho é adaptar:

```bash
cd notebook
chmod +x adaptar-containers-antigos.sh alternar-modo.sh
./adaptar-containers-antigos.sh
```

Diagnóstico que motivou esse script (20/12/2026): o n8n antigo rodava solto,
sem compose, na rede `bridge`, com os dados no volume `n8n_data` e sem a
variável que libera `$env`; o WAHA vinha de um compose próprio, na rede
`waha_default`, com as sessões em pasta local e `WAHA_API_KEY` configurada.
Redes diferentes = o n8n não enxergava o WAHA pelo nome.

O script, sem apagar nada:

1. Confere containers `n8n`/`waha`, volume `n8n_data` e rede `waha_default`.
2. Lê a `WAHA_API_KEY` do container do WAHA localmente, sem exibir. Se ela
   estiver guardada como hash (`sha512:`), para sem fazer nada.
3. Mostra o que vai fazer e pede confirmação digitando `SIM`.
4. Pergunta o número da automação e o login da gestão; cria `.env-cardgraf`
   (permissão `600`) com as variáveis, incluindo
   `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` e `WAHA_URL=http://waha:3000`.
5. Para o n8n atual e renomeia para `n8n-antes-cardgraf` (guardado).
6. Sobe um novo container `n8n`: mesma imagem, mesmo volume `n8n_data`
   (conta e workflows intactos), rede `waha_default`, porta só local.
7. Não toca no WAHA nem na sessão do WhatsApp. Se algo falhar, volta atrás
   sozinho e religa o n8n antigo.

Para desfazer manualmente um dia:

```bash
docker stop n8n && docker rm n8n && docker rename n8n-antes-cardgraf n8n && docker start n8n
```

## Conectar o WhatsApp (WAHA)

1. Abrir `http://localhost:3000/dashboard` (usuário/senha estão no arquivo de
   ambiente local).
2. **Start New**, nomear a sessão exatamente **`default`** e iniciar. Sessão
   recém-criada nasce `STOPPED`: clicar no **play ▶** da linha dela até virar
   `SCAN_QR_CODE`.
3. No celular do número da automação: WhatsApp → Aparelhos conectados →
   Conectar um aparelho → ler o QR Code. Nunca compartilhar print do QR.
4. Aguardar o status **`WORKING`**.

## Importar o workflow (n8n)

1. Abrir `http://localhost:5678` e criar a conta de dona na primeira vez.
2. Importar `notebook/workflow-cardgraf-prospeccao.json`
   (“CardGraf — Prospecção WAHA (até 15, manual)”).
3. Executar manualmente em simulação e conferir a lista no OUTPUT.
4. Seguir o ritual do [`OPERACAO.md`](OPERACAO.md#ritual-simulação--teste-com-1--15): simulação → teste com 1 →
   15, usando `./alternar-modo.sh`.

Detalhe de interface: se o Firefox traduzir a página do n8n automaticamente,
os textos ficam deformados — desligar a tradução naquela página. E o OUTPUT
antigo continua visível até executar de novo; erro “que continua” depois de
corrigir geralmente é a execução anterior.

## Variáveis

Modelo comentado em [`../.env.example`](../.env.example). As que importam no
dia a dia: `SIMULACAO`, `LIMITE_POR_EXECUCAO`, `PERMITIR_FORA_HORARIO`,
`NUMERO_ESPERADO`, `INTERVALO_MIN_SEGUNDOS`/`INTERVALO_MAX_SEGUNDOS` e
`ADICIONAR_OPCAO_SAIR`. Mudou variável no arquivo, o container do n8n precisa
ser recriado para enxergar — é o que o `alternar-modo.sh` faz.
