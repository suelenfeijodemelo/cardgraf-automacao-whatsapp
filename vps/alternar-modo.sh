#!/usr/bin/env bash
# Alterna o modo da automação NA VPS:  ./alternar-modo.sh simulacao|teste1|quinze
set -euo pipefail
cd "$(dirname "$0")"
[ -f .env ] || { echo "Falta o .env — rode ./instalar-vps.sh primeiro."; exit 1; }

case "${1:-}" in
  simulacao) SIM=true;  LIM=15 ;;
  teste1)    SIM=false; LIM=1  ;;
  quinze)    SIM=false; LIM=15 ;;
  *) echo "Uso: ./alternar-modo.sh simulacao | teste1 | quinze"; exit 1 ;;
esac

if [ "$SIM" = false ]; then
  echo "Modo REAL: limite de $LIM envio(s), seg–sáb 8h–18h (Recife)."
  echo "ATENÇÃO: modo real ligado — envios automáticos no horário comercial, sem confirmação digitada (decisão de 20/12/2026). Para parar: ./alternar-modo.sh simulacao"
fi

sed -i "s/^SIMULACAO=.*/SIMULACAO=${SIM}/; s/^LIMITE_POR_EXECUCAO=.*/LIMITE_POR_EXECUCAO=${LIM}/; s/^PERMITIR_FORA_HORARIO=.*/PERMITIR_FORA_HORARIO=false/" .env
chmod 600 .env
docker compose up -d --force-recreate n8n
echo -n "Esperando o n8n voltar"
for _ in $(seq 1 60); do
  if curl -fs http://127.0.0.1:5678/healthz >/dev/null 2>&1; then echo " — voltou."; break; fi
  echo -n "."; sleep 2
done
echo "Modo agora: SIMULACAO=${SIM}, limite=${LIM}. Para voltar ao seguro: ./alternar-modo.sh simulacao"
