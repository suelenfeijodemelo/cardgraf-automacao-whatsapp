# Regras e travas da automação

Estas regras foram definidas pela Suelen em 20/12/2026 e valem para qualquer
mudança neste repositório. Se um pedido contradisser este documento, parar e
perguntar antes de mudar.

## Quem pode ser contatado

1. Só loja com status **“Não contatado”**, tipo WhatsApp, telefone utilizável
   e mensagem cadastrada. Loja “Mensagem enviada”, “Respondeu”, “Pediu
   orçamento”, “Fechou pedido” ou “Sem interesse” **nunca** entra na fila.
2. Loja só com link curto `wa.me/message/...` é pulada (não tem número).
3. Loja com anotação anterior “Sem WhatsApp confirmado” não é tentada de novo.
4. Atenção: loja contatada manualmente sem atualizar o status continua
   “Não contatado” e pode ser selecionada. Conferir a lista da simulação
   antes de qualquer envio real.

## Limites e horário

5. **No máximo 15 envios por execução** (`LIMITE_POR_EXECUCAO`) e, desde
   as fases 1/2/3, **15/dia no total somando prospecção + promoções**
   (limite global, regra 55).
6. Envio real só dentro da **janela de envio configurada no painel**
   (dias da semana + hora de início/fim, America/Recife; padrão
   **segunda a sábado, 8h–18h**, decisão de 21/12/2026 — regra 65).
   Fora da janela, só com `PERMITIR_FORA_HORARIO=true`, que existe
   apenas para o modo `teste1-agora` (1 envio) no notebook e deve ser
   desligado logo depois; ele não libera o agendamento.
7. Pausa de **60–120 segundos entre envios reais** (não depois de número
   pulado), para não parecer robô disparando em massa.
8. Na VPS, o agendamento dispara **todo dia às 9h** e só envia se as
   9h estiverem dentro da janela configurada (regra 65); fora dela, a
   execução é ignorada com o motivo registrado. O workflow importa
   **desativado**; o interruptor Active só liga no fim do ritual de teste.

## Número e sessão

9. A automação só envia se a sessão `default` do WAHA estiver `WORKING` e
   conectada no número de `NUMERO_ESPERADO`. Número diferente = nada enviado.
10. A comparação ignora o nono dígito dos dois lados (o WhatsApp guarda
    alguns números brasileiros sem ele).
11. O mesmo número não fica conectado em dois lugares: ao conectar na VPS,
    desligar a sessão do notebook antes (e vice-versa).
12. Sem `NUMERO_ESPERADO` configurado, o workflow não envia nada
    (falha fechada).

## Envio e marcação

13. Antes de enviar, verificar se o número tem WhatsApp testando **com e sem
    o nono dígito**. Sem WhatsApp confirmado: pular, anotar
    “Sem WhatsApp confirmado em AAAA-MM-DD (automação WAHA/n8n)” no cadastro,
    manter o status “Não contatado” e seguir para a próxima candidata.
14. A reserva de candidatas é maior que o limite (teste de 1 → até 15
    candidatas; modo 15 → até 85), para o lote completar o limite mesmo
    pulando números inválidos.
15. Só marcar **“Mensagem enviada”** (com data de contato e observação)
    **depois** que o WAHA aceita o envio. Nunca marcar antes.
16. Se enviar e a marcação falhar: resultado `ENVIADO_MAS_NAO_MARCADO`, lote
    para, marcação é feita à mão. Nunca reenviar para “confirmar”.
17. Erro sério de envio para o lote no primeiro caso (pode ser sessão caída
    ou bloqueio). Número sem WhatsApp **não** para o lote.
18. A mensagem leva ao final “Se não quiser receber mensagens da CardGraf SG,
    responda SAIR.” (`ADICIONAR_OPCAO_SAIR=true`).

## Ritual obrigatório

19. Toda instalação nova, troca de número ou mudança de mensagem repete:
    **simulação → teste com 1 → só então 15** (e só depois ligar o
    agendamento). Sem pular etapas.
20. Envio real é **automático, sem confirmação digitada** (decisão da Suelen
    em 20/12/2026 — nada de digitar `ENVIAR`). Quem liga/desliga é o
    **interruptor de envios reais do painel**, além de pausar/retomar e do
    agendamento; desligado, tudo roda em simulação. A ativação inicial
    continua passando pelo ritual da regra 19; depois de ativado, roda
    sozinho todo dia.
21. Terminou o teste, voltar para `./alternar-modo.sh simulacao`.

## Segurança e segredos

22. WAHA e n8n só em `127.0.0.1`. Na VPS, painéis só por túnel SSH; firewall
    libera apenas o SSH.
23. Segredo nenhum no Git, no chat ou em print: `.env`, `.env-cardgraf`,
    sessões do WhatsApp e backups estão no `.gitignore`. Senhas e chaves são
    geradas na própria máquina; login da gestão é digitado no terminal.
24. QR Code do WhatsApp nunca é compartilhado.
25. Nada crítico vive só na VPS: a lista de lojas fica no sistema de gestão e
    este repositório reinstala tudo em outra máquina em minutos.

## Resposta automática

27. Resposta automática só para quem recebeu prospecção (execução real ou
    loja "Mensagem enviada" no sistema de gestão) e ainda não foi atendido:
    primeira resposta recebe o "aguarde um momento" com as perguntas
    (pedido, de onde é, arte pronta — sem mencionar cálculo de entrega);
    a resposta com os detalhes gera protocolo sequencial e é encaminhada
    com o WhatsApp do cliente para o número configurado da CardGraf.
28. Sem loop: mensagem do próprio número, grupo, status e duplicada do
    WAHA são ignorados. Depois de encaminhado, só humano atende. `SAIR`
    encerra e marca "Sem interesse". O interruptor do painel liga/desliga;
    nasce desligado. Se o destino for o próprio número da sessão, não
    encaminha — fica só no painel (ou configure número alternativo).

## Arquitetura e manutenção

Mesmos princípios do Sistema de Pedidos CardGraf, para corrigir fácil
daqui a meses. Mapa completo em [`ARQUITETURA.md`](ARQUITETURA.md).

30. **Separação de responsabilidades:** tela (`painel/web/` —
    `index.html`, módulos `js/` por aba, `style.css`) só mostra e pede;
    `painel/api/server.js` é a fachada HTTP fina (rotas, login/sessão,
    estáticos); regra pura mora em `painel/api/lib/`. Decisão separada
    de efeito: quem decide é `api/lib/`, quem envia/salva/marca é o
    serviço/cliente.
31. **Regra única centralizada:** telefone/`@lid`/nono dígito só em
    `api/lib/domain/telefones.js`; data/horário (America/Recife) só em
    `api/lib/domain/datas.js`; hash de senha só em `api/lib/seguranca/senha.js`; texto padrão só
    em `api/lib/domain/textos.js`. Nunca copiar a regra para outra função do
    painel. Exceção assumida: os workflows do n8n repetem telefone/
    horário porque o Code node não importa módulos — ao mudar a regra
    em `api/lib/`, espelhar nos dois workflows e registrar no changelog.
32. **Regra de negócio isolada e testável:** regra nova nasce em `api/lib/`,
    sem rede e sem estado, com teste unitário em
    `painel/testes/unitarios.js`.
33. **Erro corrigido ganha teste** que reproduz o erro real (unitário se
    a regra é pura, mock em `painel/testes/mock-e-teste.js` se envolve
    rede/estado), e entra em `docs/ERROS-E-CORRECOES.md` com sintoma,
    causa, correção e lição.
34. **Refatoração não muda comportamento nem tela** e roda a suíte
    inteira antes e depois (`npm --prefix painel test`). Uma rodada
    por vez, pequena e verificável; o plano das próximas fica em
    `docs/ARQUITETURA.md`.
35. **Documentação junto da mudança:** `CHANGELOG.md` sempre; manual,
    `ARQUITETURA.md` e `PAINEL.md` quando comportamento ou estrutura
    mudarem. Nada de "documento depois".
36. **Commits por tema ao publicar**, em português, descrevendo o que
    mudou em cada parte — igual ao Sistema de Pedidos. Manual, README
    e changelog atualizados no mesmo conjunto.
37. **Sem dependência nova sem perguntar** (custo zero, regra 29): o
    painel é Node com uma única dependência (driver `pg`, regra 44),
    para rodar leve na VPS de 4 GB.
38. **Log sem segredo e sem conteúdo de mensagem:** motivo + remetente
    mascarado, como já fazem as mensagens ignoradas da resposta
    automática. Formato único `[componente] mensagem` via
    `api/lib/http/log.js`.
39. **Camadas separadas, fachada fina:** `painel/api/server.js` só tem
    rotas HTTP, login/sessão e arquivos da tela. Aplicação mora nos
    serviços (`api/lib/services/servico-*.js`), API externa nos clientes
    (`api/lib/clientes/cliente-*.js`), persistência no repositório do banco
    (`api/lib/repositories/repositorio-banco.js` + `api/lib/repositories/banco/`) e regra pura em
    `api/lib/` sem rede. Backend em `painel/api/`, frontend estático em
    `painel/web/`, testes em `painel/testes/`.
    Rota não ganha regra de negócio; serviço não monta HTTP; cliente
    não decide comportamento.
40. **DTO em toda fronteira:** entrada da tela, webhook do WAHA,
    execução do workflow e resposta de API externa (WAHA, gestão, n8n)
    são validados e convertidos em `api/lib/dto/dto.js`, num lugar só. Campo
    errado gera erro nomeando o campo. Dentro do painel só circulam
    objetos já conferidos.
41. **Banco de dados de verdade (decisão da Suelen, 21/12/2026):**
    configuração, contatos, histórico, protocolos, mensagens
    processadas e sessões moram no **PostgreSQL** (serviço `banco` do
    compose, só rede interna, senha só no `.env`), nunca em arquivo de
    estado. Schema muda só por **migration SQL numerada nova** em
    `painel/api/migrations/`, aplicada na subida e registrada em
    `schema_migrations`. **Migration aplicada não se edita** — igual ao
    banco do Sistema de Pedidos. Sem banco, o painel não sobe e o erro
    nomeia a causa; nada de voltar para arquivo em silêncio. Backup do
    banco com `vps/backup-banco.sh`, fora da VPS e nunca no GitHub.
42. **Configuração validada na subida:** variável que falta ou está em
    formato inválido aparece no log com o nome da variável e o que
    fazer, sem imprimir valor de segredo (`api/lib/http/configuracao.js`).
    Falha fechada continua: sem número esperado válido, nada envia.
43. **Erro com causa nomeada e envelope único:** toda resposta de erro
    da API sai como `{ erro, codigo, campo? }`, com `codigo` estável em
    pt-BR maiúsculas (tabela no README) e `campo` na validação de entrada. Erro que
    chega na tela ou no log diz o que falhou (campo, serviço, status),
    nunca só "algo deu errado" (`api/lib/http/erros.js`). Corpo de erro de
    API externa é resumido sem vazar segredo nem telefone inteiro.
44. **Dependência só com justificativa registrada:** o painel tem uma
    única dependência, o driver `pg` do PostgreSQL (protocolo com
    SCRAM-SHA-256 não se escreve na mão; `node:sqlite` é arquivo e foi
    descartado pela decisão de banco de verdade). Biblioteca nova só
    com decisão e justificativa em `docs/ARQUITETURA.md` e no
    changelog, fixada no `package-lock.json`.
45. **Atualização sem derrubar o que funciona:** subir serviço novo ou
    reconstruir o painel não derruba WAHA nem n8n nem perde a sessão
    do WhatsApp; caminho de atualização da VPS já instalada é script
    próprio, idempotente e documentado (`vps/atualizar-banco.sh`).
46. **Limpar banco não é opção do painel:** por decisão da Suelen em
    21/12/2026, não há botão visível, rota HTTP nem DTO para apagar o
    banco (`POST /api/banco/limpar` removida, responde 404). A limpeza
    dos dados operacionais existe só como função interna de manutenção
    fora da tela/API (`docs/OPERACAO.md`), sempre com backup antes;
    apaga só contatos, históricos e mensagens processadas e reinicia o
    protocolo, preservando configuração, sessões, estrutura/migrations,
    listas, anexos, opt-outs e a sessão do WhatsApp. Não recriar botão
    escondido nem rota equivalente sem decisão nova dela.
47. **Rota nova nasce completa:** DTO na fronteira, teste no
    guarda-chuva de rotas (`painel/testes/mock-e-teste.js`), entrada na
    tabela de rotas do README e na coleção de `docs/postman/` (sem
    segredo, IP ou número real), tudo no mesmo conjunto.
48. **Anexo da mensagem validado por conteúdo:** imagem JPG/PNG/WebP
    ou PDF de até 5 MB, conferido pela assinatura do arquivo em
    `api/lib/domain/anexos.js` (renomear extensão não engana), guardado no
    banco fora do repositório e enviado com o texto como legenda.
    Anexo recusado pelo WAHA não marca como enviado e registra o
    motivo.
49. **Promoção só para quem autorizou, até 15 por dia:** listas de
    promoção respeitam as mesmas travas da prospecção e um limite
    próprio de **15 envios por dia somando todas as listas** (data de
    Recife; pulado/erro não consome). Quem respondeu SAIR entra em
    opt-out permanente e nunca mais recebe, nem promoção; a limpeza
    do banco preserva listas, anexos e opt-outs. A tela avisa o risco
    de bloqueio por denúncia de spam.
50. **Repositório pronto para ser público:** nenhum segredo, IP, número
    temporário ou número de teste em arquivo versionado — exemplo é
    sempre placeholder; o número comercial público divulgado só aparece
    onde já aparece. Sanitização conferida por grep antes de publicar
    (ver `AGENTS.md`).
51. **Padrão oficial sem microsserviços exagerados:** containers por
    responsabilidade (`painel-web`, `painel-api`, `banco`, `waha`,
    `n8n`, `cloudflared` opcional), integração centralizada na API
    (clientes com DTO) e sistema de gestão/pedidos sem acoplamento
    inventado — só leitura de fila e marcação de status pela API dele.
    Serviço ou integração nova só com decisão registrada em
    `ARQUITETURA.md`. Etapas na ordem: operação segura → painel+banco
    → fase 1 (2FA/auditoria/schemas/saúde/backup) → fase 2 (acesso
    público seguro + documentação) → publicação, sempre com validação
    dela entre etapas.
52. **Acesso público só do painel-web, pelo caminho recomendado:**
    Cloudflare Tunnel + Access (só o e-mail dela, nenhuma porta
    aberta) é o padrão; subdomínio + Caddy e túnel SSH são
    alternativas documentadas. WAHA, n8n, `painel-api` direto e banco
    nunca ganham hostname público nem porta na internet — nem
    temporário. Token do túnel é senha: só no `.env` da VPS.
53. **2FA, auditoria e saúde fazem parte do painel:** 2FA TOTP é
    opcional e quem não ativar não é afetado; auditoria registra
    login, interruptores, modo, mensagem, listas, promoções, 2FA e
    alertas de saúde sem senha, código ou conteúdo de mensagem;
    alerta de saúde aparece no painel (sem canal externo inventado).
54. **Backup criptografado e testado:** backup diário do banco +
    anexos com a chave dela fora do repositório, retenção definida e
    teste de restauração em banco temporário. Backup sem criptografia
    não sai da VPS; chave perdida = backup ilegível, por isso a cópia
    da chave fora da VPS faz parte da instalação.

## Custo

29. Custo zero é o padrão. Serviço pago só com custo total, renovação e
    cancelamento explicitados antes da contratação. Hoje: VPS EletricHost
    R$ 35,92/mês no Pix, sem fidelidade (ver `INSTALACAO-VPS.md`).

## Risco conhecido

O WAHA não é a API oficial do WhatsApp. Denúncia de spam pode bloquear o
número — inclusive, no futuro, o número comercial divulgado da CardGraf.
Limite diário, pausas, horário comercial e opção SAIR reduzem, não eliminam,
esse risco.

## Fases 1/2/3 — limite global, fila, alertas e funil (21/12/2026)

55. **Limite GLOBAL de 15 envios/dia** somando prospecção + promoções,
    contador único no PostgreSQL por data de America/Recife
    (migration `004`), reserva atômica: concorrência nunca estoura.
    Teste de fluxo e simulação não consomem; número pulado/erro não
    consome (reserva liberada se o WAHA não aceitar).
56. **Opt-out central único:** SAIR em qualquer conversa grava na
    tabela única e bloqueia prospecção **e** promoções, para sempre.
    Preservado em limpeza/manutenção; workflow e painel consultam
    antes de enviar.
57. **Fila idempotente:** todo envio real reserva no painel antes de
    sair, com chave origem+loja/lista+telefone normalizado+data e
    estados `pendente/enviando/aceito/marcado/falhou/incerto` com
    transições validadas. Reexecutar no mesmo dia não reenvia para
    quem já recebeu. Reinício no meio (`enviando` preso) vira
    `incerto` na subida e **nunca reenvia sozinho**; aceito mas não
    marcado também é `incerto`, resolvido manualmente no painel.
58. **O painel decide, o n8n executa:** limite, opt-out, horário,
    interruptor e pausa são decisão do painel; o workflow reserva e
    transiciona pelos endpoints internos. Sem painel, envio real não
    sai (falha fechada).
59. **Alertas por e-mail (Brevo)** para sessão caída, agendamento que
    não rodou, backup que falhou e encaminhamento pendente: chave só
    no `.env` da VPS, destinatário padrão
    `suelenfeijodesigner@gmail.com` (`ALERTA_EMAIL_DESTINO` troca),
    anti-spam de 1/hora/tipo, auditoria e botão de teste logado. Sem
    Brevo configurado, o alerta fica no painel/auditoria — nunca some
    em silêncio. E-mail de alerta não leva dado de cliente.
60. **Versões fixas e rollback:** imagens Docker com tag fixa nos
    compose/Dockerfiles; atualizar versão é decisão separada,
    conferindo a que já roda. `atualizar.sh` guarda a referência
    anterior e `rollback.sh` volta o painel sem tocar WAHA/n8n/banco
    (migrations aditivas, sem restaurar banco no rollback de código).
61. **Backup externo no Google Drive dela via rclone** (decisão de
    21/12/2026): só pacote já criptografado, pasta privada sem link e
    sem compartilhamento conferida antes do primeiro envio, retenção
    local e no Drive, chave de criptografia fora da VPS, fora do repo
    e fora do Drive. Autorização do rclone é clique dela no terminal
    da VPS; token nunca no chat/repo.
62. **Funil e marcação manual:** enviadas/respostas/SAIR/protocolos são
    medidos; orçamento/pedido é marcação manual por protocolo, com
    auditoria. Integração protocolo→lead com o Sistema de Pedidos é
    só desenho (`INTEGRACAO-PEDIDOS.md`) até ela decidir — sem
    acoplar código/banco dos dois sistemas.
63. **Pausa automática por SAIR:** se a fração de SAIR sobre as
    enviadas passar do percentual configurável (com mínimo de
    envios), prospecção e promoções pausam com registro/auditoria e
    só voltam com retomada manual no painel.
64. **Menu numerado opcional** na resposta automática (ligar/desligar
    e texto no painel). Desligado, vale o fluxo atual das 3 perguntas,
    sem mudança. Acesso ao painel pelo celular (Tunnel + Access) fica
    para depois, só documentado — não ativar sem decisão nova dela.

65. **Janela de envio configurável (21/12/2026):** dias e horários de
    envio real são escolhidos no painel (aba Início, cartão "Janela de
    envio"), valendo para prospecção e promoções, com auditoria da
    mudança. Padrão preservado: seg–sáb, 8h–18h (Recife). Validação:
    pelo menos um dia e hora de início antes da de fim (horas
    inteiras, fim até 24). Configuração inválida ou painel fora do ar
    cai no padrão (falha fechada); simulação nunca é barrada pela
    janela. O agendamento das 9h continua separado e também respeita
    a janela: janela sem as 9h (ex.: 18h–21h) significa envio manual
    nesse horário, sem disparo automático às 9h.
66. **Sessão do WhatsApp pelo painel (21/12/2026):** o cartão "Sessão
    do WhatsApp" mostra status e número e comanda iniciar, parar
    (com confirmação), reiniciar e reconectar a sessão `default` pela
    API do WAHA, sempre atrás do login do painel, com auditoria. O
    QR Code só aparece logada, vindo do WAHA pela API do painel —
    nunca gravado em log/banco, nunca compartilhado (regra 24), e a
    chave do WAHA nunca chega ao navegador.
67. **Plano B de reconexão, com limite honesto (21/12/2026):** a
    sessão persiste nos arquivos de `waha-sessions/` no volume;
    reiniciar container/VPS reconecta sem novo QR enquanto o vínculo
    for válido, o botão Reconectar reaproveita a sessão salva e o
    backup criptografado inclui a sessão para recuperar após troca
    de VPS (`vps/restaurar-sessao-waha.sh`). Arquivo de sessão é
    credencial: só dentro do pacote criptografado, nunca em pacote
    aberto, repo ou chat. **Se o WhatsApp deslogar o aparelho
    vinculado ou a sessão expirar de verdade, não existe reconexão
    sem ler QR/código de pareamento no celular** — nenhum truque
    contorna isso com segurança; backup velho de sessão revogada não
    revive.

## Regras de desenvolvimento (decisão da Suelen, 25/12/2026)

Estas regras valem para agentes de IA e pessoas trabalhando no
projeto, no padrão do Sistema de Pedidos CardGraf. O resumo
operacional está no `AGENTS.md`; aqui fica o registro da decisão.

1. **Branch `dev` é a sala de testes; `main` é produção.** Trabalho
   novo entra na `dev` em commits por tema em português. A VPS, pelo
   vigia, só lê e aplica a `main`. Promoção `dev` → `main` só com
   aprovação da Suelen, suíte verde, documentação atualizada e
   teste real dela.
2. **Backend e frontend separados.** Backend em `painel/api/`
   (rotas, serviços, repositório, DTOs e regras puras), frontend em
   `painel/web/` (tela estática servida pelo nginx, que repassa
   `/api/` na rede interna). Facilidade de manutenção é critério de
   aceite, não enfeite.
3. **Antes de implementar:** analisar a arquitetura atual;
   identificar módulos, componentes, serviços, rotas, banco e
   dependências; verificar se já existe algo semelhante; preservar
   o que funciona; não alterar regra existente sem explicar o
   impacto antes; não mexer em vários módulos ao mesmo tempo sem
   necessidade.
4. **Apresentar cada módulo antes de começar:** o que será alterado,
   arquivos modificados, tabelas do banco afetadas, funcionalidades
   que podem sofrer impacto e como será o teste. Só implementar
   após o OK da Suelen.
5. **Etapas pequenas e verificáveis**, com testes unitários e de
   integração executados após cada implementação e documentação
   atualizada na mesma rodada.
6. **Nada é concluído sem teste real.** Suíte verde não substitui a
   prova no ambiente dela (painel, celular, VPS) quando a mudança
   toca tela, fluxo ou operação.
7. **Estudo separado da versão principal:** mapa, dicionário e
   comentários de aprendizado vivem em `docs/estudo/` e na branch
   `dev`, sem misturar com produção.
8. **Comentários de código, um arquivo por vez**, em português
   simples e sem alterar lógica: topo com para que serve, quem
   chama e o que chama; função com o que recebe, devolve e exemplo;
   dentro, o porquê das regras. Confirmar por diff que só
   comentários mudaram e rodar a suíte ao final.
