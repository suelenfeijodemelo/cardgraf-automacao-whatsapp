#!/usr/bin/env bash
# CardGraf SG — testa um backup SEM tocar nos dados de produção.
#
# Uso: ./testar-restauracao.sh [backups/cardgraf-backup-....tar.gz.enc]
# Sem argumento, usa o backup mais recente da pasta backups/.
# Descriptografa (chave do .env), confere o pacote e restaura o dump
# num banco TEMPORÁRIO (cardgraf_teste_restauracao_*), conta tabelas e
# registros-chave e apaga o banco temporário no fim. Rode depois de
# instalar o backup automático e de tempos em tempos: backup que
# nunca foi restaurado é só uma esperança.
# A sessão do WAHA (waha-sessoes.tar.gz), quando presente, é só
# CONFERIDA por fora (presente, tamanho, caminhos dentro da pasta):
# conteúdo nunca é listado e a sessão NUNCA é subida aqui — subir uma
# cópia em paralelo à sessão viva pode derrubar a conexão de verdade.
# Restaurar a sessão de verdade: ./restaurar-sessao-waha.sh
set -euo pipefail
umask 077
cd "$(dirname "$0")"
[ -f .env ] || { echo "Não achei o .env nesta pasta. Rode na pasta vps/." >&2; exit 1; }
set -a; . ./.env; set +a

arquivo="${1:-}"
if [ -z "$arquivo" ]; then
  arquivo="$(ls -t backups/cardgraf-backup-* 2>/dev/null | head -n 1 || true)"
fi
[ -n "$arquivo" ] && [ -f "$arquivo" ] || {
  echo "Nenhum backup encontrado. Rode ./backup.sh primeiro." >&2; exit 1; }
echo "Testando o backup: $arquivo"

tmp="$(mktemp -d)"
chmod 700 "$tmp"
banco_teste="cardgraf_teste_restauracao_$$"
limpar() {
  docker compose exec -T banco psql -U cardgraf -d postgres -qc \
    "DROP DATABASE IF EXISTS ${banco_teste} WITH (FORCE);" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap limpar EXIT

case "$arquivo" in
  *.enc)
    [ -n "${BACKUP_CHAVE_ARQUIVO:-}" ] && [ -f "${BACKUP_CHAVE_ARQUIVO}" ] || {
      echo "Backup criptografado, mas BACKUP_CHAVE_ARQUIVO não aponta" >&2
      echo "para a chave. Confira o .env." >&2; exit 1; }
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
      -in "$arquivo" -out "$tmp/pacote.tar.gz" \
      -pass "file:${BACKUP_CHAVE_ARQUIVO}"
    ;;
  *) cp "$arquivo" "$tmp/pacote.tar.gz" ;;
esac

# O pacote só pode trazer os itens conhecidos, sem caminho escapando.
tar -tzf "$tmp/pacote.tar.gz" > "$tmp/itens.txt"
while IFS= read -r item; do
  case "$item" in
    banco.sql.gz|anexos.tar.gz|manifest.txt|waha-sessoes.tar.gz) ;;
    *) echo "Pacote recusado: item inesperado no backup." >&2; exit 1 ;;
  esac
done < "$tmp/itens.txt"
tar -xzf "$tmp/pacote.tar.gz" -C "$tmp"
[ -f "$tmp/banco.sql.gz" ] || { echo "Pacote sem banco.sql.gz — backup inválido." >&2; exit 1; }
cat "$tmp/manifest.txt" 2>/dev/null || true
echo "Anexos no pacote:"
tar -tzf "$tmp/anexos.tar.gz" 2>/dev/null | head -n 20 || echo "  (sem anexos)"

# Sessão do WAHA: confere presença/integridade SEM listar conteúdo
# (sessão é credencial) e sem subir cópia nenhuma.
if [ -f "$tmp/waha-sessoes.tar.gz" ]; then
  chmod 600 "$tmp/waha-sessoes.tar.gz"
  tar -tzf "$tmp/waha-sessoes.tar.gz" > "$tmp/sessao-itens.txt" || {
    echo "Sessão do WAHA no pacote está ilegível — backup inválido." >&2; exit 1; }
  while IFS= read -r item; do
    case "$item" in
      waha-sessions|waha-sessions/) ;;
      waha-sessions/*)
        case "/$item/" in
          */../*) echo "Sessão recusada: caminho escapando da pasta." >&2; exit 1 ;;
        esac ;;
      *) echo "Sessão recusada: item fora de waha-sessions/." >&2; exit 1 ;;
    esac
  done < "$tmp/sessao-itens.txt"
  if tar -tvzf "$tmp/waha-sessoes.tar.gz" 2>/dev/null | grep -qE '^[lh]'; then
    echo "Sessão recusada: há link dentro do pacote da sessão." >&2; exit 1
  fi
  echo "Sessão do WAHA no pacote: presente e íntegra" \
    "($(wc -l < "$tmp/sessao-itens.txt" | tr -d ' ') itens," \
    "$(stat -c %s "$tmp/waha-sessoes.tar.gz") bytes; conteúdo não listado)."
else
  echo "Sessão do WAHA no pacote: AUSENTE (backup antigo, cópia antes da"
  echo "atualização ou sessão vazia na época). O banco testa igual, mas"
  echo "este pacote não restaura o WhatsApp sem QR Code."
fi

echo "Restaurando em banco temporário ${banco_teste} (produção intocada)..."
docker compose exec -T banco psql -U cardgraf -d postgres -qc \
  "CREATE DATABASE ${banco_teste} OWNER cardgraf;"
gzip -dc "$tmp/banco.sql.gz" | docker compose exec -T banco \
  psql -U cardgraf -d "$banco_teste" -v ON_ERROR_STOP=1 -q >/dev/null

docker compose exec -T banco psql -U cardgraf -d "$banco_teste" -Atc "
  SELECT 'tabelas: ' || count(*) FROM information_schema.tables
   WHERE table_schema = 'public';
  SELECT 'configuracoes: ' || count(*) FROM configuracao;
  SELECT 'contatos: ' || count(*) FROM contatos;
  SELECT 'migrations: ' || string_agg(versao, ', ' ORDER BY versao)
    FROM schema_migrations;"

echo "Teste de restauração OK: o backup abre, restaura e tem os dados."
echo "O banco temporário será apagado agora (produção nunca foi tocada)."
