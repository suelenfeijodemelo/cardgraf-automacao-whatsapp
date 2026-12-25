#!/usr/bin/env bash
# CardGraf SG — liga o webhook do WAHA para a resposta automática do painel.
# Rodar DENTRO da VPS, na pasta vps/, DEPOIS de criar a sessão "default" e
# conectar o WhatsApp pelo QR Code. A resposta automática em si nasce
# desligada: quem liga é o interruptor no painel.
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./.env; set +a
TOKEN="${WAHA_WEBHOOK_TOKEN:-$PAINEL_TOKEN}"
curl -fsS -X PUT "http://127.0.0.1:3000/api/sessions/${WAHA_SESSION:-default}" \
  -H "X-Api-Key: $WAHA_API_KEY" -H 'Content-Type: application/json' \
  -d "{\"config\":{\"webhooks\":[{\"url\":\"http://painel-api:8080/api/waha/webhook\",\"events\":[\"message\"],\"customHeaders\":[{\"name\":\"x-webhook-token\",\"value\":\"$TOKEN\"}]}]}}" \
  >/dev/null
echo "Webhook configurado: mensagens recebidas vão para o painel."
echo "Confira a sessão no WAHA (pode reiniciar) e ligue a resposta automática no painel."
