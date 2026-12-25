# Postman — API do painel

Coleção para exercitar a API do painel da automação na mão, sem dados
reais e sem segredos. A referência das rotas e do envelope de erro
está no [`README.md`](../../README.md#api-do-painel) da raiz.

## Arquivos

| Arquivo | O que é |
|---|---|
| `cardgraf-painel.postman_collection.json` | Coleção completa: login/logout (com 2FA), segurança/saúde/auditoria, resumo, fila, histórico, resposta automática, mensagem/anexo, ações, promoções, limite global/fila/opt-out/alertas/funil (fases 1/2/3), rotas internas e webhook do WAHA |
| `ambiente-local.postman_environment.json` | Ambiente local/túnel SSH (`http://localhost:8080`) |
| `ambiente-vps.postman_environment.json` | Ambiente VPS (acesso público com HTTPS, endereço de exemplo) |

## Como importar

1. No Postman: **Import** → arrastar os três arquivos JSON desta pasta.
2. Selecionar o ambiente desejado (local ou VPS) no canto superior.
3. Preencher as variáveis **só no seu Postman**: `senha` sempre;
   `codigo2fa` só se o 2FA estiver ativo (digitar na hora, nunca
   exportar preenchido); `baseUrl` do ambiente VPS com o endereço
   real; `listaId` para editar/excluir/enviar promoção (vem do
   `GET /api/promocoes`); `painelToken` e `webhookToken` apenas se for
   testar as rotas internas; `itemFilaId` (vem do `GET /api/fila-envios`)
   e `protocolo` (vem do `GET /api/funil`) para resolver incerto e
   marcar orçamento/pedido. Pelo acesso recomendado (Cloudflare
   Access), o Postman esbarra na tela do Access antes da API: para
   exercitar a API, prefira o ambiente local pelo túnel SSH.
4. Rodar **Autenticação → Login** primeiro. O Postman **guarda o
   cookie de sessão automaticamente** e o envia nas requisições
   seguintes para o mesmo domínio — não copie cookie na mão nem crie
   cabeçalho `Cookie` manual. Se as rotas logadas responderem
   `NAO_AUTENTICADO`, rode o Login de novo (sessão dura 7 dias).
5. Todo `POST` logado já leva o cabeçalho `x-painel: 1` na coleção
   (proteção CSRF do painel). Sem ele, a resposta é
   `{ "erro": ..., "codigo": "SEM_PERMISSAO" }`.

## Cuidados

- **2FA com cuidado:** iniciar/confirmar/desativar têm efeito real e
  os códigos de recuperação aparecem uma única vez na resposta — não
  salve a resposta na coleção nem exporte com os códigos.
- **Nunca commitar ambiente com senha, código 2FA ou token preenchidos**, nem
  exportar a coleção com valores reais. Os arquivos desta pasta têm
  senha e tokens vazios de propósito; os valores reais vivem só no seu
  Postman e no `.env` da VPS.
- **Nenhum IP, número temporário ou número de teste** nesta pasta: o
  telefone dos exemplos é placeholder (`DDDNUMERO`,
  `55DDD9XXXXXXXX`) e o subdomínio é de exemplo. Ao testar o fluxo,
  digite o número na hora, sem salvar na coleção.
- **Ações têm efeito real** no ambiente selecionado: ligar o
  interruptor de envios reais, executar agora, aplicar mensagem em
  todas as lojas (`TROCAR`) fazem o que o nome diz. Não há requisição
  de limpar banco: a rota foi removida por decisão da dona. Confira o ambiente antes de enviar — e, em dúvida,
  comece por Login, Resumo, Fila e Histórico, que só leem.
- **Rotas internas e webhook** (`/api/interno/*`, `/api/waha/webhook`)
  usam token e, na VPS, só respondem pela rede interna do Docker. Pelo
  link público elas não são o caminho de uso; servem para testar de
  dentro do servidor ou com túnel, e para entender o formato (o
  exemplo do webhook mostra um remetente `@lid`).
- Erro sempre no envelope `{ erro, codigo, campo? }`: `codigo` é
  estável em pt-BR para programa/teste, `erro` é a mensagem para a
  pessoa e `campo` nomeia o campo errado na validação.
