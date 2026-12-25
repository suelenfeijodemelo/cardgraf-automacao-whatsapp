#!/usr/bin/env bash
# CardGraf SG — backup externo criptografado no Google Drive da dona
# via rclone (decisão da Suelen em 21/12/2026).
#
# O pacote já sai da VPS CRIPTOGRAFADO (backup.sh, chave fora do repo);
# o Drive guarda só o arquivo .enc, numa pasta PRIVADA, sem link e sem
# compartilhamento. A chave de criptografia continua fora da VPS (cópia
# com ela) e fora do repositório: Drive + chave nunca juntos.
#
# O clique de autorização é dela, no terminal da VPS:
#   rclone config   (cria o remoto "gdrive" do Google Drive dela)
# Token/credencial do rclone fica só na VPS (~/.config/rclone),
# NUNCA no chat nem no repositório.
#
# Uso:
#   ./instalar-backup-drive.sh --simular  # mostra o plano, não muda nada
#   ./instalar-backup-drive.sh            # confere, pede PRIVADO e grava
#                                         # BACKUP_DESTINO_RCLONE no .env
set -euo pipefail
cd "$(dirname "$0")"

REMOTO="${BACKUP_DRIVE_REMOTO:-gdrive}"
PASTA="${BACKUP_DRIVE_PASTA:-CardGraf SG — Backups privados/automacao-whatsapp}"
DESTINO="${REMOTO}:${PASTA}/"

cat <<EOF
Plano do backup externo (Google Drive via rclone):
  remoto rclone : ${REMOTO} (autorização dela, no terminal da VPS)
  pasta no Drive: ${PASTA}
  destino       : ${DESTINO}
  conteúdo      : só pacotes .tar.gz.enc (criptografados antes de sair)
  retenção      : BACKUP_RETENCAO_DIAS do .env (local e no Drive)
  privacidade   : pasta privada, SEM link e SEM compartilhamento —
                  conferir no Drive antes do primeiro envio
EOF

if [ "${1:-}" = "--simular" ]; then
  echo
  echo "SIMULAÇÃO: nada foi alterado."
  exit 0
fi

[ -f .env ] || { echo "Não achei o .env nesta pasta. Rode na pasta vps/." >&2; exit 1; }

if ! command -v rclone >/dev/null 2>&1; then
  cat >&2 <<'FIM'
rclone não instalado na VPS. Instale e autorize (cliques dela):
  sudo apt update && sudo apt install -y rclone
  rclone config
    n) New remote -> nome: gdrive -> Storage: drive (Google Drive)
    client_id/client_secret: deixar vazio (Enter)
    scope: 1 (acesso completo) ou drive.file, conforme a tela
    Use auto config? n  (a VPS não tem navegador: ele mostra um link)
    Abra o link no seu computador/celular, autorize com a SUA conta
    Google e cole o código de volta no terminal da VPS.
    Configure as Shared Drive? n -> y) Yes, this is OK
  Depois rode ./instalar-backup-drive.sh de novo.
Nunca cole token/código no chat nem no repositório.
FIM
  exit 1
fi

if ! rclone listremotes | grep -qx "${REMOTO}:"; then
  cat >&2 <<EOF
Remoto "${REMOTO}" ainda não existe no rclone. Autorize (clique dela):
  rclone config
    n) New remote -> nome: ${REMOTO} -> Storage: drive
    Use auto config? n (link para autorizar no seu aparelho)
    Cole o código de volta só no terminal da VPS.
Depois rode ./instalar-backup-drive.sh de novo.
EOF
  exit 1
fi

echo
echo "Antes de gravar, confira no Google Drive (no seu aparelho):"
echo "  1. A pasta \"${PASTA}\" existe ou será criada agora."
echo "  2. Ela está PRIVADA: sem link compartilhável e sem pessoas"
echo "     com acesso (botão Compartilhar deve mostrar só você)."
echo "  3. A chave de criptografia do backup está guardada FORA da VPS"
echo "     (gerenciador de senhas/pen drive) e fora do Drive."
printf 'Digite PRIVADO para confirmar a conferência e gravar o destino: '
read -r confirmacao
if [ "$confirmacao" != "PRIVADO" ]; then
  echo "Cancelado. Nada foi alterado."
  exit 1
fi

echo "Criando/conferindo a pasta no Drive..."
rclone mkdir "$DESTINO"

# .env: grava/atualiza BACKUP_DESTINO_RCLONE com backup 600 antes.
cp .env ".env.antes-backup-drive-$(date +%Y%m%d-%H%M%S)"
chmod 600 .env.antes-backup-drive-*
if grep -q '^BACKUP_DESTINO_RCLONE=' .env; then
  # Separador | porque o destino tem / e espaços.
  sed -i "s|^BACKUP_DESTINO_RCLONE=.*|BACKUP_DESTINO_RCLONE=${DESTINO}|" .env
else
  printf '\nBACKUP_DESTINO_RCLONE=%s\n' "$DESTINO" >> .env
fi
chmod 600 .env

cat <<EOF

Destino gravado no .env: BACKUP_DESTINO_RCLONE=${DESTINO}
Teste agora (envia o pacote criptografado e aplica a retenção):
  ./backup.sh
  rclone lsf "${DESTINO}"
Confira no Drive que chegou um cardgraf-backup-*.tar.gz.enc e que a
pasta continua privada, sem link. Depois, ./testar-restauracao.sh.
EOF
