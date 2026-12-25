# CardGraf SG — imagem do painel-api (regras, integrações e banco).
# Contexto de build é a pasta painel/ (ver vps/compose.yaml).
# A tela NÃO entra nesta imagem: quem serve os estáticos é o
# container painel-web (nginx, painel/web/Dockerfile), que faz proxy
# de /api para cá. PAINEL_SERVIR_ESTATICO=false deixa isso explícito.
FROM node:22.14-alpine
WORKDIR /app
# --chown + chmod: o painel roda como usuário "node" e precisa ler os
# arquivos mesmo se eles chegarem com permissão restrita na origem
# (ex.: zip gerado com arquivos 660 — erro real EACCES em 20/12/2026).
COPY --chown=node:node package.json package-lock.json ./
# Única dependência: driver pg do PostgreSQL (ver api/lib/repositories/banco/conexao.js).
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node api ./api
RUN chmod -R a+rX /app && mkdir -p /data/anexos && chown -R node:node /data
ENV NODE_ENV=production PORT=8080 PAINEL_DATA_DIR=/data PAINEL_SERVIR_ESTATICO=false
VOLUME ["/data"]
EXPOSE 8080
USER node
CMD ["node", "api/server.js"]
