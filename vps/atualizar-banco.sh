#!/usr/bin/env bash
# CardGraf SG — compatibilidade: a atualização da VPS agora é o
# atualizar.sh (backup antes, painel-web + painel-api, sem derrubar
# WAHA/n8n). Este nome antigo continua funcionando e só repassa.
set -euo pipefail
cd "$(dirname "$0")"
exec ./atualizar.sh "$@"
