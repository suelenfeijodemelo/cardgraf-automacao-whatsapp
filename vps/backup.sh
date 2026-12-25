#!/usr/bin/env bash
# CardGraf SG — backup completo: PostgreSQL + anexos + sessão do WAHA.
#
# Pacote: banco.sql.gz (pg_dump) + anexos.tar.gz (/data/anexos) +
# waha-sessoes.tar.gz (pasta ./waha-sessions, a sessão do WhatsApp) +
# manifest.txt, tudo num .tar.gz CRIPTOGRAFADO com openssl
# (AES-256-CBC + PBKDF2) usando a chave dela, fora do repositório:
#   BACKUP_CHAVE_ARQUIVO=/caminho/fora/do/repo/backup.key  (no .env)
# Sem chave configurada o backup automático RECUSA (fail-closed): um
# backup com dados de clientes sem criptografia não sai da VPS.
#
# SESSÃO DO WAHA = CREDENCIAL (equivale a estar logado no WhatsApp):
#   - Só entra no pacote CRIPTOGRAFADO. Nunca em pacote sem
#     criptografia, nunca solta, nunca listada/logada (nem nomes de
#     arquivo de dentro da sessão aparecem na saída deste script).
#   - Pacote final sempre permissão 600; temporários em pasta 700.
#   - Para a cópia ser consistente (sem arquivo pela metade), se o
#     WAHA estiver rodando ele é PARADO por instantes, a pasta é
#     copiada e ele sobe de novo em seguida, com conferência do
#     status da sessão (WORKING; se ficar STOPPED, o script pede o
#     start uma vez). Rode em horário sem envio (o agendamento é
#     03:30). A espera pela volta a WORKING é de 300s por padrão
#     (BACKUP_SESSAO_TIMEOUT_SEGUNDOS, conferência a cada
#     BACKUP_SESSAO_INTERVALO_SEGUNDOS, padrão 5s): em 21/12/2026 a
#     sessão levou mais de 90s (STARTING) e voltou sozinha, mas o
#     status ficou FALHOU. Se estourar o prazo, o pacote continua
#     válido: status=sucesso_com_aviso (backup criado, sessão
#     demorou), sem marcar falha de backup; o painel atualiza a
#     leitura quando a sessão voltar a WORKING. Pedir QR Code é
#     diferente: sessão desvinculada, status de aviso nomeando isso
#     e saída com erro para não passar em silêncio.
#   - Caches regeneráveis do navegador interno e travas Singleton*
#     ficam de fora da cópia (não são a credencial e a trava velha
#     atrapalharia a subida em outra máquina). waha-media NÃO entra:
#     é mídia transitória recebida, não a sessão.
#   - Restaurar a sessão: ./restaurar-sessao-waha.sh (script próprio;
#     restaurar o banco não mexe na sessão). Testar o pacote sem
#     tocar em produção: ./testar-restauracao.sh.
#
# Exceções explícitas SEM sessão e SEM envio externo (cópia só local,
# permissão 600): --antes-atualizacao (cópia de segurança do banco
# antes de atualizar/restaurar, sem derrubar o WAHA) ou
# BACKUP_SEM_CRIPTOGRAFIA=1 (decisão consciente dela). --sem-sessao-waha
# gera o pacote criptografado só com banco + anexos.
#
# Retenção local: BACKUP_RETENCAO_DIAS (padrão 14; 7 também serve).
# Destino externo decidido (21/12/2026): Google Drive dela via rclone,
# pasta privada sem link/compartilhamento — ./instalar-backup-drive.sh
# guia a autorização dela e grava BACKUP_DESTINO_RCLONE no .env.
# Outros destinos continuam possíveis, configurados no .env:
#   BACKUP_DESTINO_SCP=usuario@servidor:/pasta/de/backups/
#   BACKUP_COMANDO='comando usando "$ARQUIVO"'   (genérico)
# Destino externo só recebe pacote CRIPTOGRAFADO.
# Agendamento diário: ./instalar-backup-automatico.sh
set -euo pipefail
umask 077
cd "$(dirname "$0")"

# Status para o painel/alerta (fase 1): grava backup-status/status.json
# (montado somente-leitura no painel-api) e tenta avisar o painel pela
# rota interna. Falha em qualquer ponto grava resultado=falha via trap,
# mesmo se o painel estiver fora do ar na hora.
registrar_status() {
  local resultado="$1" detalhe="${2:-}"
  mkdir -p backup-status
  local em; em="$(date -Is)"
  printf '{"resultado":"%s","em":"%s","detalhe":"%s"}\n' \
    "$resultado" "$em" "$(printf '%s' "$detalhe" | tr -d '"\\' | cut -c1-200)" \
    > backup-status/status.json.tmp
  mv backup-status/status.json.tmp backup-status/status.json
  chmod 644 backup-status/status.json
  if [ -n "${PAINEL_TOKEN:-}" ] && command -v curl >/dev/null 2>&1; then
    curl -fs -m 5 -X POST http://127.0.0.1:8080/api/interno/backup-status \
      -H 'Content-Type: application/json' \
      -H "x-painel-token: ${PAINEL_TOKEN}" \
      -d "{\"resultado\":\"$resultado\",\"em\":\"$em\"}" \
      >/dev/null 2>&1 || true
  fi
}
trap 'registrar_status falha "backup.sh terminou com erro (linha $LINENO)"' ERR

ANTES_ATUALIZACAO=false
SEM_SESSAO=false
for arg in "$@"; do
  case "$arg" in
    --antes-atualizacao) ANTES_ATUALIZACAO=true ;;
    --sem-sessao-waha) SEM_SESSAO=true ;;
    *) echo "Uso: ./backup.sh [--antes-atualizacao] [--sem-sessao-waha]" >&2; exit 1 ;;
  esac
done

[ -f .env ] || { echo "Não achei o .env nesta pasta. Rode na pasta vps/." >&2; exit 1; }
set -a; . ./.env; set +a

RETENCAO="${BACKUP_RETENCAO_DIAS:-14}"
case "$RETENCAO" in
  ''|*[!0-9]*) echo "BACKUP_RETENCAO_DIAS inválido: use um número de dias (ex.: 7 ou 14)." >&2; exit 1 ;;
esac
[ "$RETENCAO" -ge 1 ] || { echo "BACKUP_RETENCAO_DIAS precisa ser pelo menos 1." >&2; exit 1; }

# Decide ANTES de gerar qualquer coisa (e antes de parar o WAHA) se o
# pacote vai criptografado e se a sessão pode entrar nele.
TEM_CHAVE=false
if [ -n "${BACKUP_CHAVE_ARQUIVO:-}" ] && [ -f "${BACKUP_CHAVE_ARQUIVO}" ]; then
  TEM_CHAVE=true
elif [ -n "${BACKUP_CHAVE_ARQUIVO:-}" ]; then
  echo "AVISO: BACKUP_CHAVE_ARQUIVO aponta para arquivo inexistente." >&2
fi
VAI_CRIPTOGRAFAR=false
[ "$TEM_CHAVE" = true ] && VAI_CRIPTOGRAFAR=true
if [ "$VAI_CRIPTOGRAFAR" = false ] \
   && [ "$ANTES_ATUALIZACAO" = false ] \
   && [ "${BACKUP_SEM_CRIPTOGRAFIA:-}" != "1" ]; then
  echo "Backup recusado: nenhuma chave de criptografia configurada." >&2
  echo "Rode ./instalar-backup-automatico.sh (cria a chave fora do repo" >&2
  echo "e agenda o backup diário) ou defina BACKUP_CHAVE_ARQUIVO no .env." >&2
  registrar_status falha "backup recusado: sem chave de criptografia"
  exit 1
fi

INCLUIR_SESSAO=false
SESSAO_MOTIVO=""
if [ "$SEM_SESSAO" = true ]; then
  SESSAO_MOTIVO="nao_incluida_por_opcao"
elif [ "$ANTES_ATUALIZACAO" = true ]; then
  # Cópia de segurança do banco: não derruba o WAHA nem copia a
  # credencial; quem guarda a sessão é o backup diário criptografado.
  SESSAO_MOTIVO="nao_incluida_antes_atualizacao"
elif [ "$VAI_CRIPTOGRAFAR" = false ]; then
  SESSAO_MOTIVO="nao_incluida_sem_criptografia"
else
  INCLUIR_SESSAO=true
fi

mkdir -p backups
chmod 700 backups
tmp="$(mktemp -d)"
chmod 700 "$tmp"

# Se o script for interrompido com o WAHA parado por nós, tenta subir
# o WAHA de novo antes de sair (a sessão não fica caída por um Ctrl+C).
WAHA_PARADO_POR_NOS=false
limpar() {
  if [ "$WAHA_PARADO_POR_NOS" = true ]; then
    docker compose up -d waha >/dev/null 2>&1 || true
  fi
  rm -rf "$tmp"
}
trap limpar EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "Gerando dump do PostgreSQL..."
docker compose exec -T banco pg_dump -U cardgraf -d cardgraf_painel \
  | gzip > "$tmp/banco.sql.gz"

echo "Empacotando anexos do volume..."
if docker compose exec -T painel-api sh -c 'test -d /data/anexos' 2>/dev/null; then
  docker compose exec -T painel-api tar -czf - -C /data anexos \
    > "$tmp/anexos.tar.gz"
else
  echo "Sem pasta de anexos ainda (painel-api parado ou instalação nova): pacote vai sem anexos."
  tar -czf "$tmp/anexos.tar.gz" -T /dev/null
fi

# --- Sessão do WAHA -------------------------------------------------
SESSAO_INCLUIDA=false
SESSAO_BYTES=0
WAHA_ESTAVA_RODANDO=nao
SESSAO_RECONECTOU=true
SESSAO_DEMOROU=false
SESSAO_PEDIU_QR=false

waha_rodando() {
  docker compose ps --status running --services 2>/dev/null | grep -qx waha
}

# Confere a sessão depois de religar o WAHA: espera WORKING, pede o
# start uma vez se estiver STOPPED (sessão restaurada/reiniciada nem
# sempre sobe sozinha) e falha nomeando o status se pedir QR Code ou
# estourar o prazo. Nunca imprime o corpo da resposta (traz o número).
verificar_sessao_waha() {
  local sessao="${WAHA_SESSION:-default}"
  case "$sessao" in
    ''|*[!A-Za-z0-9_-]*)
      echo "AVISO: WAHA_SESSION inválido no .env; não conferi a reconexão." >&2
      return 0 ;;
  esac
  if [ -z "${WAHA_API_KEY:-}" ] || ! command -v curl >/dev/null 2>&1; then
    echo "AVISO: sem WAHA_API_KEY/curl; não conferi se a sessão voltou a WORKING." >&2
    echo "Confira no painel (Saúde) ou no WAHA antes de liberar envios." >&2
    return 0
  fi
  local prazo="${BACKUP_SESSAO_TIMEOUT_SEGUNDOS:-300}"
  case "$prazo" in ''|*[!0-9]*) prazo=300 ;; esac
  local intervalo="${BACKUP_SESSAO_INTERVALO_SEGUNDOS:-5}"
  case "$intervalo" in ''|*[!0-9]*|0) intervalo=5 ;; esac
  local porta="${WAHA_PORTA_HOST:-3000}"
  local fim=$((SECONDS + prazo)) pediu_start=false corpo status
  while [ "$SECONDS" -lt "$fim" ]; do
    corpo="$(curl -fs -m 5 "http://127.0.0.1:${porta}/api/sessions/${sessao}" \
      -H "X-Api-Key: ${WAHA_API_KEY}" 2>/dev/null || true)"
    status="$(printf '%s' "$corpo" \
      | sed -n 's/.*"status"[[:space:]]*:[[:space:]]*"\([A-Z_]*\)".*/\1/p' | head -n 1)"
    case "$status" in
      WORKING)
        echo "Sessão do WAHA de volta: WORKING."
        return 0 ;;
      SCAN_QR_CODE)
        echo "ERRO: a sessão do WAHA voltou pedindo QR Code (SCAN_QR_CODE)." >&2
        echo "A sessão foi desvinculada/expirou: só o celular pareia de novo." >&2
        return 2 ;;
      STOPPED)
        if [ "$pediu_start" = false ]; then
          pediu_start=true
          echo "Sessão STOPPED após religar: pedindo start ao WAHA..."
          curl -fs -m 10 -X POST \
            "http://127.0.0.1:${porta}/api/sessions/${sessao}/start" \
            -H "X-Api-Key: ${WAHA_API_KEY}" >/dev/null 2>&1 || true
        fi ;;
    esac
    sleep "$intervalo"
  done
  echo "AVISO: a sessão do WAHA ainda não voltou a WORKING em ${prazo}s" >&2
  echo "(último status: ${status:-sem resposta}). O backup foi criado;" >&2
  echo "confira a sessão no painel — ela pode voltar sozinha." >&2
  return 3
}

if [ "$INCLUIR_SESSAO" = true ]; then
  if [ ! -d waha-sessions ] \
     || [ -z "$(find waha-sessions -mindepth 1 -print -quit 2>/dev/null)" ]; then
    SESSAO_MOTIVO="ausente_ou_vazia"
    echo "AVISO: pasta waha-sessions ausente ou vazia: pacote vai SEM a"
    echo "sessão do WhatsApp (instalação nova ou sessão ainda não criada?)."
  else
    if waha_rodando; then
      WAHA_ESTAVA_RODANDO=sim
      echo "Parando o WAHA por instantes para copiar a sessão sem arquivo pela metade..."
      docker compose stop waha >/dev/null
      WAHA_PARADO_POR_NOS=true
    else
      echo "WAHA parado: copiando a sessão como está (não vou ligá-lo)."
    fi
    # Sem listar conteúdo: a saída do tar fica contida e só o tamanho
    # total entra no manifest. Dono numérico preservado p/ restaurar
    # com o mesmo usuário do container em outra VPS.
    tar_rc=0
    tar --numeric-owner --sort=name -czf "$tmp/waha-sessoes.tar.gz" \
      --exclude='waha-sessions/*/SingletonLock' \
      --exclude='waha-sessions/*/SingletonSocket' \
      --exclude='waha-sessions/*/SingletonCookie' \
      --exclude='waha-sessions/*/Cache' \
      --exclude='waha-sessions/*/Code Cache' \
      --exclude='waha-sessions/*/GPUCache' \
      --exclude='waha-sessions/*/DawnCache' \
      --exclude='waha-sessions/*/ShaderCache' \
      --exclude='waha-sessions/*/CacheStorage' \
      --exclude='*.sock' \
      waha-sessions 2>/dev/null || tar_rc=$?
    if [ "$WAHA_PARADO_POR_NOS" = true ]; then
      echo "Religando o WAHA..."
      if docker compose up -d waha >/dev/null; then
        WAHA_PARADO_POR_NOS=false
        rc_sessao=0
        verificar_sessao_waha || rc_sessao=$?
        case "$rc_sessao" in
          0) ;;
          2) SESSAO_RECONECTOU=false; SESSAO_PEDIU_QR=true ;;
          3) SESSAO_DEMOROU=true ;;
          *) SESSAO_RECONECTOU=false ;;
        esac
      else
        echo "ERRO: não consegui religar o WAHA (docker compose up -d waha)." >&2
        registrar_status falha "backup: WAHA nao religou apos copiar a sessao"
        exit 1
      fi
    fi
    if [ "$tar_rc" -ne 0 ]; then
      echo "ERRO: não consegui copiar a pasta waha-sessions (tar falhou)." >&2
      echo "Confira permissão/dono da pasta (rode como root na VPS) e tente de novo." >&2
      registrar_status falha "backup: falha ao copiar a sessao do WAHA"
      exit 1
    fi
    chmod 600 "$tmp/waha-sessoes.tar.gz"
    SESSAO_BYTES="$(stat -c %s "$tmp/waha-sessoes.tar.gz")"
    SESSAO_INCLUIDA=true
    SESSAO_MOTIVO="incluida"
    echo "Sessão do WAHA incluída no pacote criptografado (${SESSAO_BYTES} bytes compactados)."
  fi
else
  case "$SESSAO_MOTIVO" in
    nao_incluida_sem_criptografia)
      echo "AVISO: backup SEM criptografia NÃO leva a sessão do WAHA"
      echo "(sessão é credencial e nunca sai em pacote aberto)." ;;
    nao_incluida_antes_atualizacao)
      echo "Cópia antes da atualização: só banco + anexos, WAHA intocado"
      echo "(a sessão fica no backup diário criptografado)." ;;
    nao_incluida_por_opcao)
      echo "Sessão do WAHA fora do pacote por opção (--sem-sessao-waha)." ;;
  esac
fi

{
  echo "backup CardGraf SG — painel (banco + anexos) + sessão WAHA"
  echo "gerado_em: $(date -Is)"
  if [ "$SESSAO_INCLUIDA" = true ]; then
    echo "conteudo: banco.sql.gz, anexos.tar.gz, waha-sessoes.tar.gz"
  else
    echo "conteudo: banco.sql.gz, anexos.tar.gz"
  fi
  echo "sessao_waha: $SESSAO_MOTIVO"
  echo "sessao_waha_bytes: $SESSAO_BYTES"
  echo "waha_estava_rodando: $WAHA_ESTAVA_RODANDO"
  echo "migrations:"
  docker compose exec -T banco psql -U cardgraf -d cardgraf_painel -Atc \
    "SELECT '  ' || versao || ' ' || nome FROM schema_migrations ORDER BY versao" \
    2>/dev/null || echo "  (não consegui listar)"
} > "$tmp/manifest.txt"

arquivos_pacote=(banco.sql.gz anexos.tar.gz manifest.txt)
[ "$SESSAO_INCLUIDA" = true ] && arquivos_pacote+=(waha-sessoes.tar.gz)
tar -czf "$tmp/pacote.tar.gz" -C "$tmp" "${arquivos_pacote[@]}"
chmod 600 "$tmp/pacote.tar.gz"

carimbo="$(date +%Y%m%d-%H%M%S)"
if [ "$VAI_CRIPTOGRAFAR" = true ]; then
  arquivo="backups/cardgraf-backup-${carimbo}.tar.gz.enc"
  openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
    -in "$tmp/pacote.tar.gz" -out "$arquivo" \
    -pass "file:${BACKUP_CHAVE_ARQUIVO}"
  echo "Backup criptografado criado: $arquivo"
else
  arquivo="backups/cardgraf-backup-${carimbo}.tar.gz"
  cp "$tmp/pacote.tar.gz" "$arquivo"
  echo "AVISO: backup SEM criptografia (só local, permissão 600): $arquivo"
  echo "Para o backup diário criptografado, rode ./instalar-backup-automatico.sh"
fi
chmod 600 "$arquivo"

# Retenção local: apaga só pacotes deste padrão, mais velhos que o prazo.
find backups -maxdepth 1 -name 'cardgraf-backup-*' -type f \
  -mtime "+${RETENCAO}" -delete
echo "Retenção local: ${RETENCAO} dia(s)."

# Destino externo (opcional): só pacote criptografado sai da VPS.
if [ "$VAI_CRIPTOGRAFAR" = false ] \
   && { [ -n "${BACKUP_DESTINO_RCLONE:-}" ] \
        || [ -n "${BACKUP_DESTINO_SCP:-}" ] \
        || [ -n "${BACKUP_COMANDO:-}" ]; }; then
  echo "AVISO: pacote sem criptografia NÃO foi enviado ao destino externo."
fi
if [ "$VAI_CRIPTOGRAFAR" = true ] && [ -n "${BACKUP_DESTINO_RCLONE:-}" ]; then
  echo "Enviando pacote criptografado para o destino rclone (Drive privado)..."
  rclone copy "$arquivo" "$BACKUP_DESTINO_RCLONE"
  # Retenção também no destino: apaga só pacotes deste padrão, mais
  # velhos que BACKUP_RETENCAO_DIAS. Nunca apaga outra coisa da pasta.
  echo "Retenção no destino externo: ${RETENCAO} dia(s) (só cardgraf-backup-*)."
  rclone delete "$BACKUP_DESTINO_RCLONE" \
    --include 'cardgraf-backup-*' --min-age "${RETENCAO}d"
fi
if [ "$VAI_CRIPTOGRAFAR" = true ] && [ -n "${BACKUP_DESTINO_SCP:-}" ]; then
  echo "Enviando para o destino scp configurado..."
  scp "$arquivo" "$BACKUP_DESTINO_SCP"
fi
if [ "$VAI_CRIPTOGRAFAR" = true ] && [ -n "${BACKUP_COMANDO:-}" ]; then
  echo "Rodando BACKUP_COMANDO configurado..."
  ARQUIVO="$arquivo" bash -c "$BACKUP_COMANDO"
fi

trap - ERR
if [ "$SESSAO_PEDIU_QR" = true ]; then
  registrar_status sucesso_com_aviso "backup criado, mas a sessao WAHA voltou pedindo QR Code"
  echo "Backup pronto: $arquivo" >&2
  echo "MAS a sessão voltou pedindo QR Code: só o celular pareia de novo." >&2
  exit 1
fi
if [ "$SESSAO_DEMOROU" = true ]; then
  registrar_status sucesso_com_aviso "backup criado, mas a sessao WAHA demorou para voltar a WORKING"
  echo "Backup pronto: $arquivo"
  echo "Aviso: a sessão demorou para voltar; confira no painel (Saúde)."
  echo "Guarde também uma cópia da CHAVE fora da VPS: sem ela, o backup não abre."
  exit 0
fi
if [ "$SESSAO_RECONECTOU" = false ]; then
  registrar_status sucesso_com_aviso "backup criado, mas nao confirmei a volta da sessao WAHA"
  echo "Backup pronto: $arquivo" >&2
  echo "MAS não confirmei a volta da sessão: confira agora (painel/WAHA)." >&2
  exit 1
fi
if [ "$SESSAO_MOTIVO" = "ausente_ou_vazia" ]; then
  registrar_status sucesso "backup concluido; sessao WAHA ausente/vazia nao incluida"
else
  registrar_status sucesso "backup concluido"
fi
echo "Backup pronto: $arquivo"
echo "Guarde também uma cópia da CHAVE fora da VPS: sem ela, o backup não abre."
