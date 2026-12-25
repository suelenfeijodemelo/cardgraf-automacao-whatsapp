#!/usr/bin/env bash
# CardGraf SG — rollback da atualização (fase 1, 21/12/2026).
#
# Volta painel-api/painel-web para as imagens guardadas por
# atualizar.sh em .versao-anterior (tags cardgraf-painel-*:anterior-*),
# sem tocar WAHA/n8n/banco nem a sessão do WhatsApp. As migrations são
# aditivas: a imagem anterior ignora as tabelas novas, então NÃO se
# restaura banco no rollback de código (restaurar backup é outra
# operação, com RESTAURAR — ver docs/OPERACAO.md).
#
# Uso:
#   ./rollback.sh --simular   # só mostra o que faria (não muda nada)
#   ./rollback.sh             # pede digitar ROLLBACK e executa
set -euo pipefail
cd "$(dirname "$0")"

SIMULAR=false
[ "${1:-}" = "--simular" ] && SIMULAR=true

if [ ! -f .versao-anterior ]; then
  echo "Não achei .versao-anterior nesta pasta." >&2
  echo "Ela é criada pelo atualizar.sh antes de reconstruir o painel." >&2
  echo "Sem ela, rollback manual: docs/OPERACAO.md (versões fixas)." >&2
  exit 1
fi

tag_api="$(grep '^cardgraf-painel-api-tag=' .versao-anterior | tail -n1 | cut -d= -f2- || true)"
tag_web="$(grep '^cardgraf-painel-web-tag=' .versao-anterior | tail -n1 | cut -d= -f2- || true)"
echo "Referência da versão anterior (.versao-anterior):"
cat .versao-anterior
echo
echo "Plano de rollback:"
echo "  painel-api -> ${tag_api:-'(sem tag guardada)'}"
echo "  painel-web -> ${tag_web:-'(sem tag guardada)'}"
echo "  WAHA, n8n, banco e sessão do WhatsApp: intocados."
echo "  Banco: sem restauração (migrations aditivas)."

if [ -z "$tag_api" ] || [ -z "$tag_web" ]; then
  echo "Falta tag anterior de painel-api ou painel-web; nada foi mudado." >&2
  echo "Confira as imagens com: docker images | grep cardgraf" >&2
  exit 1
fi

if [ "$SIMULAR" = true ]; then
  echo
  echo "SIMULAÇÃO: nada foi alterado."
  exit 0
fi

printf 'Digite ROLLBACK para voltar o painel à versão anterior: '
read -r confirmacao
if [ "$confirmacao" != "ROLLBACK" ]; then
  echo "Cancelado. Nada foi alterado."
  exit 1
fi

# Override temporário apontando para as imagens anteriores; o
# compose.yaml continua sendo a fonte das versões fixas atuais.
override="$(mktemp)"
trap 'rm -f "$override"' EXIT
cat > "$override" <<EOF
services:
  painel-api:
    image: ${tag_api}
    build: !reset null
  painel-web:
    image: ${tag_web}
    build: !reset null
EOF

echo "Subindo painel-api/painel-web da versão anterior..."
docker compose -f compose.yaml -f "$override" up -d painel-api painel-web

echo -n "Esperando a tela responder em 127.0.0.1:8080"
respondeu=false
for _ in $(seq 1 30); do
  if curl -fs http://127.0.0.1:8080/healthz >/dev/null 2>&1; then
    echo " — respondeu."
    respondeu=true
    break
  fi
  echo -n "."
  sleep 2
done
if [ "$respondeu" != true ]; then
  echo
  echo "A tela não respondeu após o rollback. Veja:" >&2
  echo "  docker compose ps" >&2
  echo "  docker compose logs --tail=50 painel-api painel-web" >&2
  exit 1
fi

cat <<'FIM'

Rollback concluído: painel na versão anterior, WAHA/n8n/banco e
sessão preservados. Envios reais/agendamento continuam como estavam
no banco (configuração não muda no rollback de código) — confira os
interruptores no painel antes de qualquer envio. Para voltar à
versão nova depois de corrigir: ./atualizar.sh
FIM
