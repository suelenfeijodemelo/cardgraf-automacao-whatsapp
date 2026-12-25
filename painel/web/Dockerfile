# CardGraf SG — imagem do painel-web (só a tela estática + proxy /api).
# Contexto de build é a pasta painel/ (ver vps/compose.yaml).
# Sem segredo nenhum nesta imagem: quem decide e confere é o painel-api.
FROM nginx:1.27.3-alpine
# chmod a+rX: arquivo vindo de zip com permissão restrita já quebrou o
# painel uma vez (EACCES em 20/12/2026) — a imagem garante a leitura.
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY web/index.html web/style.css \
     web/favicon.svg web/favicon-16.png web/favicon-32.png \
     /usr/share/nginx/html/
COPY web/js /usr/share/nginx/html/js
RUN chmod -R a+rX /usr/share/nginx/html /etc/nginx/conf.d
EXPOSE 80
