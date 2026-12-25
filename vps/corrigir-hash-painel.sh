#!/usr/bin/env bash
# Corrige o PAINEL_SENHA_HASH de uma VPS já instalada (erro real de
# 20/12/2026): o hash era gravado como scrypt$salt$hash e o Docker Compose
# interpretava os '$' como variáveis ("variable is not set"), quebrando o
# login do painel. Este script converte a linha existente para
# scrypt:salt:hash SEM trocar a senha, guarda backup do .env e recria só o
# container do painel. Rodar na pasta vps/:  ./corrigir-hash-painel.sh
set -euo pipefail
cd "$(dirname "$0")"

[ -f .env ] || { echo "Não achei o .env nesta pasta. Rode dentro da pasta vps/."; exit 1; }

python3 - <<'PYEOF'
import pathlib, re, shutil, time
p = pathlib.Path('.env')
texto = p.read_text()
novo, n = re.subn(r'^(PAINEL_SENHA_HASH=)scrypt\$([0-9a-fA-F]+)\$([0-9a-fA-F]+)\s*$',
                  r'\1scrypt:\2:\3', texto, flags=re.M)
if n == 0:
    if re.search(r'^PAINEL_SENHA_HASH=scrypt:[0-9a-fA-F]+:[0-9a-fA-F]+\s*$', texto, re.M):
        print('Hash já está no formato novo (scrypt:salt:hash). Nada a converter.')
    else:
        raise SystemExit('Não encontrei PAINEL_SENHA_HASH no formato esperado. Nada foi alterado.')
else:
    backup = f".env.antes-hash-{time.strftime('%Y%m%d-%H%M%S')}"
    shutil.copy2(p, backup)
    pathlib.Path(backup).chmod(0o600)
    p.write_text(novo)
    p.chmod(0o600)
    print(f'Hash convertido para scrypt:salt:hash (mesma senha). Backup: {backup}')
PYEOF

if [ "${1:-}" != "--sem-recriar" ] && command -v docker >/dev/null 2>&1; then
  echo "Recriando o painel com o código novo..."
  docker compose up -d --build painel
  echo "Pronto. Abra o painel e entre com a mesma senha de antes."
else
  echo "Agora recrie o painel: docker compose up -d --build painel"
fi
