#!/usr/bin/env bash
# CardGraf SG — restaura a SESSÃO do WAHA (WhatsApp) de um backup
# criptografado, para VPS nova/trocada ou sessão perdida localmente.
#
# Uso:
#   ./restaurar-sessao-waha.sh backups/cardgraf-backup-AAAAMMDD-HHMMSS.tar.gz.enc
#   ./restaurar-sessao-waha.sh <pacote.tar.gz.enc> --simular
#
# O que faz, nesta ordem (falha fechada: valida tudo ANTES de parar
# qualquer coisa):
#   1. Descriptografa o pacote (chave do .env) numa pasta temporária
#      700 e confere que ele traz waha-sessoes.tar.gz íntegro, só com
#      caminhos dentro de waha-sessions/ e sem link para fora.
#      Conteúdo da sessão nunca é listado nem impresso.
#   2. Pré-voo: compose válido e imagem do WAHA presente (baixa antes,
#      se faltar) — nada é parado se o pré-voo falhar.
#   3. Para o WAHA (se estiver rodando), guarda a sessão atual numa
#      cópia de segurança CRIPTOGRAFADA em backups/ (600) e também
#      renomeada em waha-sessions.antes-<data> (700), troca a pasta
#      pela restaurada e sobe o WAHA.
#   4. Confere a sessão pela API local: espera WORKING (pede start uma
#      vez se ficar STOPPED) e confere o número contra NUMERO_ESPERADO
#      do .env, ignorando o nono dígito e sem imprimir o número todo.
#      WORKING + número confere = apaga a pasta .antes (fica só a
#      cópia criptografada). Qualquer outro desfecho mantém a pasta
#      .antes e imprime como desfazer — nada é apagado no escuro.
#
# LIMITE HONESTO: isto devolve os arquivos da sessão; não revive
# sessão que o WhatsApp já desvinculou (aparelho vinculado removido
# no celular, expiração/invalidação, restrição do número). Nesse caso
# o WAHA volta pedindo QR Code e só o celular pareia de novo.
# NÃO rode a mesma sessão em dois WAHA ao mesmo tempo (VPS velha e
# nova juntas): pare/desligue a antiga antes, senão uma derruba a
# outra. Envios reais continuam desligados até o ritual
# simulação -> teste com 1 -> liberar, como sempre.
#
# Só aceita pacote .tar.gz.enc: sessão é credencial e nunca deveria
# existir em pacote aberto; se existir, trate como vazada.
set -euo pipefail
umask 077
cd "$(dirname "$0")"

arquivo=""
SIMULAR=false
for arg in "$@"; do
  case "$arg" in
    --simular) SIMULAR=true ;;
    -*) echo "Uso: ./restaurar-sessao-waha.sh <backup.tar.gz.enc> [--simular]" >&2; exit 1 ;;
    *) arquivo="$arg" ;;
  esac
done
if [ -z "$arquivo" ] || [ ! -f "$arquivo" ]; then
  echo "Informe o arquivo de backup criptografado existente." >&2
  echo "Uso: ./restaurar-sessao-waha.sh backups/cardgraf-backup-AAAAMMDD-HHMMSS.tar.gz.enc [--simular]" >&2
  exit 1
fi
case "$arquivo" in
  *.tar.gz.enc) ;;
  *)
    echo "Recusado: a sessão só é restaurada de pacote criptografado (.tar.gz.enc)." >&2
    echo "Sessão em pacote aberto é credencial exposta: não use esse arquivo." >&2
    exit 1 ;;
esac
[ -f .env ] || { echo "Não achei o .env nesta pasta. Rode na pasta vps/ (instalação feita)." >&2; exit 1; }
set -a; . ./.env; set +a
[ -n "${BACKUP_CHAVE_ARQUIVO:-}" ] && [ -f "${BACKUP_CHAVE_ARQUIVO}" ] || {
  echo "BACKUP_CHAVE_ARQUIVO não aponta para a chave do backup. Confira o .env." >&2
  echo "Sem a chave (guardada fora da VPS) o pacote não abre. Nada foi alterado." >&2
  exit 1; }

SESSAO="${WAHA_SESSION:-default}"
case "$SESSAO" in
  ''|*[!A-Za-z0-9_-]*)
    echo "WAHA_SESSION inválido no .env (use letras, números, - ou _)." >&2; exit 1 ;;
esac

mkdir -p backups
chmod 700 backups
tmp="$(mktemp -d)"
chmod 700 "$tmp"
# Área de preparo dentro de backups/ (700, fora do Git, mesmo disco da
# pasta vps/): a troca final é renomear, preservando dono/permissões.
preparo="$(mktemp -d backups/.restaurar-sessao.XXXXXX)"
chmod 700 "$preparo"
limpar() { rm -rf "$tmp" "$preparo"; }
trap limpar EXIT

echo "Abrindo o pacote criptografado (conteúdo da sessão não é listado)..."
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -in "$arquivo" -out "$tmp/pacote.tar.gz" \
  -pass "file:${BACKUP_CHAVE_ARQUIVO}"
chmod 600 "$tmp/pacote.tar.gz"

# O pacote só pode trazer os itens conhecidos, sem caminho escapando.
tar -tzf "$tmp/pacote.tar.gz" > "$tmp/itens.txt"
while IFS= read -r item; do
  case "$item" in
    banco.sql.gz|anexos.tar.gz|manifest.txt|waha-sessoes.tar.gz) ;;
    *)
      echo "Pacote recusado: item inesperado no backup. Nada foi alterado." >&2
      exit 1 ;;
  esac
done < "$tmp/itens.txt"
tar -xzf "$tmp/pacote.tar.gz" -C "$tmp"
if [ ! -f "$tmp/waha-sessoes.tar.gz" ]; then
  echo "Este backup NÃO traz a sessão do WAHA (backup antigo, cópia antes" >&2
  echo "da atualização ou sessão ausente na época). Nada foi alterado." >&2
  echo "Use um backup diário criptografado gerado pelo backup.sh atual." >&2
  exit 1
fi
chmod 600 "$tmp/waha-sessoes.tar.gz"
SESSAO_BYTES="$(stat -c %s "$tmp/waha-sessoes.tar.gz")"
grep -E '^(gerado_em|sessao_waha):' "$tmp/manifest.txt" 2>/dev/null || true

# Valida a sessão por dentro sem imprimir nome de arquivo nenhum:
# tudo dentro de waha-sessions/, sem .., sem caminho absoluto e sem
# link (simbólico/duro) apontando para fora da pasta.
tar -tzf "$tmp/waha-sessoes.tar.gz" > "$tmp/sessao-itens.txt"
ITENS_SESSAO="$(wc -l < "$tmp/sessao-itens.txt" | tr -d ' ')"
while IFS= read -r item; do
  case "$item" in
    waha-sessions|waha-sessions/) ;;
    waha-sessions/*)
      case "/$item/" in
        */../*)
          echo "Sessão recusada: caminho escapando da pasta no pacote." >&2
          echo "Nada foi alterado." >&2; exit 1 ;;
      esac ;;
    *)
      echo "Sessão recusada: item fora de waha-sessions/ no pacote." >&2
      echo "Nada foi alterado." >&2; exit 1 ;;
  esac
done < "$tmp/sessao-itens.txt"
if tar -tvzf "$tmp/waha-sessoes.tar.gz" 2>/dev/null \
     | grep -qE '^[lh]'; then
  echo "Sessão recusada: há link dentro do pacote da sessão." >&2
  echo "Nada foi alterado. Gere um backup novo com o backup.sh atual." >&2
  exit 1
fi
echo "Sessão no pacote: presente (${ITENS_SESSAO} itens, ${SESSAO_BYTES} bytes compactados)."

if [ "$SIMULAR" = true ]; then
  echo "SIMULAÇÃO: nada foi alterado (WAHA não parou, pasta atual intocada)."
  echo "Plano: parar o WAHA, guardar a sessão atual criptografada,"
  echo "trocar ./waha-sessions pela do pacote, subir o WAHA e conferir"
  echo "WORKING + número esperado, sem QR se a sessão ainda for válida."
  exit 0
fi

echo
echo "Isto SUBSTITUI a sessão atual do WhatsApp pela do backup: $arquivo"
echo "A sessão atual é guardada criptografada antes da troca."
echo "Confirme que nenhum outro WAHA está usando esta sessão agora"
echo "(VPS antiga desligada/parada), senão um derruba o outro."
read -r -p "Digite RESTAURAR para confirmar: " confirmacao
if [ "$confirmacao" != "RESTAURAR" ]; then
  echo "Cancelado. Nada foi alterado."
  exit 1
fi

# Pré-voo antes de parar qualquer coisa (regra da casa): compose/.env
# válidos e imagem do WAHA disponível localmente (baixa agora, se
# faltar; tag inexistente falha aqui, com a sessão atual intacta).
echo "Pré-voo: conferindo compose e imagem do WAHA..."
docker compose config -q
imagem_waha="${WAHA_IMAGE:-devlikeapro/waha:latest-2026.11.1}"
if ! docker image inspect "$imagem_waha" >/dev/null 2>&1; then
  echo "Imagem do WAHA ainda não está nesta máquina; baixando antes de parar..."
  docker compose pull waha
fi

# Prepara a sessão restaurada fora do lugar, ainda sem tocar na atual.
tar --numeric-owner -xzf "$tmp/waha-sessoes.tar.gz" -C "$preparo"
[ -d "$preparo/waha-sessions" ] \
  && [ -n "$(find "$preparo/waha-sessions" -mindepth 1 -print -quit)" ] || {
  echo "Sessão do pacote veio vazia. Nada foi alterado." >&2; exit 1; }
chmod 700 "$preparo/waha-sessions"

waha_rodando() {
  docker compose ps --status running --services 2>/dev/null | grep -qx waha
}

carimbo="$(date +%Y%m%d-%H%M%S)"
pasta_antes="waha-sessions.antes-${carimbo}"
copia_seguranca=""

if waha_rodando; then
  echo "Parando o WAHA para trocar a sessão..."
  docker compose stop waha >/dev/null
else
  echo "WAHA já parado (ou ainda não criado): trocando a pasta direto."
fi

if [ -d waha-sessions ] \
   && [ -n "$(find waha-sessions -mindepth 1 -print -quit 2>/dev/null)" ]; then
  copia_seguranca="backups/waha-sessao-antes-restauracao-${carimbo}.tar.gz.enc"
  echo "Guardando a sessão atual criptografada: $copia_seguranca"
  tar --numeric-owner --sort=name -czf "$tmp/sessao-atual.tar.gz" \
    --exclude='waha-sessions/*/SingletonLock' \
    --exclude='waha-sessions/*/SingletonSocket' \
    --exclude='waha-sessions/*/SingletonCookie' \
    --exclude='*.sock' \
    waha-sessions 2>/dev/null
  chmod 600 "$tmp/sessao-atual.tar.gz"
  openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
    -in "$tmp/sessao-atual.tar.gz" -out "$copia_seguranca" \
    -pass "file:${BACKUP_CHAVE_ARQUIVO}"
  chmod 600 "$copia_seguranca"
  mv waha-sessions "$pasta_antes"
  chmod 700 "$pasta_antes"
else
  # Pasta atual vazia/inexistente: nada a preservar.
  rm -rf waha-sessions
  pasta_antes=""
fi

mv "$preparo/waha-sessions" waha-sessions
chmod 700 waha-sessions
echo "Sessão restaurada no lugar. Subindo o WAHA..."
docker compose up -d waha >/dev/null

# Conferência pela API local, sem imprimir o corpo da resposta (traz
# o número) e sem imprimir número inteiro: só confere/não confere.
sem_nono() {
  local n="$1"
  if [ "${#n}" -eq 13 ] && [ "${n:4:1}" = "9" ]; then
    printf '%s%s' "${n:0:4}" "${n:5}"
  else
    printf '%s' "$n"
  fi
}
esperado="$(printf '%s' "${NUMERO_ESPERADO:-}" | tr -cd '0-9')"
prazo="${RESTAURAR_SESSAO_TIMEOUT_SEGUNDOS:-120}"
case "$prazo" in ''|*[!0-9]*) prazo=120 ;; esac
intervalo="${RESTAURAR_SESSAO_INTERVALO_SEGUNDOS:-3}"
case "$intervalo" in ''|*[!0-9]*) intervalo=3 ;; esac
porta="${WAHA_PORTA_HOST:-3000}"

resultado="sem_resposta"
conectado=""
if [ -z "${WAHA_API_KEY:-}" ] || ! command -v curl >/dev/null 2>&1; then
  echo "AVISO: sem WAHA_API_KEY/curl; não consegui conferir o status." >&2
  echo "Confira no painel (Saúde) se a sessão está WORKING no número certo." >&2
  resultado="nao_conferido"
else
  fim=$((SECONDS + prazo))
  pediu_start=false
  status=""
  while [ "$SECONDS" -lt "$fim" ]; do
    corpo="$(curl -fs -m 5 "http://127.0.0.1:${porta}/api/sessions/${SESSAO}" \
      -H "X-Api-Key: ${WAHA_API_KEY}" 2>/dev/null || true)"
    status="$(printf '%s' "$corpo" \
      | sed -n 's/.*"status"[[:space:]]*:[[:space:]]*"\([A-Z_]*\)".*/\1/p' | head -n 1)"
    conectado="$(printf '%s' "$corpo" \
      | sed -n 's/.*"me"[[:space:]]*:[[:space:]]*{[^}]*"id"[[:space:]]*:[[:space:]]*"\([0-9]*\)@[^"]*".*/\1/p' \
      | head -n 1)"
    case "$status" in
      WORKING) resultado="working"; break ;;
      SCAN_QR_CODE) resultado="qr"; break ;;
      STOPPED)
        if [ "$pediu_start" = false ]; then
          pediu_start=true
          echo "Sessão STOPPED: pedindo start ao WAHA (sem QR, usando a sessão restaurada)..."
          curl -fs -m 10 -X POST \
            "http://127.0.0.1:${porta}/api/sessions/${SESSAO}/start" \
            -H "X-Api-Key: ${WAHA_API_KEY}" >/dev/null 2>&1 || true
        fi ;;
    esac
    sleep "$intervalo"
  done
  [ "$resultado" = "sem_resposta" ] && [ -n "$status" ] \
    && resultado="status_${status}"
fi

numero_confere="nao_conferido"
if [ "$resultado" = "working" ]; then
  if [ -n "$esperado" ] && [ -n "$conectado" ]; then
    if [ "$(sem_nono "$conectado")" = "$(sem_nono "$esperado")" ]; then
      numero_confere="sim"
    else
      numero_confere="nao"
    fi
  elif [ -z "$esperado" ]; then
    echo "AVISO: NUMERO_ESPERADO vazio/placeholder no .env; número não conferido." >&2
  fi
fi

desfazer() {
  if [ -n "$pasta_antes" ] && [ -d "$pasta_antes" ]; then
    echo "A sessão anterior ficou guardada em ./${pasta_antes} (700)"
    [ -n "$copia_seguranca" ] && echo "e criptografada em ${copia_seguranca} (600)."
    echo "Para desfazer e voltar à sessão anterior:"
    echo "  docker compose stop waha"
    echo "  mv waha-sessions waha-sessions.restaurada-nao-funcionou-${carimbo}"
    echo "  mv ${pasta_antes} waha-sessions"
    echo "  docker compose up -d waha"
    echo "Depois de confirmar qual sessão fica, apague a pasta que sobrar:"
    echo "pasta de sessão parada no disco continua sendo credencial."
  elif [ -n "$copia_seguranca" ]; then
    echo "Cópia criptografada da sessão anterior: ${copia_seguranca} (600)."
  fi
}

if [ "$resultado" = "working" ] && [ "$numero_confere" != "nao" ]; then
  echo "Sessão restaurada e conectada: WORKING, sem precisar de QR Code."
  [ "$numero_confere" = "sim" ] && echo "Número conectado confere com o NUMERO_ESPERADO."
  if [ -n "$pasta_antes" ] && [ -d "$pasta_antes" ]; then
    rm -rf "$pasta_antes"
    echo "Pasta da sessão anterior apagada (resta a cópia criptografada em backups/)."
  fi
  echo "Próximos passos: confira a Saúde no painel; se esta é uma VPS nova"
  echo "ou os tokens mudaram, rode ./configurar-webhook-waha.sh; mantenha os"
  echo "envios reais desligados até o ritual simulação -> teste com 1."
  exit 0
fi

echo >&2
case "$resultado" in
  qr)
    echo "A sessão restaurada voltou pedindo QR Code (SCAN_QR_CODE)." >&2
    echo "Isso quer dizer que o WhatsApp já desvinculou/expirou esta sessão:" >&2
    echo "backup nenhum revive sessão desvinculada. Pareie de novo pelo" >&2
    echo "celular (aparelhos vinculados) no painel do WAHA, pelo túnel." >&2 ;;
  working)
    echo "A sessão conectou (WORKING), mas o número NÃO confere com o" >&2
    echo "NUMERO_ESPERADO do .env. NÃO ligue envios reais assim." >&2 ;;
  nao_conferido)
    echo "Não consegui conferir o status da sessão restaurada." >&2 ;;
  *)
    echo "A sessão não chegou a WORKING no prazo (${resultado})." >&2
    echo "Veja: docker compose logs --tail=50 waha (sem compartilhar a saída" >&2
    echo "se ela trouxer número/QR) e a Saúde no painel." >&2 ;;
esac
desfazer >&2
exit 1
