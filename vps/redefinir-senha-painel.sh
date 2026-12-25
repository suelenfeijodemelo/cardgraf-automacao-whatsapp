#!/usr/bin/env bash
# CardGraf SG — redefine a senha esquecida do painel da automação.
#
# Uso na VPS, dentro da pasta vps/:
#   ./redefinir-senha-painel.sh
#
# O script pede a nova senha duas vezes sem mostrar o que foi digitado,
# gera o hash scrypt no formato atual (scrypt:salt:hash, sem '$'), faz
# backup do .env com permissão 600, troca somente PAINEL_SENHA_HASH e
# recria somente o painel-api. Senha e hash nunca são impressos nem
# passados como argumento/variável de ambiente. Se qualquer etapa
# falhar antes da troca, o .env original fica intacto; se a recriação
# do painel-api falhar depois da troca, o backup é restaurado e uma
# nova recriação é tentada (falha fechada).
set +x
set -euo pipefail
cd "$(dirname "$0")"
umask 077

erro() {
  echo "$1" >&2
  exit 1
}

if [ "$#" -ne 0 ]; then
  erro "Uso: ./redefinir-senha-painel.sh (sem argumentos; a senha é pedida no terminal e nunca vai na linha de comando)."
fi

[ -f .env ] || erro "Não achei o .env nesta pasta. Rode dentro da pasta vps/ da instalação; nada foi alterado."
[ ! -L .env ] || erro "O .env é um link simbólico. Por segurança, nada foi alterado; confira a instalação antes de redefinir a senha."
command -v python3 >/dev/null 2>&1 || erro "Python 3 não encontrado. Nada foi alterado."
command -v docker >/dev/null 2>&1 || erro "Docker não encontrado. Nada foi alterado."

# Pré-conferências antes de pedir a senha: se o Compose/serviço não
# estiver pronto, não faz sentido trocar o hash.
docker compose version >/dev/null 2>&1 || \
  erro "Docker Compose não respondeu. Nada foi alterado."
servicos="$(docker compose config --services 2>/dev/null)" || \
  erro "Não consegui ler o compose.yaml. Nada foi alterado; confira com: docker compose config"
printf '%s\n' "$servicos" | grep -qx 'painel-api' || \
  erro "Serviço painel-api não encontrado no compose.yaml. Atualize o pacote antes; nada foi alterado."
unset servicos

ocorrencias="$(grep -c '^PAINEL_SENHA_HASH=' .env || true)"
if [ "$ocorrencias" != "1" ]; then
  erro "Esperava exatamente uma linha PAINEL_SENHA_HASH no .env, mas achei ${ocorrencias}. Nada foi alterado; confira o .env sem colar o conteúdo em conversa."
fi
unset ocorrencias

echo "Redefinir a senha do painel da automação (usuário admin)."
echo "A senha nova não aparece ao digitar e não deve ser enviada pelo chat."
if ! IFS= read -r -s -p "Nova senha do painel (mín. 10 caracteres): " senha_nova; then
  echo >&2
  unset senha_nova
  erro "Leitura da senha interrompida. Nada foi alterado."
fi
echo
if ! IFS= read -r -s -p "Repita a nova senha do painel: " senha_confirmacao; then
  echo >&2
  unset senha_nova senha_confirmacao
  erro "Leitura da confirmação interrompida. Nada foi alterado."
fi
echo

if [ "${#senha_nova}" -lt 10 ]; then
  unset senha_nova senha_confirmacao
  erro "Senha curta demais: use pelo menos 10 caracteres. Nada foi alterado; rode o script de novo."
fi
if [ "$senha_nova" != "$senha_confirmacao" ]; then
  unset senha_nova senha_confirmacao
  erro "As senhas não batem. Nada foi alterado; rode o script de novo."
fi
unset senha_confirmacao

# A senha vai só pelo tubo (stdin) para o Python: nunca em argumento,
# variável de ambiente exportada ou saída do terminal. Os parâmetros
# são os mesmos de painel/api/lib/seguranca/senha.js.
if ! hash_novo="$(printf '%s' "$senha_nova" | python3 -c '
import hashlib, secrets, sys
senha = sys.stdin.buffer.read()
salt = secrets.token_bytes(16)
hash_senha = hashlib.scrypt(
    senha, salt=salt, n=16384, r=8, p=1, dklen=64,
    maxmem=64 * 1024 * 1024,
)
sys.stdout.write(f"scrypt:{salt.hex()}:{hash_senha.hex()}")
' 2>/dev/null)"; then
  unset senha_nova hash_novo
  erro "Não consegui gerar o hash da nova senha. Nada foi alterado."
fi
unset senha_nova

if ! printf '%s' "$hash_novo" | grep -Eq '^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$'; then
  unset hash_novo
  erro "Hash gerado fora do formato esperado. Nada foi alterado."
fi

backup=".env.antes-redefinir-senha-$(date +%Y%m%d-%H%M%S)"
sufixo=1
while [ -e "$backup" ] || [ -L "$backup" ]; do
  backup=".env.antes-redefinir-senha-$(date +%Y%m%d-%H%M%S)-$$-${sufixo}"
  sufixo=$((sufixo + 1))
done
unset sufixo

if ! cp .env "$backup"; then
  rm -f "$backup"
  unset hash_novo
  erro "Não consegui fazer o backup do .env. Nada foi alterado."
fi
chmod 600 "$backup"

temporario=""
limpar_temporario() {
  if [ -n "${temporario:-}" ]; then
    rm -f "$temporario"
  fi
}
trap limpar_temporario EXIT

temporario="$(mktemp ./.env.redefinir-senha.XXXXXX)"
chmod 600 "$temporario"

# O hash também vai só pelo stdin. O Python troca uma única linha e
# preserva todos os outros bytes do .env.
if ! printf '%s' "$hash_novo" | python3 -c '
import os, re, sys
origem, destino = sys.argv[1], sys.argv[2]
novo_hash = sys.stdin.buffer.read().decode("ascii").strip()
if not re.fullmatch(r"scrypt:[0-9a-f]{32}:[0-9a-f]{128}", novo_hash):
    raise SystemExit("hash fora do formato esperado")
with open(origem, "rb") as arquivo:
    conteudo = arquivo.read()
padrao = rb"(?m)^PAINEL_SENHA_HASH=[^\r\n]*"
if len(re.findall(padrao, conteudo)) != 1:
    raise SystemExit("PAINEL_SENHA_HASH deve aparecer exatamente uma vez")
novo_conteudo = re.sub(
    padrao,
    b"PAINEL_SENHA_HASH=" + novo_hash.encode("ascii"),
    conteudo,
    count=1,
)
with open(destino, "wb") as arquivo:
    arquivo.write(novo_conteudo)
    arquivo.flush()
    os.fsync(arquivo.fileno())
' .env "$temporario" 2>/dev/null; then
  unset hash_novo
  erro "Não consegui preparar o novo .env. O original ficou intacto; backup em ${backup}."
fi
unset hash_novo
chmod 600 "$temporario"

if ! mv "$temporario" .env; then
  erro "Não consegui gravar o novo .env. O original deve ter ficado intacto; backup em ${backup}."
fi
temporario=""
trap - EXIT
chmod 600 .env

restaurar_backup() {
  local temporario_restauracao
  temporario_restauracao="$(mktemp ./.env.restaurar-senha.XXXXXX)" || return 1
  if ! cp "$backup" "$temporario_restauracao"; then
    rm -f "$temporario_restauracao"
    return 1
  fi
  chmod 600 "$temporario_restauracao" || {
    rm -f "$temporario_restauracao"
    return 1
  }
  if ! mv "$temporario_restauracao" .env; then
    rm -f "$temporario_restauracao"
    return 1
  fi
  chmod 600 .env
}

falhar_e_restaurar() {
  local motivo="$1"
  echo "$motivo" >&2
  echo "Restaurando o .env anterior para não deixar a troca pela metade..." >&2
  if restaurar_backup; then
    if docker compose up -d --no-deps --force-recreate painel-api >/dev/null 2>&1; then
      echo "Senha não redefinida: .env restaurado do backup ${backup} e painel-api recriado com a configuração anterior." >&2
    else
      echo "Senha não redefinida: .env restaurado do backup ${backup}, mas não consegui recriar o painel-api. Confira: docker compose ps e docker compose logs --tail=50 painel-api" >&2
    fi
  else
    echo "ATENÇÃO: não consegui restaurar automaticamente. O backup anterior está em ${backup}; não apague esse arquivo e confira o .env no terminal da VPS." >&2
  fi
  exit 1
}

echo "Recriando somente o painel-api..."
if ! docker compose up -d --no-deps --force-recreate painel-api; then
  falhar_e_restaurar "O Docker Compose não conseguiu recriar o painel-api."
fi

# Não basta o comando aceitar: confirma que o container ficou de pé.
rodando=false
for _ in $(seq 1 15); do
  estado="$(docker inspect -f '{{.State.Running}}' cardgraf-painel-api 2>/dev/null || true)"
  if [ "$estado" = "true" ]; then
    rodando=true
    break
  fi
  sleep 1
done
unset estado
if [ "$rodando" != true ]; then
  falhar_e_restaurar "O painel-api não ficou rodando depois da recriação."
fi
unset rodando

echo "Senha do painel redefinida."
echo "Entre no painel com o usuário admin e a nova senha."
echo "Backup anterior do .env: ${backup} (permissão 600; guarde só na VPS)."
echo "WAHA, n8n, banco e painel-web não foram recriados."
echo "Se o 2FA estiver ativo, ele continua ativo: a troca é só da senha."
