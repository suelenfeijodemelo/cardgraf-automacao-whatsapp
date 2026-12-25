#!/usr/bin/env bash
# Instala/sobe WAHA + n8n no notebook. Rodar de dentro desta pasta:
#   chmod +x instalar.sh && ./instalar.sh
# Segredos nascem aqui, ficam só no .env (chmod 600) e não são exibidos.
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v docker >/dev/null 2>&1; then
  echo "==> Docker não encontrado. Instalando (pede sua senha do notebook)..."
  sudo apt-get update -y
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io docker-compose-v2 openssl curl ca-certificates
  sudo systemctl enable --now docker
  sudo usermod -aG docker "$USER" || true
  echo "Se o docker reclamar de permissão depois, saia e entre de novo no Mint (ou reinicie) e rode ./instalar.sh outra vez."
fi

# Imagem do WAHA conforme o processador do notebook. x86_64: versão
# fixa no formato real das tags do WAHA, latest-AAAA.M.D (data pura
# não existe — erro real de 21/12/2026). ARM: variante arm do WAHA
# (sem pinagem conferida; conferir a tag no registro antes de travar).
if [ "$(uname -m)" = "aarch64" ] || [ "$(uname -m)" = "arm64" ]; then WAHA_IMAGE="devlikeapro/waha:arm"; else WAHA_IMAGE="devlikeapro/waha:latest-2026.11.1"; fi

if [ ! -f .env ]; then
  echo "==> Criando .env (segredos gerados aqui, sem exibir)"
  read -r -p "Numero de WhatsApp da automacao (DDD+numero, so digitos, ex. 81999998888): " NUMERO_BR
  NUMERO_ESPERADO="55${NUMERO_BR//[^0-9]/}"
  read -r -p "Usuário do sistema de gestão (o que você usa para entrar): " GESTAO_USUARIO
  read -r -s -p "Senha do sistema de gestão (não aparece ao digitar): " GESTAO_SENHA; echo
  umask 077
  {
    echo "WAHA_IMAGE=$WAHA_IMAGE"
    echo "WAHA_API_KEY=$(openssl rand -hex 24)"
    echo "WAHA_DASHBOARD_USERNAME=admin"
    echo "WAHA_DASHBOARD_PASSWORD=$(openssl rand -hex 12)"
    echo "WHATSAPP_SWAGGER_USERNAME=admin"
    echo "WHATSAPP_SWAGGER_PASSWORD=$(openssl rand -hex 12)"
    echo "WAHA_SESSION=default"
    echo "NUMERO_ESPERADO=$NUMERO_ESPERADO"
    echo "N8N_ENCRYPTION_KEY=$(openssl rand -hex 32)"
    echo "GESTAO_URL=https://cardgraf-gestao-dev.cardgraf-sg.workers.dev"
    echo "GESTAO_USUARIO=$GESTAO_USUARIO"
    echo "GESTAO_SENHA=$GESTAO_SENHA"
    echo "SIMULACAO=true"
    echo "LIMITE_POR_EXECUCAO=15"
    echo "INTERVALO_MIN_SEGUNDOS=60"
    echo "INTERVALO_MAX_SEGUNDOS=120"
    echo "ADICIONAR_OPCAO_SAIR=true"
    echo "PERMITIR_FORA_HORARIO=false"
  } > .env
  chmod 600 .env
else
  echo "==> .env já existe: mantendo segredos e ajustes atuais."
fi

mkdir -p waha-sessions waha-media
echo "==> Baixando imagens e subindo WAHA + n8n (pode demorar na 1ª vez)"
docker compose pull
docker compose up -d
sleep 5
docker compose ps
curl -s -o /dev/null -w "WAHA  http://localhost:3000 -> %{http_code}\n" http://127.0.0.1:3000/ || true
curl -s -o /dev/null -w "n8n   http://localhost:5678 -> %{http_code}\n" http://127.0.0.1:5678/healthz || true
echo
echo "Próximos passos no README.md:"
echo "  1) WAHA: http://localhost:3000/dashboard (usuário/senha estão no .env)"
echo "  2) n8n:  http://localhost:5678 (crie sua conta na 1ª abertura e importe o workflow)"
