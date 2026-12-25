# Banco de dados — diagrama ER (PostgreSQL)

Mapa das tabelas do painel da automação, conferido nas migrations
`painel/api/migrations/001-criar-tabelas-do-painel.sql`,
`002-anexos-e-promocoes.sql` e
`003-auditoria-schemas-e-anexos-em-arquivo.sql` (a `schema_migrations`
é criada pelo aplicador em `painel/api/lib/repositories/banco/migrations.js`).
Só estrutura: nenhum dado real neste documento nem na imagem. A
imagem abaixo é o desenho das migrations `001`–`002`; a `003`
(auditoria, schemas/views e anexo em arquivo) está no Mermaid e no
texto deste documento.

![Diagrama ER do banco da automação](diagramas/banco-de-dados-er.png)

## Como ler

- **PK** = chave primária (identifica a linha, não repete).
  **UK** = único (não repete). **FK** = chave estrangeira de verdade:
  o próprio banco garante que o valor existe na outra tabela.
- Linha contínua no Mermaid (`--`) = FK real. Linha pontilhada (`..`)
  = **referência lógica**: a ligação existe só pelo valor guardado e
  pela regra do código — o banco não confere. Neste banco há **uma
  única FK real**; o resto é referência lógica de propósito (histórico
  não pode travar exclusão, e a loja mora em outro sistema).

## Diagrama (Mermaid)

```mermaid
erDiagram
    anexos ||--o{ listas_promocao : "FK anexo_id, ON DELETE SET NULL"
    configuracao }o..o{ anexos : "lógico: id do anexo da mensagem"
    listas_promocao }o..o{ promocoes_historico : "lógico: lista_id + lista_nome guardado"
    contatos }o..o{ respostas : "lógico: protocolo / telefone"
    contatos }o..o{ optouts : "lógico: mesma chave (telefone sem 9º dígito)"
    fila_envios }o..o{ limite_diario_envios : "lógico: reserva consome o dia"
    protocolos_resultado }o..o{ contatos : "lógico: protocolo"

    configuracao {
        TEXT chave PK
        JSONB valor
        TIMESTAMPTZ atualizado_em
    }
    contatos {
        TEXT chave PK "telefone sem o 9º dígito"
        TEXT telefone
        TEXT chat_id_resposta
        TEXT lid
        TEXT chat_id
        TEXT loja_id "lógico: loja no sistema de gestão (externo)"
        TEXT nome
        TEXT estado
        TEXT protocolo UK
        TEXT primeira_resposta
        TEXT detalhes
        TEXT menu_etapa "menu numerado (004)"
        BOOLEAN teste
        TIMESTAMPTZ prospeccao_em
        BOOLEAN encaminhamento_pendente
        TEXT aviso_encaminhamento
        TEXT erro_encaminhamento
        TIMESTAMPTZ atualizado_em
    }
    respostas {
        BIGINT id PK "identity"
        TEXT tipo
        TEXT nome
        TEXT telefone
        TEXT protocolo "lógico"
        TEXT detalhe
        TIMESTAMPTZ registrada_em
    }
    execucoes {
        TEXT id PK
        TEXT origem
        BOOLEAN simulacao
        BOOLEAN ok
        INTEGER enviadas
        JSONB dados "resultado loja a loja"
        TIMESTAMPTZ registrada_em
    }
    mensagens_processadas {
        TEXT id_mensagem PK
        TIMESTAMPTZ processada_em
    }
    sessoes {
        TEXT token_hash PK "só o hash, nunca o token"
        TIMESTAMPTZ criada_em
        TIMESTAMPTZ expira_em
    }
    sequencias {
        TEXT nome PK
        BIGINT valor
    }
    importacoes {
        TEXT chave PK
        TIMESTAMPTZ feita_em
        TEXT detalhe
    }
    anexos {
        TEXT id PK
        TEXT nome
        TEXT tipo_mime
        INTEGER tamanho
        TEXT caminho_arquivo "arquivo no volume de dados (003)"
        TEXT sha256 "conferência do arquivo (003)"
        TEXT conteudo_base64 "legado, esvaziado na migração (003)"
        TIMESTAMPTZ criado_em
    }
    auditoria {
        BIGINT id PK "identity"
        TIMESTAMPTZ registrada_em
        TEXT ator
        TEXT acao
        TEXT resultado
        TEXT detalhe "curto, sem dado sensível"
        TEXT ip "não vai para a tela"
    }
    listas_promocao {
        TEXT id PK
        TEXT nome
        TEXT mensagem
        JSONB numeros "normalizados e deduplicados"
        TEXT anexo_id FK "opcional"
        TIMESTAMPTZ criada_em
        TIMESTAMPTZ atualizada_em
    }
    promocoes_historico {
        BIGINT id PK "identity"
        TEXT lista_id "lógico, sem FK"
        TEXT lista_nome "cópia do nome na época"
        TEXT telefone
        TEXT resultado
        TEXT motivo
        DATE data_recife "alimenta o limite de 15/dia"
        TIMESTAMPTZ registrada_em
    }
    optouts {
        TEXT chave PK "telefone sem o 9º dígito"
        TEXT telefone
        TIMESTAMPTZ registrada_em
        TEXT origem "central, vale p/ tudo (004)"
        TEXT motivo
        TIMESTAMPTZ atualizado_em
    }
    limite_diario_envios {
        DATE data_recife PK "dia em America/Recife (004)"
        INTEGER prospeccao
        INTEGER promocoes "check: soma <= 15"
        TIMESTAMPTZ atualizado_em
    }
    fila_envios {
        TEXT id PK
        TEXT chave_idempotencia UK "origem+loja/lista+telefone+data"
        TEXT origem "prospeccao | promocao"
        TEXT referencia_id
        TEXT referencia_nome
        TEXT telefone
        TEXT chave_telefone "sem o 9º dígito"
        DATE data_recife
        TEXT estado "pendente/enviando/aceito/marcado/falhou/incerto"
        TEXT motivo
        INTEGER tentativas
        BOOLEAN reserva_ativa "consome o limite global"
        TIMESTAMPTZ criado_em
        TIMESTAMPTZ atualizado_em
    }
    alertas_enviados {
        TEXT tipo PK "anti-spam 1/hora/tipo (004)"
        TIMESTAMPTZ ultimo_envio_em
        TEXT ultimo_resultado
        TEXT detalhe
    }
    protocolos_resultado {
        TEXT protocolo PK "marcação manual do funil (004)"
        TIMESTAMPTZ orcamento_em
        TIMESTAMPTZ pedido_em
        TIMESTAMPTZ atualizado_em
    }
    schema_migrations {
        TEXT versao PK
        TEXT nome
        TIMESTAMPTZ aplicada_em
    }
```

## Para que serve cada tabela (linguagem simples)

| Tabela | Papel |
|---|---|
| `configuracao` | Os ajustes vivos do painel (modo, interruptores, mensagem), uma linha por ajuste. O anexo da mensagem de prospecção é apontado aqui pelo id — referência lógica, sem FK. |
| `contatos` | Quem já conversou com a resposta automática: estado da conversa, protocolo, encaminhamento. A chave é o telefone sem o nono dígito; `loja_id` aponta para a loja no sistema de gestão (outro banco, por isso sem FK). |
| `respostas` | Histórico das conversas conduzidas, o que aparece na tela. Liga ao contato pelo protocolo/telefone guardados (lógico). |
| `execucoes` | Histórico de cada rodada de prospecção do workflow, com o resultado loja a loja em JSON e colunas de resumo para consultar rápido. |
| `mensagens_processadas` | Memória anti-duplicação: id de mensagem do WAHA já tratado não é processado de novo. |
| `sessoes` | Login do painel: só o hash do token e a validade, nunca o token em si. |
| `sequencias` | Contadores nomeados, ex.: próximo número de protocolo. |
| `importacoes` | Registro de importações únicas já feitas, para rodar de novo sem duplicar. |
| `anexos` | Imagem/PDF que acompanha a mensagem (até 5 MB): metadados no banco (`caminho_arquivo`, `sha256`) e arquivo no volume de dados, fora do repositório. |
| `auditoria` | Quem fez o quê no painel (login, interruptores, 2FA, alertas de saúde), retenção de 5000 eventos, sem senha/código/conteúdo de mensagem. |
| `listas_promocao` | Listas nomeadas de promoção: mensagem própria, números e anexo opcional. É a única tabela com FK real (`anexo_id → anexos`, apagar o anexo só limpa a referência). |
| `promocoes_historico` | Cada envio de promoção, número a número; a data em America/Recife alimenta o limite de 15 envios/dia. Guarda id **e nome** da lista (lógico), para o histórico continuar legível se a lista for apagada. |
| `optouts` | Quem respondeu SAIR: nunca mais recebe prospecção nem promoção (opt-out central único, com origem/motivo desde a `004`). Mesma chave de telefone dos contatos (lógico). Não é apagada na limpeza operacional. |
| `limite_diario_envios` | Contador único do limite **global** de 15/dia (prospecção + promoções), uma linha por data de Recife, com check de soma ≤ 15. |
| `fila_envios` | Fila idempotente de envios: estados, chave única origem+loja/lista+telefone+data, tentativas e se a reserva consome o limite. Item preso em `enviando` vira `incerto` na subida. |
| `alertas_enviados` | Último alerta por e-mail de cada tipo, para o anti-spam de 1/hora/tipo sobreviver a reinício. |
| `protocolos_resultado` | Marcação manual do funil: quando o protocolo virou orçamento/pedido. |
| `schema_migrations` | Controle interno: quais migrations já foram aplicadas neste banco. |

Índices de apoio (não aparecem no desenho): `respostas` e `execucoes`
por data de registro; `promocoes_historico` por `data_recife +
resultado` e por data de registro.

Mudança de schema é sempre migration numerada nova (regra 4 do
[`../AGENTS.md`](../AGENTS.md)); ao criar uma, atualize este documento
e a imagem na mesma rodada.

## Migration 003 — auditoria, schemas lógicos e anexo em arquivo

A migration `003` acrescenta a tabela `auditoria` e organiza a leitura
por assunto com schemas (`usuarios`, `contatos`, `conversas`,
`protocolos`, `promocoes`, `anexos`, `auditoria`, `integracoes`)
contendo **views** sobre as tabelas atuais — nenhuma tabela foi movida,
de propósito: mover quebraria o rollback para a imagem anterior, que
consulta o schema `public`. Anexo passa a guardar metadados no banco
(`caminho_arquivo`, `sha256`) e o arquivo no volume de dados; o
`conteudo_base64` antigo é migrado na subida e esvaziado.

## Schemas e views por assunto (migration 003)

Os schemas `usuarios`, `contatos`, `conversas`, `protocolos`,
`promocoes`, `anexos`, `auditoria` e `integracoes` são **organização
lógica de leitura**: cada um contém views sobre as tabelas atuais
(ex.: `auditoria.eventos`, `anexos.anexos` só com metadados,
`usuarios.seguranca_2fa` sem o segredo TOTP, `protocolos.contatos`
só com protocolo). Nenhuma tabela foi movida de `public` de propósito:
mover quebraria o rollback para a imagem anterior do painel, que
consulta `public`. A fonte da verdade continua nas tabelas; as views
servem para consultar por assunto sem caçar nome de tabela.

**Anexos em volume:** o arquivo (imagem/PDF até 5 MB) mora em
`/data/anexos/<id>.<ext>` no volume `painel_data` (permissão `600`);
o banco guarda nome, tipo, tamanho, `caminho_arquivo` e `sha256`.
Anexo antigo em `conteudo_base64` é migrado para arquivo na subida da
API, de forma idempotente, e a coluna é esvaziada. Por isso o backup
(`vps/backup.sh`) leva **banco + anexos** juntos: restaurar só o banco
deixaria metadado apontando para arquivo que não existe.

## Migration 004 — limite global, fila, alertas e funil

Aditiva (rollback de código não precisa desfazer): cria
`limite_diario_envios`, `fila_envios`, `alertas_enviados` e
`protocolos_resultado`; acrescenta `origem`/`motivo`/`atualizado_em`
em `optouts` (opt-out central único) e `menu_etapa` em `contatos`
(menu numerado opcional); views de leitura
`integracoes.limite_diario`, `integracoes.fila_envios`,
`auditoria.alertas` e `protocolos.resultado`. A reserva do limite é
transacional com trava na linha do dia e guarda no próprio `UPDATE`
(soma < 15), então concorrência nunca passa de 15. A imagem ER
(`diagramas/banco-de-dados-er.png`) pode estar anterior a esta
migration: o Mermaid acima é a fonte atualizada.
