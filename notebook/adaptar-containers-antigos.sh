#!/usr/bin/env bash
# Adapta os containers ANTIGOS (waha + n8n) para a prospecção CardGraf,
# preservando os dados:
# - WAHA: não é tocado (sessão do WhatsApp continua como está).
# - n8n: o container antigo é parado e renomeado para n8n-antes-cardgraf
#   (fica guardado para voltar atrás), e um novo container "n8n" sobe com
#   o MESMO volume n8n_data (conta, workflows e credenciais intactos),
#   a mesma imagem, na rede waha_default (para enxergar o WAHA pelo nome)
#   e com as variáveis da automação num arquivo .env-cardgraf (chmod 600).
# A chave do WAHA é lida do container waha aqui no notebook e gravada só
# nesse arquivo local: nunca é exibida nem enviada para o chat.
set -euo pipefail
cd "$(dirname "$0")"

for c in n8n waha; do
  docker inspect "$c" >/dev/null 2>&1 || { echo "Container '$c' não encontrado. Nada foi feito."; exit 1; }
done
docker volume inspect n8n_data >/dev/null 2>&1 || { echo "Volume n8n_data não encontrado. Nada foi feito."; exit 1; }
docker network inspect waha_default >/dev/null 2>&1 || { echo "Rede waha_default não encontrada. Nada foi feito."; exit 1; }

IMAGEM_ID="$(docker inspect n8n --format '{{.Image}}')"
WAHA_API_KEY="$(docker inspect waha --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^WAHA_API_KEY=//p' | head -n1)"
if [ -z "$WAHA_API_KEY" ]; then echo "Não achei WAHA_API_KEY no container waha. Nada foi feito."; exit 1; fi
case "$WAHA_API_KEY" in
  sha512:*) echo "A chave do WAHA está guardada como hash (sha512:), não dá para reutilizar assim. Nada foi feito; avise a Manga."; exit 1;;
esac

echo "Este script vai:"
echo "  1) parar o n8n atual e renomear para n8n-antes-cardgraf (guardado, sem apagar)"
echo "  2) subir um novo n8n com o mesmo volume n8n_data e as variáveis da CardGraf"
echo "  3) ligar o n8n na rede waha_default e fechar a porta 5678 só para este notebook"
echo "O WAHA e a sessão do WhatsApp não são tocados."
read -r -p "Continuar? Digite SIM: " CONFIRMA
[ "$CONFIRMA" = "SIM" ] || { echo "Cancelado, nada foi feito."; exit 0; }

read -r -p "Numero de WhatsApp da automacao (DDD+numero, so digitos, ex. 81999998888): " NUMERO_BR
NUMERO_ESPERADO="55${NUMERO_BR//[^0-9]/}"
read -r -p "Usuário do sistema de gestão: " GESTAO_USUARIO
read -r -s -p "Senha do sistema de gestão (não aparece ao digitar): " GESTAO_SENHA; echo

umask 077
{
  echo "TZ=America/Recife"
  echo "GENERIC_TIMEZONE=America/Recife"
  echo "N8N_BLOCK_ENV_ACCESS_IN_NODE=false"
  echo "N8N_SECURE_COOKIE=false"
  echo "GESTAO_URL=https://cardgraf-gestao-dev.cardgraf-sg.workers.dev"
  echo "GESTAO_USUARIO=$GESTAO_USUARIO"
  echo "GESTAO_SENHA=$GESTAO_SENHA"
  echo "WAHA_URL=http://waha:3000"
  echo "WAHA_API_KEY=$WAHA_API_KEY"
  echo "WAHA_SESSION=default"
  echo "NUMERO_ESPERADO=$NUMERO_ESPERADO"
  echo "SIMULACAO=true"
  echo "LIMITE_POR_EXECUCAO=15"
  echo "INTERVALO_MIN_SEGUNDOS=60"
  echo "INTERVALO_MAX_SEGUNDOS=120"
  echo "ADICIONAR_OPCAO_SAIR=true"
  echo "PERMITIR_FORA_HORARIO=false"
} > .env-cardgraf
chmod 600 .env-cardgraf
echo ".env-cardgraf criado (valores não exibidos)."

voltar_atras() {
  echo "Algo falhou: voltando para o n8n antigo..."
  docker stop n8n >/dev/null 2>&1 || true
  docker rm n8n >/dev/null 2>&1 || true
  docker rename n8n-antes-cardgraf n8n
  docker start n8n
  echo "n8n antigo religado como estava."
}

echo "Parando e guardando o n8n antigo..."
docker stop n8n >/dev/null
docker rename n8n n8n-antes-cardgraf

echo "Subindo o n8n adaptado (mesmo volume, mesma imagem)..."
if ! docker run -d --name n8n --restart unless-stopped \
      -p 127.0.0.1:5678:5678 \
      -v n8n_data:/home/node/.n8n \
      --env-file .env-cardgraf \
      --network waha_default \
      "$IMAGEM_ID" >/dev/null; then
  voltar_atras; exit 1
fi

echo "Esperando o n8n responder em http://localhost:5678 ..."
OK=""
for i in $(seq 1 30); do
  if curl -fsS -o /dev/null http://127.0.0.1:5678/healthz 2>/dev/null; then OK=1; break; fi
  sleep 2
done
if [ -z "$OK" ]; then
  echo "n8n não respondeu em 60s. Últimas linhas do log:"
  docker logs n8n --tail 20 || true
  voltar_atras; exit 1
fi

echo
echo "Pronto. Confira:"
docker ps --format '{{.Names}}  {{.Status}}  {{.Ports}}' | grep -E '^(n8n|waha)'
echo "Variável liberada no n8n novo: $(docker exec n8n printenv N8N_BLOCK_ENV_ACCESS_IN_NODE)"
echo
echo "Agora abra http://localhost:5678, entre no workflow da CardGraf e clique em Execute step."
echo "Para voltar atrás um dia: docker stop n8n && docker rm n8n && docker rename n8n-antes-cardgraf n8n && docker start n8n"
