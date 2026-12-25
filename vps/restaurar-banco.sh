#!/usr/bin/env bash
# CardGraf SG — restaura um backup do painel (banco + anexos).
# Uso: ./restaurar-banco.sh backups/cardgraf-backup-AAAAMMDD-HHMMSS.tar.gz.enc
# Aceita também o formato antigo .sql.gz (só banco, sem anexos).
# ATENÇÃO: substitui os dados atuais do painel pelos do backup.
# painel-api e painel-web param durante a restauração e sobem no fim;
# WAHA e n8n não são tocados. Se o pacote trouxer a sessão do WAHA
# (waha-sessoes.tar.gz), ela NÃO é restaurada aqui de propósito:
# sessão é credencial e tem script próprio, ./restaurar-sessao-waha.sh
# (rodar depois, se a troca de VPS/sessão for mesmo necessária).
# Antes de restaurar, um backup de
# segurança do estado atual é feito. Para só TESTAR um backup sem
# tocar na produção, use ./testar-restauracao.sh.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
[ -f .env ] && { set -a; . ./.env; set +a; }

arquivo="${1:-}"
if [ -z "$arquivo" ] || [ ! -f "$arquivo" ]; then
  echo "Informe o arquivo de backup existente." >&2
  echo "Uso: ./restaurar-banco.sh backups/cardgraf-backup-AAAAMMDD-HHMMSS.tar.gz.enc" >&2
  exit 1
fi

echo "Isto SUBSTITUI os dados atuais do painel pelos de: $arquivo"
read -r -p "Digite RESTAURAR para confirmar: " confirmacao
if [ "$confirmacao" != "RESTAURAR" ]; then
  echo "Cancelado. Nada foi alterado."
  exit 1
fi

tmp="$(mktemp -d)"
chmod 700 "$tmp"
trap 'rm -rf "$tmp"' EXIT
dump=""
anexos=""
case "$arquivo" in
  *.tar.gz.enc)
    [ -n "${BACKUP_CHAVE_ARQUIVO:-}" ] && [ -f "${BACKUP_CHAVE_ARQUIVO}" ] || {
      echo "Backup criptografado, mas BACKUP_CHAVE_ARQUIVO não aponta" >&2
      echo "para a chave. Confira o .env. Nada foi alterado." >&2; exit 1; }
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
      -in "$arquivo" -out "$tmp/pacote.tar.gz" \
      -pass "file:${BACKUP_CHAVE_ARQUIVO}"
    tar -xzf "$tmp/pacote.tar.gz" -C "$tmp"
    dump="$tmp/banco.sql.gz"; anexos="$tmp/anexos.tar.gz"
    ;;
  *.tar.gz)
    tar -xzf "$arquivo" -C "$tmp"
    dump="$tmp/banco.sql.gz"; anexos="$tmp/anexos.tar.gz"
    ;;
  *.sql.gz)
    dump="$arquivo"
    ;;
  *)
    echo "Formato não reconhecido: use .tar.gz.enc, .tar.gz ou .sql.gz (antigo)." >&2
    exit 1
    ;;
esac
[ -f "$dump" ] || { echo "Pacote sem banco.sql.gz — backup inválido. Nada foi alterado." >&2; exit 1; }
if [ -f "$tmp/waha-sessoes.tar.gz" ]; then
  echo "Este pacote também traz a sessão do WAHA. Ela NÃO será tocada"
  echo "nesta restauração do banco. Para restaurar a sessão (VPS nova/"
  echo "trocada), rode depois: ./restaurar-sessao-waha.sh \"$arquivo\""
fi

echo "Fazendo backup de segurança do estado atual antes de restaurar..."
./backup.sh --antes-atualizacao

docker compose stop painel-api painel-web
# Recria o banco do zero a partir do dump (o dump traz tabelas e dados).
docker compose exec -T banco psql -U cardgraf -d postgres \
  -c "DROP DATABASE IF EXISTS cardgraf_painel WITH (FORCE);" \
  -c "CREATE DATABASE cardgraf_painel OWNER cardgraf;"
gzip -dc "$dump" | docker compose exec -T banco \
  psql -U cardgraf -d cardgraf_painel -v ON_ERROR_STOP=1 >/dev/null

if [ -n "$anexos" ] && [ -f "$anexos" ]; then
  echo "Restaurando anexos no volume de dados..."
  docker compose run --rm --no-deps -T painel-api \
    tar -xzf - -C /data < "$anexos"
fi

docker compose up -d painel-api painel-web
echo "Restauração concluída. Confira: docker compose logs --tail=30 painel-api"
