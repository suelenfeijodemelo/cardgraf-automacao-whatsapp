# Integração protocolo → lead no Sistema de Pedidos (desenho)

**Estado: só desenho, nenhum código acoplado** (fase 3, 21/12/2026).
Hoje o funil do painel mede enviadas → respostas → SAIR → protocolos
automaticamente, e **orçamento/pedido são marcação manual** por
protocolo na aba Histórico. Este documento propõe o contrato para, um
dia, o protocolo virar lead/orçamento no Sistema de Pedidos sem
acoplar os dois sistemas às cegas. Nada aqui deve ser implementado sem
decisão explícita da Suelen.

## Problema

Quando a loja responde e recebe o protocolo `CG-0001`, o atendimento
continua no WhatsApp da CardGraf e o orçamento/pedido nasce no Sistema
de Pedidos sem ligação com o protocolo. Resultado: o funil depende de
marcação manual e não dá para saber, sem esforço, qual prospecção
virou pedido.

## Contrato proposto (quando ela decidir)

Direção única: **automação → Sistema de Pedidos** (a automação avisa;
o sistema de pedidos não chama a automação). Um evento por protocolo,
no momento do encaminhamento:

```http
POST /api/integracoes/leads-prospeccao
Authorization: Bearer <token da integração, só no .env dos dois lados>
Content-Type: application/json
Idempotency-Key: CG-0001
```

```json
{
  "protocolo": "CG-0001",
  "origem": "prospeccao_whatsapp",
  "loja": { "idGestao": 123, "nome": "Nome da loja" },
  "contato": { "whatsapp": "55DDD9XXXXXXXX" },
  "primeiraResposta": "texto da primeira resposta",
  "detalhes": "pedido/detalhes que a loja mandou",
  "opcaoMenu": 1,
  "encaminhadoEm": "2026-12-21T12:00:00-03:00"
}
```

Resposta esperada: `201` com `{ "leadId": "...", "protocolo": "CG-0001" }`
na primeira vez; `200` com o mesmo corpo se o protocolo já existir
(idempotência pela chave `Idempotency-Key` = protocolo, que já é
único e sequencial na automação).

Retorno de status (segunda etapa, também opcional): o Sistema de
Pedidos avisa a automação quando o lead virar orçamento/pedido, ou a
automação consulta periodicamente por protocolo. Sem isso, o funil
continua manual — que é o estado atual e funciona.

## Autenticação e segurança

- Token próprio da integração, gerado para isso, guardado só como
  segredo/variável de ambiente nos dois lados — nunca no repositório,
  nunca no chat, nunca reaproveitar senha de login nem chave de outro
  serviço (Brevo, WAHA, gestão).
- HTTPS sempre; a automação chama o endereço público do Sistema de
  Pedidos, sem expor WAHA/n8n/banco/painel.
- Payload mínimo: só o que o atendimento precisa. Nada de conversa
  inteira, anexo, sessão ou dado de outras lojas.
- Falha da integração **não** trava a conversa: protocolo e
  encaminhamento por WhatsApp acontecem igual; o evento fica pendente
  para reenvio com a mesma chave de idempotência (nunca duplica lead).

## Idempotência e erros

- Chave: o protocolo. Reenviar o mesmo evento devolve o mesmo lead.
- Erro 4xx (payload inválido) não retenta sozinho: registra na
  auditoria do painel com o motivo nomeado.
- Erro 5xx/rede: retenta com espera crescente, teto de tentativas e
  registro visível no painel (igual ao encaminhamento pendente hoje).
- O Sistema de Pedidos valida com DTO próprio e não confia em campo
  nenhum sem conferir (mesmo padrão dos dois projetos).

## O que NÃO fazer sem decisão dela

- Não acoplar os bancos (nada de ler/escrever na tabela do outro
  sistema, nem compartilhar credencial de banco).
- Não criar pedido/orçamento automaticamente a partir da conversa:
  quem cria é o atendimento, com preço e regra do Sistema de Pedidos.
- Não mandar mensagem para o cliente a partir dessa integração.
- Não publicar endpoint novo sem autenticação, nem reaproveitar o
  token interno do painel (`PAINEL_TOKEN`) como token da integração.
- Não transformar o funil manual em automático “porque já tem o
  desenho”: a marcação manual atual é a fonte da verdade até ela
  decidir ligar a integração e validar com protocolo de teste.

## Validação quando for implementar

1. Ambiente de teste/dev dos dois lados, protocolo de teste do painel.
2. Mesmo evento enviado duas vezes = um lead só.
3. Sistema de Pedidos fora do ar = conversa segue, evento pendente
   visível, reenvio manual funciona.
4. Auditoria nos dois lados sem dado sensível além do necessário.
5. Só depois, produção — com o ritual e a palavra dela, como sempre.
