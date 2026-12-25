#!/usr/bin/env bash
# CardGraf SG — instala WAHA + n8n + painel na VPS (Ubuntu 24.04).
# Rodar DENTRO da VPS, na pasta deste pacote:  ./instalar-vps.sh
# Segredos são gerados aqui dentro; login da gestão é digitado só aqui.
set -euo pipefail
cd "$(dirname "$0")"

if [ -f .env ]; then
  echo "Já existe um .env nesta pasta — nada foi alterado."
  echo "Para reinstalar do zero, apague o .env manualmente e rode de novo."
  exit 1
fi

# 1) Docker (só instala se faltar)
if ! command -v docker >/dev/null 2>&1; then
  echo "Instalando o Docker..."
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null

# 2) Firewall: libera só o SSH (a porta 22 continua aberta para você entrar).
#    WAHA (3000) e n8n (5678) já nascem só em 127.0.0.1 pelo compose.
if command -v ufw >/dev/null 2>&1; then
  ufw allow OpenSSH >/dev/null 2>&1 || ufw allow 22/tcp
  ufw --force enable
fi

# 3) Login do sistema de gestão (digitado aqui, nunca no chat)
echo
echo "Login do sistema de gestão da prospecção (o mesmo do notebook):"
read -r -p "Numero de WhatsApp da automacao (DDD+numero, so digitos, ex. 81999998888): " NUMERO_BR
NUMERO_ESPERADO="55${NUMERO_BR//[^0-9]/}"
read -r -p "Numero da CardGraf que recebe as respostas (DDD+numero, ex. 81999998888; Enter para deixar so no painel): " ENCAMINHAMENTO_BR
ENCAMINHAMENTO_NUMERO=""
if [ -n "${ENCAMINHAMENTO_BR//[^0-9]/}" ]; then ENCAMINHAMENTO_NUMERO="55${ENCAMINHAMENTO_BR//[^0-9]/}"; fi
read -r -p "Usuário: " GESTAO_USUARIO
read -r -s -p "Senha (não aparece ao digitar): " GESTAO_SENHA; echo

# 4) Senha do painel de gerenciamento (só o hash scrypt vai para o .env)
echo
echo "Senha do painel de gerenciamento (a que você usa no celular):"
while true; do
  read -r -s -p "Senha do painel (mín. 10 caracteres, não aparece): " PAINEL_SENHA; echo
  read -r -s -p "Repita a senha do painel: " PAINEL_SENHA2; echo
  if [ "${#PAINEL_SENHA}" -lt 10 ]; then echo "Curta demais, tente de novo."; continue; fi
  if [ "$PAINEL_SENHA" != "$PAINEL_SENHA2" ]; then echo "As senhas não batem, tente de novo."; continue; fi
  break
done
PAINEL_SENHA_HASH=$(PAINEL_SENHA="$PAINEL_SENHA" python3 - <<'PYEOF'
import hashlib, os, secrets
salt = secrets.token_bytes(16)
h = hashlib.scrypt(os.environ["PAINEL_SENHA"].encode(), salt=salt, n=16384, r=8, p=1, dklen=64, maxmem=64*1024*1024)
print(f"scrypt:{salt.hex()}:{h.hex()}")
PYEOF
)
unset PAINEL_SENHA PAINEL_SENHA2

gerar() { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

umask 077
cat > .env <<EOF
WAHA_API_KEY=$(gerar)
WAHA_DASHBOARD_USERNAME=admin
WAHA_DASHBOARD_PASSWORD=$(gerar)
WHATSAPP_SWAGGER_USERNAME=admin
WHATSAPP_SWAGGER_PASSWORD=$(gerar)
WAHA_SESSION=default
NUMERO_ESPERADO=${NUMERO_ESPERADO}
ENCAMINHAMENTO_NUMERO=${ENCAMINHAMENTO_NUMERO}
N8N_ENCRYPTION_KEY=$(gerar)
GESTAO_URL=https://cardgraf-gestao-dev.cardgraf-sg.workers.dev
GESTAO_USUARIO=${GESTAO_USUARIO}
GESTAO_SENHA=${GESTAO_SENHA}
SIMULACAO=true
LIMITE_POR_EXECUCAO=15
INTERVALO_MIN_SEGUNDOS=60
INTERVALO_MAX_SEGUNDOS=120
ADICIONAR_OPCAO_SAIR=true
PERMITIR_FORA_HORARIO=false
PAINEL_USUARIO=admin
PAINEL_SENHA_HASH=${PAINEL_SENHA_HASH}
PAINEL_TOKEN=$(gerar)
PAINEL_URL=http://painel-api:8080
PAINEL_COOKIE_SECURE=false
BANCO_SENHA=$(gerar)
BACKUP_RETENCAO_DIAS=14
BACKUP_CHAVE_ARQUIVO=
BACKUP_DESTINO_RCLONE=
BACKUP_DESTINO_SCP=
EOF
chmod 600 .env
mkdir -p waha-sessions waha-media

echo "Subindo WAHA, n8n, painel-web, painel-api e o banco PostgreSQL (primeira vez baixa as imagens, demora um pouco)..."
docker compose up -d

echo -n "Esperando o n8n responder"
for _ in $(seq 1 60); do
  if curl -fs http://127.0.0.1:5678/healthz >/dev/null 2>&1; then echo " — respondeu."; break; fi
  echo -n "."; sleep 2
done

cat <<'FIM'

Pronto. WAHA, n8n, painel-web, painel-api e o banco PostgreSQL estão rodando SÓ dentro da VPS (nada aberto na internet).
Próximos passos estão no README.md:
  1. Do notebook, abrir o túnel SSH e acessar os painéis como se fossem locais.
  2. Criar a sessão "default" no WAHA e ler o QR Code com o numero escolhido.
  3. Importar o workflow, rodar SIMULAÇÃO, depois teste com 1.
  4. Depois de conectar o WhatsApp, rodar ./configurar-webhook-waha.sh
     para a resposta automática receber as mensagens (nasce desligada;
     ligue no interruptor do painel quando quiser).
  5. Ligar o interruptor Active do workflow e comandar modo/agendamento
     pelo painel (túnel SSH para a porta 8080, ou Tailscale — docs/PAINEL.md).
  6. Rodar ./instalar-backup-automatico.sh (backup diário criptografado;
     guarde a chave fora da VPS) e ./testar-restauracao.sh.
FIM
