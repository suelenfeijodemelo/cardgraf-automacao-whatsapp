# Guia do painel — uso diário

Guia curto, sem termos técnicos, para usar o painel da automação no
celular ou no computador. A operação completa (backup, atualização,
troca de número) está em [`OPERACAO.md`](OPERACAO.md).

## Entrar

Abra o link do painel e entre com o usuário e a senha do painel — é um
login só dele, diferente do sistema de gestão das lojas. Se o acesso
for pelo caminho recomendado (Cloudflare), antes aparece uma tela
pedindo seu e-mail e um código enviado para ele: é a primeira porta,
só o seu e-mail passa. Depois de entrar, você fica conectada por
alguns dias no mesmo aparelho. Se errar a senha 5 vezes seguidas, o
painel espera 15 minutos para deixar tentar de novo: é proteção, não
defeito. Se você ativar o 2FA (abaixo), o login pede também o código
do aplicativo autenticador.

**Esqueceu a senha do painel?** Não há botão de recuperação na tela.
Entre na VPS pelo terminal e rode:

```bash
cd ~/cardgraf-automacao-whatsapp/vps
chmod +x redefinir-senha-painel.sh
./redefinir-senha-painel.sh
```

Ele pede a nova senha duas vezes, sem aparecer ao digitar, e guarda
uma cópia de segurança da configuração anterior. Depois é só entrar
com o usuário `admin` e a nova senha. Não mande a senha pelo chat.
Se o 2FA estiver ativo, ele continua ativo: a troca é só da senha.
O detalhe operacional está em
[`OPERACAO.md`](OPERACAO.md#esqueci-a-senha-do-painel).

## As 5 abas

Embaixo da tela (no computador, também embaixo):

- **Início** — como a automação está agora e os botões de comando.
- **Fila** — as próximas lojas que receberiam a mensagem, e quem ficou
  de fora com o motivo (sem telefone, sem mensagem, já conferido sem
  WhatsApp).
- **Histórico** — o que já aconteceu: cada envio loja a loja e as
  respostas de quem voltou, com protocolo.
- **Mensagem** — o texto que as lojas recebem e o texto da resposta
  automática.
- **Promoções** — listas de promoção para quem autorizou, com o limite
  de 15 envios por dia somando todas as listas.

## Tela inicial: o que olhar

- **WhatsApp conectado** e o número conferindo: se aparecer alerta de
  sessão caída ou número errado, nada será enviado até reconectar
  (ver "Se algo parecer errado", abaixo).
- **Modo:** Simulação (só mostra quem receberia, não envia nada),
  Teste com 1 (envia para 1 loja) ou Liberado (até 15 por dia).
- **Enviadas hoje** e **última execução**: quantas saíram e como foi a
  última rodada.
- **Encaminha para:** o número que recebe o aviso quando uma loja
  responde com os detalhes. Confira se está preenchido antes de testar
  ou liberar — sem ele, o aviso fica só no painel.

## Os interruptores

- **Envios reais:** é o interruptor principal. **Desligado, nada é
  enviado de verdade** — tudo roda como simulação, mesmo no modo
  Liberado. Ligado, o envio acontece sozinho nos dias e horários
  combinados (segunda a sábado, de manhã, em horário comercial), sem
  precisar confirmar nada a cada dia. Para parar tudo na hora, desligue
  este interruptor.
- **Agendamento:** ligado, a automação roda sozinha de segunda a sábado
  às 9h. Desligado, só roda quando você tocar em **Executar agora**.
- **Resposta automática:** ligado, quem responder à mensagem recebe na
  hora o "aguarde um momento" pedindo os detalhes do pedido; quando a
  pessoa mandar os detalhes, você recebe o aviso com protocolo no
  WhatsApp da CardGraf. Desligado, ninguém recebe resposta automática.
- **Pausar / Retomar:** pausa tudo sem desligar os interruptores. Bom
  para feriado ou quando quiser segurar uns dias.

## Executar agora

Dispara uma rodada na hora, no modo escolhido. Em simulação, só lista
as lojas no Histórico. Com envios reais ligados, envia de verdade —
levando alguns minutos, porque há uma pausa entre uma loja e outra
para não parecer disparo em massa. Não toque de novo enquanto a rodada
estiver acontecendo; acompanhe pelo Histórico.

## Testar o fluxo com um celular de casa

No cartão **"🧪 Testar fluxo completo"** da tela inicial:

1. Digite o número de um celular de casa (DDD + número) e confirme.
2. A mensagem de apresentação chega nesse celular.
3. Responda da conversa: chega o "aguarde um momento" com 3 perguntas.
4. Mande os detalhes (o pedido, de onde é, se já tem a arte pronta):
   o aviso com protocolo chega no WhatsApp da CardGraf, marcado como
   teste.

Precisa da resposta automática ligada e do WhatsApp conectado. O teste
não conta no limite do dia e não marca loja nenhuma. Nenhum número de
teste fica salvo: digita na hora, toda vez.

## Aba Mensagem

- **Mensagem padrão:** o texto que as lojas recebem. Use `{nome}` onde
  quiser o nome da loja. A prévia mostra como chega no WhatsApp,
  incluindo a frase "responda SAIR" no final. Salvou texto novo? Rode
  simulação e teste com 1 antes de liberar os 15.
- **Gravar no cadastro de todas as lojas:** troca a mensagem gravada em
  todas as lojas de uma vez. Pede para digitar `TROCAR` e guarda uma
  cópia das mensagens antigas antes. Só faça quando tiver certeza do
  texto.
- **Resposta automática:** o texto do "aguarde um momento" e o número
  que recebe os avisos com protocolo.

## Histórico e aviso que não chegou

Se uma loja respondeu, gerou protocolo, mas o aviso não chegou no
WhatsApp da CardGraf, a tela inicial avisa que há encaminhamento
pendente e o Histórico mostra o botão **"Reenviar encaminhamento"**.
Toque nele para tentar de novo — o aviso fica guardado, não se perde.

## Apagar os dados do painel

Não há botão para apagar/limpar o banco no painel — foi retirado de
propósito, para nenhuma ação destrutiva ficar visível no uso diário.
Se um dia precisar recomeçar os dados do zero, isso é manutenção fora
do painel, com cópia de segurança antes, pelo passo a passo de
[`OPERACAO.md`](OPERACAO.md#limpeza-operacional-de-manutenção-fora-do-painel).

## Se algo parecer errado

- **Alerta de WhatsApp desconectado:** a sessão caiu. Nada é enviado
  até reconectar lendo o QR Code de novo — o passo a passo está em
  [`OPERACAO.md`](OPERACAO.md#se-a-sessão-do-whatsapp-cair). Não
  compartilhe print do QR Code com ninguém.
- **Nada enviou hoje:** confira, nesta ordem: interruptor de envios
  reais ligado? Agendamento ligado (ou você executou na mão)? Modo fora
  de simulação? Dentro da janela de envio configurada? WhatsApp
  conectado sem alerta? O Histórico mostra o motivo de cada rodada.
- **Loja respondeu e não recebeu o "aguarde":** confira se o
  interruptor da resposta automática está ligado. Só recebe resposta
  automática quem recebeu a mensagem da automação.
- **Senha recusada:** confira se está usando o login do painel (não o
  do sistema de gestão). Errou 5 vezes? Espere 15 minutos. Se esqueceu
  de vez, redefine pelo terminal da VPS com
  `./redefinir-senha-painel.sh`, como explicado em “Entrar”.


## Imagem ou PDF junto da mensagem

Na aba **Mensagem**, no cartão "Imagem ou PDF junto da mensagem",
escolha uma imagem (JPG, PNG ou WebP) ou um PDF de até 5 MB e toque em
**Salvar anexo**. Ele passa a ir junto da mensagem de prospecção, com
o texto embaixo da imagem/documento — inclusive no teste de fluxo.
Para tirar, **Remover anexo**. Se o arquivo for grande demais ou de
outro formato, o painel avisa o motivo e não salva.

## Promoções

Na aba **Promoções** você cria listas com nome (ex.: "Clientes de
dezembro"), a mensagem da campanha, os números (um por linha, ou
importando um CSV simples) e, se quiser, uma imagem/PDF da campanha.

- O limite é de **15 envios de promoção por dia**, somando todas as
  listas. A tela mostra quantos já foram hoje e quantos restam.
- Só envia com o interruptor de **envios reais** ligado, de segunda a
  sábado, das 8h às 18h, com pausa entre um envio e outro — pode levar
  vários minutos; não feche a tela durante o envio.
- **Só envie para quem autorizou** receber promoções. Enviar para quem
  não autorizou pode gerar denúncia e bloquear o número.
- Quem responder **SAIR** nunca mais recebe, nem promoção.
- Quem responder à promoção entra no atendimento automático, igual a
  quem responde à prospecção.
- O histórico da aba mostra, número a número, o que foi enviado, o que
  foi pulado e o motivo.

## Saúde, 2FA e auditoria

- **Saúde dos serviços** (cartão no Início): mostra se banco, WhatsApp
  (WAHA), n8n e sistema de gestão estão respondendo, e avisa em
  linguagem simples quando algo precisa de atenção — sessão caída,
  número diferente do esperado, aviso com protocolo esperando reenvio,
  mensagem enviada mas não marcada, conversa parada há dias ou
  agendamento ligado sem execução recente. Alerta aqui não é defeito
  da tela: é o painel avisando antes de você descobrir pelo silêncio.
- **Segurança — 2FA (opcional)** (cartão no Início): uma segunda
  fechadura no login. Para ativar: digite sua senha do painel, toque
  em **Ativar 2FA**, cadastre o código no aplicativo autenticador do
  celular e confirme com o código de 6 dígitos. O painel mostra 8
  **códigos de recuperação** de uso único — guarde fora do celular
  (papel ou gerenciador de senhas): são eles que salvam se o
  aplicativo sumir. Com o 2FA ativo, entrar pede senha + código.
  Para desativar, senha + código de novo. Não ativar não muda nada:
  o login continua só com senha.
- **Auditoria recente** (no Histórico): lista quem fez o quê no painel
  — entradas, interruptores, modo, mensagem, listas, promoções, 2FA e
  alertas de saúde — sem senha, sem código e sem conteúdo de
  mensagem. Serve para conferir "fui eu que liguei isso?" sem achismo.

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

## Dias e horários de envio e sessão do WhatsApp

Na aba **Início**:

- **Janela de envio:** marque os dias em que pode enviar e as horas
  de início e fim, e clique em salvar. O cartão mostra a janela
  atual e se agora está dentro ou fora dela. Fora da janela, nenhum
  envio real sai — nem prospecção, nem promoção, nem o agendamento
  das 9h. Se você escolher, por exemplo, 18h–21h, o envio nesse
  horário é manual, pelo botão "Executar agora".
- **Sessão do WhatsApp:** mostra se o WhatsApp está conectado e em
  qual número. **Reconectar** tenta voltar com a sessão salva, sem
  precisar do celular. Se aparecer o QR Code no cartão, aí sim é
  preciso ler com o celular do número da automação — quando o
  WhatsApp desvincula o aparelho ou a sessão expira de verdade, não
  existe outro caminho seguro. **Parar** pede confirmação porque
  derruba a conexão.
