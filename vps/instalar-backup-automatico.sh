#!/usr/bin/env bash
# CardGraf SG — instala o backup diário automático na VPS.
#
# O que faz (idempotente, rodar de novo é seguro):
#   1. Cria a chave de criptografia FORA do repositório
#      (~/.config/cardgraf/backup.key, permissão 600), se ainda não
#      existir. A chave é dela: copie para fora da VPS (gerenciador de
#      senhas/pen drive) — sem a chave, nenhum backup abre.
#   2. Registra BACKUP_CHAVE_ARQUIVO e BACKUP_RETENCAO_DIAS=14 no .env
#      (sem sobrescrever valor já configurado; backup do .env antes).
#   3. Agenda todo dia às 03:30 (America/Recife): systemd timer quando
#      disponível; senão, cron em /etc/cron.d/cardgraf-backup.
# Destino externo continua opcional: configure BACKUP_DESTINO_RCLONE
# ou BACKUP_DESTINO_SCP no .env (ver backup.sh) — o clique é só isso.
# Para desfazer o agendamento (mantém chave e backups): --remover
set -euo pipefail
cd "$(dirname "$0")"
PASTA_VPS="$(pwd)"

if [ "${1:-}" = "--remover" ]; then
  if command -v systemctl >/dev/null 2>&1; then
    systemctl disable --now cardgraf-backup.timer 2>/dev/null || true
    rm -f /etc/systemd/system/cardgraf-backup.service \
          /etc/systemd/system/cardgraf-backup.timer
    systemctl daemon-reload 2>/dev/null || true
  fi
  rm -f /etc/cron.d/cardgraf-backup
  echo "Agendamento de backup removido. Chave e backups foram mantidos."
  exit 0
fi

[ -f .env ] || { echo "Não achei o .env nesta pasta. Rode na pasta vps/." >&2; exit 1; }

CHAVE="${BACKUP_CHAVE_ARQUIVO:-$HOME/.config/cardgraf/backup.key}"
if [ -f "$CHAVE" ]; then
  echo "Chave de backup já existe (mantida): $CHAVE"
else
  mkdir -p "$(dirname "$CHAVE")"
  chmod 700 "$(dirname "$CHAVE")"
  umask 077
  openssl rand -base64 48 > "$CHAVE"
  chmod 600 "$CHAVE"
  echo "Chave de backup criada: $CHAVE"
  echo "IMPORTANTE: copie esta chave para fora da VPS agora (gerenciador"
  echo "de senhas ou pen drive). Sem ela, os backups não podem ser abertos."
fi

# .env: só acrescenta o que falta, com backup 600 antes.
if ! grep -q '^BACKUP_CHAVE_ARQUIVO=.' .env; then
  cp .env ".env.antes-backup-$(date +%Y%m%d-%H%M%S)"
  chmod 600 .env.antes-backup-*
  printf '\nBACKUP_CHAVE_ARQUIVO=%s\n' "$CHAVE" >> .env
fi
if ! grep -q '^BACKUP_RETENCAO_DIAS=.' .env; then
  printf 'BACKUP_RETENCAO_DIAS=14\n' >> .env
fi
chmod 600 .env

if command -v systemctl >/dev/null 2>&1 && [ -d /etc/systemd/system ]; then
  cat > /etc/systemd/system/cardgraf-backup.service <<EOF
[Unit]
Description=Backup diario do painel CardGraf SG (banco + anexos, criptografado)
After=docker.service

[Service]
Type=oneshot
WorkingDirectory=${PASTA_VPS}
ExecStart=${PASTA_VPS}/backup.sh
EOF
  cat > /etc/systemd/system/cardgraf-backup.timer <<'EOF'
[Unit]
Description=Backup diario do painel CardGraf SG as 03:30 (Recife)

[Timer]
OnCalendar=*-*-* 03:30:00 America/Recife
Persistent=true

[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
  systemctl enable --now cardgraf-backup.timer
  echo "Backup diário agendado (systemd timer, 03:30 America/Recife)."
  systemctl list-timers cardgraf-backup.timer --no-pager || true
else
  cat > /etc/cron.d/cardgraf-backup <<EOF
# Backup diario do painel CardGraf SG (03:30, horario da VPS)
30 3 * * * root cd ${PASTA_VPS} && ./backup.sh >> /var/log/cardgraf-backup.log 2>&1
EOF
  chmod 644 /etc/cron.d/cardgraf-backup
  echo "Backup diário agendado (cron, 03:30 no horário da VPS)."
  echo "Confira o fuso da VPS: timedatectl (esperado America/Recife)."
fi

echo
echo "Teste agora, sem esperar o agendamento:"
echo "  ./backup.sh && ./testar-restauracao.sh"
echo "Destino externo (opcional): defina BACKUP_DESTINO_RCLONE ou"
echo "BACKUP_DESTINO_SCP no .env — ver o cabeçalho de backup.sh."
