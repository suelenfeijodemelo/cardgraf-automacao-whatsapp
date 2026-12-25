#!/usr/bin/env bash
# CardGraf SG — vigia de atualização automática a partir do GitHub.
#
# Decisão da Suelen (25/12/2026): ela não quer baixar pacotes na mão a
# cada alteração. Como o agente não tem acesso de entrada à VPS, quem
# puxa é a própria VPS: este script confere o repositório público,
# e se houver commit novo, copia o código por cima e roda o
# ./atualizar.sh de sempre (pré-voo + backup antes de trocar o painel).
#
# Travas (falha fechada — na dúvida, não mexe em nada):
#   1. Janela de envio: seg–sáb, 8h–18h (America/Recife) NÃO atualiza,
#      para nunca reiniciar o painel no meio da prospecção. Fora da
#      janela (noite e domingo), aplica. --agora força (uso manual).
#   2. Execução única: flock; se outra cópia já roda, esta sai quieta.
#   3. Só copia depois de baixar e conferir o repositório (precisa ter
#      vps/atualizar.sh e painel/); download quebrado não toca no
#      código que está rodando.
#   4. Preserva o que é só da VPS: .env (senhas), backups, estado do
#      backup, referência de rollback e volumes do Docker (banco,
#      sessão do WhatsApp, anexos) — nenhum deles vem do GitHub.
#   5. Commit só é marcado como aplicado DEPOIS que o ./atualizar.sh
#      termina verde. Se falhar, o próximo ciclo tenta de novo e os
#      serviços continuam de pé (pré-voo do atualizar.sh).
#
# Estado e log ficam em vps/.atualizacao-automatica/ (fora do Git):
#   commit-aplicado    hash do último commit aplicado com sucesso
#   ultimo-resultado   ok | falha | sem-novidade | fora-da-janela...
#   atualizacao.log    histórico com data/hora (America/Recife)
#
# Uso:
#   ./atualizar-do-github.sh            ciclo normal (respeita a janela)
#   ./atualizar-do-github.sh --agora    aplica já, mesmo na janela
#   ./atualizar-do-github.sh --verificar só compara, não aplica nada
# Instalação do agendamento: ./instalar-atualizacao-automatica.sh
set -uo pipefail
cd "$(dirname "$0")"
PASTA_VPS="$(pwd)"
PASTA_PROJETO="${CARDGRAF_PASTA_PROJETO:-$(dirname "$PASTA_VPS")}"
REPO_URL="${CARDGRAF_REPO_URL:-https://github.com/suelenfeijodemelo/cardgraf-automacao-whatsapp.git}"
BRANCH="${CARDGRAF_BRANCH:-main}"
ESTADO="${CARDGRAF_ESTADO_DIR:-$PASTA_VPS/.atualizacao-automatica}"
mkdir -p "$ESTADO"
LOG="$ESTADO/atualizacao.log"

AGORA=false
VERIFICAR=false
for arg in "$@"; do
  case "$arg" in
    --agora) AGORA=true ;;
    --verificar) VERIFICAR=true ;;
    *) echo "Opção desconhecida: $arg (use --agora ou --verificar)" >&2; exit 2 ;;
  esac
done

registrar() {
  local linha="[$(TZ=America/Recife date '+%Y-%m-%d %H:%M:%S')] $*"
  echo "$linha"
  echo "$linha" >> "$LOG"
  # Log não cresce para sempre: acima de ~1 MB, mantém as últimas linhas.
  if [ "$(stat -c%s "$LOG" 2>/dev/null || echo 0)" -gt 1048576 ]; then
    tail -n 500 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
  fi
}
resultado() { printf '%s\n' "$1" > "$ESTADO/ultimo-resultado"; }

# Trava de execução simultânea: timer + execução manual não brigam.
exec 9>"$ESTADO/trava.lock"
if ! flock -n 9; then
  registrar "Outra atualização já está rodando; esta cópia sai sem fazer nada."
  exit 0
fi

# Janela de envio seg–sáb 8h–18h (America/Recife): não atualizar.
# ATUALIZACAO_DIA_SEMANA/HORA existem só para os testes automatizados.
DIA="${ATUALIZACAO_DIA_SEMANA:-$(TZ=America/Recife date +%u)}"   # 1=seg ... 7=dom
HORA="${ATUALIZACAO_HORA:-$(TZ=America/Recife date +%H)}"
HORA=$((10#$HORA))
if [ "$AGORA" != true ] && [ "$VERIFICAR" != true ] \
   && [ "$DIA" -ge 1 ] && [ "$DIA" -le 6 ] \
   && [ "$HORA" -ge 8 ] && [ "$HORA" -lt 18 ]; then
  registrar "Dentro da janela de envio (seg–sáb 8h–18h): atualização adiada para fora da janela."
  resultado "adiada-janela-de-envio"
  exit 0
fi

command -v git >/dev/null 2>&1 || {
  registrar "ERRO: git não está instalado na VPS. Rode ./instalar-atualizacao-automatica.sh."
  resultado "falha-sem-git"
  exit 1
}

# Cópia local do repositório (cache): clona uma vez, depois só busca.
CACHE="$ESTADO/repo"
if [ ! -d "$CACHE/.git" ]; then
  registrar "Primeira vez: clonando $REPO_URL (público, sem token)..."
  rm -rf "$CACHE"
  if ! git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$CACHE" >>"$LOG" 2>&1; then
    registrar "ERRO: não consegui clonar o repositório. Nada foi alterado."
    resultado "falha-clone"
    exit 1
  fi
else
  if ! git -C "$CACHE" fetch --depth 1 origin "$BRANCH" >>"$LOG" 2>&1; then
    registrar "ERRO: não consegui buscar novidades no GitHub (rede?). Nada foi alterado; tento no próximo ciclo."
    resultado "falha-busca"
    exit 1
  fi
  git -C "$CACHE" reset --hard FETCH_HEAD >>"$LOG" 2>&1 || {
    registrar "ERRO: cache local do repositório inconsistente. Nada foi alterado."
    resultado "falha-cache"
    exit 1
  }
fi

COMMIT_REMOTO="$(git -C "$CACHE" rev-parse HEAD 2>/dev/null || echo '')"
COMMIT_APLICADO="$(cat "$ESTADO/commit-aplicado" 2>/dev/null || echo '')"
if [ -z "$COMMIT_REMOTO" ]; then
  registrar "ERRO: não consegui ler o commit do GitHub. Nada foi alterado."
  resultado "falha-commit"
  exit 1
fi
if [ "$COMMIT_REMOTO" = "$COMMIT_APLICADO" ]; then
  registrar "Sem novidade: commit ${COMMIT_REMOTO:0:7} já está aplicado."
  resultado "sem-novidade"
  exit 0
fi
registrar "Commit novo no GitHub: ${COMMIT_REMOTO:0:7} (aplicado: ${COMMIT_APLICADO:0:7})."
git -C "$CACHE" log -1 --format='  %h %s' >> "$LOG" 2>/dev/null || true

if [ "$VERIFICAR" = true ]; then
  registrar "--verificar: nada aplicado. Para aplicar: ./atualizar-do-github.sh --agora"
  resultado "verificado-com-novidade"
  exit 0
fi

# Conferência antes de copiar: o que baixou é mesmo este projeto?
if [ ! -f "$CACHE/vps/atualizar.sh" ] || [ ! -d "$CACHE/painel" ]; then
  registrar "ERRO: o repositório baixado não tem vps/atualizar.sh e painel/. Nada foi copiado."
  resultado "falha-repositorio-invalido"
  exit 1
fi

# Copia o código por cima, preservando o que é só da VPS.
registrar "Copiando código novo por cima (preservando .env, backups e volumes)..."
if ! (cd "$CACHE" && tar cf - \
      --exclude='./.git' \
      --exclude='./.env' --exclude='./.env.*' \
      --exclude='./vps/.env' --exclude='./vps/.env.*' \
      --exclude='./vps/backups' --exclude='./vps/backup-status' \
      --exclude='./vps/.versao-anterior' \
      --exclude='./vps/.atualizacao-automatica' \
      --exclude='./node_modules' --exclude='./painel/node_modules' \
      --exclude='./painel/data' --exclude='./estado.json' \
      .) | (cd "$PASTA_PROJETO" && tar xf -); then
  registrar "ERRO: falha ao copiar o código. Serviços não foram tocados."
  resultado "falha-copia"
  exit 1
fi
# .env.example é modelo público e pode vir; o .env real nunca é tocado.
[ -f "$CACHE/.env.example" ] && cp "$CACHE/.env.example" "$PASTA_PROJETO/.env.example"
chmod +x "$PASTA_VPS"/*.sh 2>/dev/null || true

registrar "Rodando ./atualizar.sh (pré-voo + backup antes de trocar o painel)..."
if (cd "$PASTA_VPS" && ./atualizar.sh) >>"$LOG" 2>&1; then
  printf '%s\n' "$COMMIT_REMOTO" > "$ESTADO/commit-aplicado"
  registrar "Atualização aplicada com sucesso: commit ${COMMIT_REMOTO:0:7}."
  resultado "ok"
  exit 0
else
  registrar "ERRO: ./atualizar.sh falhou (detalhe no log acima). Serviços seguem como estavam; o commit NÃO foi marcado e o próximo ciclo tenta de novo."
  resultado "falha-atualizar"
  exit 1
fi
