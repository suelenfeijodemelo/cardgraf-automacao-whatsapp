#!/usr/bin/env bash
# CardGraf SG — compatibilidade: o backup agora é o backup.sh
# (banco + anexos, criptografado com a chave dela, retenção e destino
# externo configuráveis). Este nome antigo continua funcionando.
set -euo pipefail
cd "$(dirname "$0")"
exec ./backup.sh "$@"
