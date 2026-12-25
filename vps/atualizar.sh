#!/usr/bin/env bash
# CardGraf SG — atualiza a VPS já instalada (fase 1: painel-web +
# painel-api separados, auditoria, 2FA, saúde, anexos em arquivo).
#
# Sem derrubar WAHA nem n8n: a sessão do WhatsApp continua conectada e
# o workflow não é recriado. O que este script faz, em ordem:
#   1. Se o .env ainda não tem BANCO_SENHA, gera e guarda (backup 600
#      do .env anterior).
#   2. Guarda a referência da versão anterior (rollback) — antes de
#      reconstruir qualquer imagem, para a tag "anterior" apontar
#      para a imagem que está rodando de verdade.
#   3. PRÉ-VOO, antes de parar/remover qualquer coisa: resolve as
#      imagens do compose (docker compose config), confere/baixa as
#      imagens externas (waha, n8n, banco) e constrói painel-api e
#      painel-web. Se alguma imagem não existir (tag errada — erro
#      real de 21/12/2026: devlikeapro/waha:2025.10.4 não existe) ou
#      o build falhar, PARA aqui nomeando a imagem e a correção, com
#      tudo que funciona ainda de pé.
#   4. Sobe o banco (se preciso), espera ficar saudável e faz BACKUP
#      antes de atualizar (banco + anexos). Se o backup falhar, a
#      atualização PARA — use --sem-backup só se souber o que faz.
#   5. Sobe só painel-api e painel-web; remove o container antigo
#      cardgraf-painel (pré-fase-1), se existir — só agora, com o
#      pré-voo verde.
#   6. Espera a tela responder em 127.0.0.1:8080 (raiz "/" E
#      /healthz) e mostra o resumo.
# Webhook/workflow antigos apontando para http://painel:8080 continuam
# funcionando pelo apelido de rede; para deixar explícito, rode depois
# ./configurar-webhook-waha.sh (aponta para painel-api; pode reiniciar
# a sessão do WAHA, então faça fora do horário de envio).
# Rodar de novo é seguro (idempotente).
set -euo pipefail
cd "$(dirname "$0")"

SEM_BACKUP=false
[ "${1:-}" = "--sem-backup" ] && SEM_BACKUP=true

if [ ! -f .env ]; then
  echo "Não achei o .env nesta pasta. Rode na pasta vps/ da instalação." >&2
  exit 1
fi

if grep -q '^BANCO_SENHA=.' .env; then
  echo "BANCO_SENHA já existe no .env — mantendo a atual."
else
  backup=".env.antes-banco-$(date +%Y%m%d-%H%M%S)"
  cp .env "$backup"
  chmod 600 "$backup"
  senha="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  printf '\nBANCO_SENHA=%s\n' "$senha" >> .env
  chmod 600 .env
  unset senha
  echo "Senha do banco gerada e guardada só no .env (backup anterior em $backup)."
fi

# PAINEL_URL antigo no .env não manda mais: o compose fixa
# http://painel-api:8080 para o n8n. Atualiza a linha só p/ não confundir.
if grep -q '^PAINEL_URL=http://painel:8080' .env; then
  sed -i 's#^PAINEL_URL=http://painel:8080#PAINEL_URL=http://painel-api:8080#' .env
  chmod 600 .env
  echo "PAINEL_URL atualizado para http://painel-api:8080 no .env."
fi

# Referência da versão anterior p/ rollback (fase 1): imagens atuais
# dos containers + tags de segurança das imagens do painel. ANTES do
# pré-voo/build: reconstruir sobrescreve a tag do painel, e a tag
# "anterior" precisa apontar para a imagem que roda hoje. Sem segredo
# nenhum neste arquivo; fica só na VPS (.gitignore).
echo "Guardando referência da versão anterior (.versao-anterior)..."
{
  echo "# Gerado por atualizar.sh em $(date -Is) — usado por rollback.sh"
  for c in cardgraf-waha cardgraf-n8n cardgraf-banco \
           cardgraf-painel-api cardgraf-painel-web cardgraf-painel; do
    if docker container inspect "$c" >/dev/null 2>&1; then
      echo "${c}=$(docker inspect -f '{{.Config.Image}} {{.Image}}' "$c")"
    fi
  done
} > .versao-anterior
chmod 600 .versao-anterior
carimbo_rollback="$(date +%Y%m%d-%H%M%S)"
for servico in painel-api painel-web; do
  imagem_atual="$(docker compose images -q "$servico" 2>/dev/null | head -n1 || true)"
  if [ -n "$imagem_atual" ]; then
    docker tag "$imagem_atual" "cardgraf-${servico}:anterior-${carimbo_rollback}" || true
    echo "cardgraf-${servico}-tag=cardgraf-${servico}:anterior-${carimbo_rollback}" >> .versao-anterior
  fi
done
echo "Rollback, se precisar: ./rollback.sh (ver docs/OPERACAO.md)."

# --- Pré-voo: validar TUDO antes de parar/remover qualquer coisa ---
# Erro real de 21/12/2026: a tag fixada devlikeapro/waha:2025.10.4 não
# existia; o script removeu o painel antigo e só então a subida do
# painel-api (que depende do waha) tentou baixar a imagem e falhou,
# deixando a VPS sem painel. Agora imagem inexistente ou build
# quebrado para aqui, com o que funciona ainda de pé.
echo "Pré-voo: conferindo as imagens antes de parar qualquer coisa..."

if ! docker compose config >/dev/null; then
  echo "PRÉ-VOO FALHOU: o docker compose não conseguiu resolver o" >&2
  echo "compose.yaml com o .env atual (veja o erro acima). Nada foi" >&2
  echo "parado nem removido. Corrija o .env/compose e rode de novo." >&2
  exit 1
fi

# Confere a imagem externa de um serviço: já estando na máquina, não
# baixa de novo (sem upgrade surpresa de quem roda outra versão, nem
# dependência de rede); faltando, baixa agora — se a tag não existir,
# para nomeando a imagem e a correção.
conferir_imagem_externa() {
  local servico="$1" variavel="$2" container="$3"
  local imagem
  imagem="$(docker compose config "$servico" 2>/dev/null \
    | sed -n 's/^[[:space:]]*image:[[:space:]]*//p' \
    | head -n 1 | tr -d "\"' ")"
  if [ -z "$imagem" ]; then
    echo "PRÉ-VOO FALHOU: não achei a imagem do serviço $servico no" >&2
    echo "compose resolvido. Nada foi parado nem removido." >&2
    echo "Confira $variavel no .env e rode ./atualizar.sh de novo." >&2
    exit 1
  fi
  if docker image inspect "$imagem" >/dev/null 2>&1; then
    echo "  $servico: $imagem já está na máquina (sem baixar de novo)."
    return 0
  fi
  echo "  $servico: baixando $imagem..."
  if ! docker pull "$imagem"; then
    echo "PRÉ-VOO FALHOU: a imagem $imagem (serviço $servico) não" >&2
    echo "baixou — a tag provavelmente não existe no registro." >&2
    echo "Nada foi parado nem removido; o que funciona continua de pé." >&2
    echo "Correção: trave $variavel no .env na versão que já roda:" >&2
    echo "  docker inspect $container --format '{{.Config.Image}}'" >&2
    echo "  # e no .env: $variavel=<imagem que o comando acima mostrar>" >&2
    echo "(ou uma tag real conferida no registro). Depois rode" >&2
    echo "./atualizar.sh de novo." >&2
    exit 1
  fi
}

conferir_imagem_externa waha WAHA_IMAGE cardgraf-waha
conferir_imagem_externa n8n N8N_IMAGE cardgraf-n8n
conferir_imagem_externa banco POSTGRES_IMAGE cardgraf-banco

echo "Pré-voo: construindo painel-api e painel-web (WAHA e n8n não são tocados)..."
if ! docker compose build painel-api painel-web; then
  echo "PRÉ-VOO FALHOU: a construção do painel-api/painel-web quebrou" >&2
  echo "(veja o erro acima — ex.: imagem-base do Dockerfile com tag" >&2
  echo "inexistente). Nada foi parado nem removido; o painel atual" >&2
  echo "continua no ar. Corrija e rode ./atualizar.sh de novo." >&2
  exit 1
fi
echo "Pré-voo ok: imagens conferidas e painel construído."

echo "Subindo o PostgreSQL (serviço banco)..."
docker compose up -d banco

echo -n "Esperando o banco ficar saudável"
estado="desconhecido"
for _ in $(seq 1 30); do
  estado="$(docker inspect -f '{{.State.Health.Status}}' cardgraf-banco 2>/dev/null || echo desconhecido)"
  if [ "$estado" = "healthy" ]; then echo " — saudável."; break; fi
  echo -n "."
  sleep 2
done
if [ "$estado" != "healthy" ]; then
  echo
  echo "O banco não ficou saudável a tempo. Veja: docker compose logs banco" >&2
  exit 1
fi

if [ "$SEM_BACKUP" = true ]; then
  echo "AVISO: --sem-backup — atualizando sem cópia de segurança."
else
  echo "Backup antes da atualização (banco + anexos)..."
  if ! ./backup.sh --antes-atualizacao; then
    echo "O backup falhou e a atualização foi interrompida (nada foi" >&2
    echo "parado nem removido; o painel atual continua no ar). Corrija" >&2
    echo "o backup ou rode ./atualizar.sh --sem-backup sabendo o risco." >&2
    exit 1
  fi
fi

# Container único antigo (pré-fase-1): para e remove para liberar a
# porta 8080 para o painel-web. Volume e banco são os mesmos. Só
# aqui, depois do pré-voo e do backup — nunca antes de validar.
if docker container inspect cardgraf-painel >/dev/null 2>&1; then
  echo "Removendo o container antigo cardgraf-painel (dados ficam no banco/volume)..."
  docker stop cardgraf-painel >/dev/null || true
  docker rm cardgraf-painel >/dev/null || true
fi

docker compose up -d painel-api painel-web

# Raiz "/" E /healthz: só o /healthz já passou com a tela em 404
# (nginx sem $uri/ no try_files, 21/12/2026) — a conferência tem que
# pedir a página que ela abre no navegador.
echo -n "Esperando a tela responder em 127.0.0.1:8080 (raiz e /healthz)"
respondeu=false
for _ in $(seq 1 30); do
  if curl -fs http://127.0.0.1:8080/healthz >/dev/null 2>&1 \
     && curl -fs http://127.0.0.1:8080/ >/dev/null 2>&1; then
    echo " — respondeu."
    respondeu=true
    break
  fi
  echo -n "."
  sleep 2
done
if [ "$respondeu" != true ]; then
  echo
  echo "A tela não respondeu a tempo (raiz ou /healthz). Veja:" >&2
  echo "  docker compose ps" >&2
  echo "  docker compose logs --tail=50 painel-api painel-web" >&2
  echo "  curl -i http://127.0.0.1:8080/" >&2
  exit 1
fi

cat <<'FIM'

Pronto. Painel atualizado: tela no painel-web, regras no painel-api,
banco/WAHA/n8n independentes e sessão do WhatsApp preservada.
Confira:
  docker compose ps
  docker compose logs --tail=30 painel-api
E abra o painel (túnel SSH ou link público) para confirmar: aba Início
com Saúde dos serviços, aba Histórico com Auditoria recente e, se
quiser, ativar o 2FA no cartão Segurança.
Passos seguintes recomendados:
  ./instalar-backup-automatico.sh   # backup diário criptografado
  ./testar-restauracao.sh           # prova que o backup restaura
  ./configurar-webhook-waha.sh      # webhook explícito p/ painel-api
Reimporte o workflow vps/workflow-cardgraf-prospeccao-vps.json no n8n
(fila/limite global) e confira docs/FASE-0-CHECKLIST.md passo a passo.
                                    # (fora do horário de envio)
FIM
