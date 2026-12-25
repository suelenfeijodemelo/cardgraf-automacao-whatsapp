#!/usr/bin/env bash
# CardGraf SG — instala o vigia de atualização automática na VPS.
#
# Decisão da Suelen (25/12/2026): parar de baixar pacotes na mão.
# Este instalador agenda o ./atualizar-do-github.sh a cada 15 minutos;
# o próprio vigia respeita a janela de envio (seg–sáb 8h–18h não
# atualiza), então commit novo entra à noite ou no domingo, com
# pré-voo e backup do ./atualizar.sh. Repositório público: sem token,
# sem senha, sem custo.
#
# Idempotente: rodar de novo só reafirma o agendamento.
# Para desligar (revogar): ./instalar-atualizacao-automatica.sh --remover
#   — remove timer/cron; código, .env, backups e serviços ficam intactos.
# Para aplicar um commit na hora, sem esperar: ./atualizar-do-github.sh --agora
set -euo pipefail
cd "$(dirname "$0")"
PASTA_VPS="$(pwd)"

if [ "${1:-}" = "--remover" ]; then
  if command -v systemctl >/dev/null 2>&1; then
    systemctl disable --now cardgraf-atualizacao.timer 2>/dev/null || true
    rm -f /etc/systemd/system/cardgraf-atualizacao.service \
          /etc/systemd/system/cardgraf-atualizacao.timer
    systemctl daemon-reload 2>/dev/null || true
  fi
  rm -f /etc/cron.d/cardgraf-atualizacao
  echo "Vigia de atualização automática desligado."
  echo "Código, configurações, backups e serviços foram mantidos."
  echo "Para voltar a atualizar na mão: baixar o pacote e rodar ./atualizar.sh."
  exit 0
fi

[ -f .env ] || { echo "Não achei o .env nesta pasta. Rode na pasta vps/ da instalação." >&2; exit 1; }
[ -f atualizar-do-github.sh ] || { echo "Não achei atualizar-do-github.sh nesta pasta." >&2; exit 1; }
chmod +x atualizar-do-github.sh atualizar.sh

if ! command -v git >/dev/null 2>&1; then
  echo "Instalando o git (necessário para buscar o código no GitHub)..."
  apt-get update -qq && apt-get install -y -qq git
fi

if command -v systemctl >/dev/null 2>&1 && [ -d /etc/systemd/system ]; then
  cat > /etc/systemd/system/cardgraf-atualizacao.service <<EOF
[Unit]
Description=Vigia de atualizacao automatica do painel CardGraf SG (GitHub)
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
WorkingDirectory=${PASTA_VPS}
ExecStart=${PASTA_VPS}/atualizar-do-github.sh
EOF
  cat > /etc/systemd/system/cardgraf-atualizacao.timer <<'EOF'
[Unit]
Description=Conferir atualizacao do painel CardGraf SG a cada 15 minutos

[Timer]
OnBootSec=5min
OnCalendar=*:0/15
Persistent=true

[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
  systemctl enable --now cardgraf-atualizacao.timer
  echo "Vigia agendado (systemd timer, a cada 15 minutos)."
  systemctl list-timers cardgraf-atualizacao.timer --no-pager || true
else
  cat > /etc/cron.d/cardgraf-atualizacao <<EOF
# Vigia de atualizacao automatica do painel CardGraf SG (a cada 15 min;
# o script respeita a janela de envio seg-sab 8h-18h America/Recife)
*/15 * * * * root cd ${PASTA_VPS} && ./atualizar-do-github.sh >> /var/log/cardgraf-atualizacao.log 2>&1
EOF
  chmod 644 /etc/cron.d/cardgraf-atualizacao
  echo "Vigia agendado (cron, a cada 15 minutos)."
fi

echo
echo "Conferindo agora o que há no GitHub (sem aplicar nada):"
./atualizar-do-github.sh --verificar || true
echo
echo "Pronto. Commit novo entra sozinho fora da janela de envio"
echo "(seg–sáb 8h–18h não atualiza). Para aplicar já:"
echo "  ./atualizar-do-github.sh --agora"
echo "Log e estado: .atualizacao-automatica/ (atualizacao.log)"
echo "Para desligar o vigia: ./instalar-atualizacao-automatica.sh --remover"
