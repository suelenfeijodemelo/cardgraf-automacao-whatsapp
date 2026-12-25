#!/usr/bin/env bash
# Troca o modo da prospecção CardGraf editando .env-cardgraf e recriando
# só o container n8n (mesmo volume n8n_data: conta/workflows intactos).
# Uso: ./alternar-modo.sh simulacao | teste1 | quinze | teste1-agora (teste fora do horário, 1 envio)
set -euo pipefail
cd "$(dirname "$0")"
MODO="${1:-}"
FORA=false
case "$MODO" in
  simulacao)   SIM=true;  LIM=15;;
  teste1)      SIM=false; LIM=1;;
  quinze)      SIM=false; LIM=15;;
  teste1-agora) SIM=false; LIM=1; FORA=true;;
  *) echo "Uso: ./alternar-modo.sh simulacao | teste1 | quinze | teste1-agora"; exit 1;;
esac
[ -f .env-cardgraf ] || { echo ".env-cardgraf não encontrado nesta pasta. Rode adaptar-containers-antigos.sh antes."; exit 1; }
docker inspect n8n >/dev/null 2>&1 || { echo "Container n8n não encontrado. Nada foi feito."; exit 1; }
if [ "$SIM" = false ]; then
  echo "ATENÇÃO: modo REAL (SIMULACAO=false, limite $LIM). A próxima execução do workflow ENVIA mensagem de verdade."
  echo "ATENÇÃO: modo real ligado — envios automáticos no horário comercial, sem confirmação digitada (decisão de 20/12/2026). Para parar: ./alternar-modo.sh simulacao"
fi
IMAGEM_ID="$(docker inspect n8n --format '{{.Image}}')"
sed -i "s/^SIMULACAO=.*/SIMULACAO=$SIM/" .env-cardgraf
sed -i "s/^LIMITE_POR_EXECUCAO=.*/LIMITE_POR_EXECUCAO=$LIM/" .env-cardgraf
grep -q '^SIMULACAO=' .env-cardgraf || echo "SIMULACAO=$SIM" >> .env-cardgraf
grep -q '^LIMITE_POR_EXECUCAO=' .env-cardgraf || echo "LIMITE_POR_EXECUCAO=$LIM" >> .env-cardgraf
sed -i "s/^PERMITIR_FORA_HORARIO=.*/PERMITIR_FORA_HORARIO=$FORA/" .env-cardgraf
grep -q '^PERMITIR_FORA_HORARIO=' .env-cardgraf || echo "PERMITIR_FORA_HORARIO=$FORA" >> .env-cardgraf
chmod 600 .env-cardgraf
echo "Recriando o n8n no modo $MODO (SIMULACAO=$SIM, limite $LIM)..."
docker stop n8n >/dev/null
docker rm n8n >/dev/null
docker run -d --name n8n --restart unless-stopped \
  -p 127.0.0.1:5678:5678 \
  -v n8n_data:/home/node/.n8n \
  --env-file .env-cardgraf \
  --network waha_default \
  "$IMAGEM_ID" >/dev/null
for i in $(seq 1 30); do
  curl -fsS -o /dev/null http://127.0.0.1:5678/healthz 2>/dev/null && break
  sleep 2
done
echo "n8n no ar em http://localhost:5678 — modo $MODO (SIMULACAO=$SIM, limite $LIM)."
echo "Para voltar à simulação: ./alternar-modo.sh simulacao"
