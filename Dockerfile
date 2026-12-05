FROM nginx:alpine
COPY index.html docs.html Querkontraktionsbehinderung_Dokumentation.docx /usr/share/nginx/html/
COPY css/ /usr/share/nginx/html/css/
COPY js/ /usr/share/nginx/html/js/
COPY vendor/ /usr/share/nginx/html/vendor/
COPY assets/ /usr/share/nginx/html/assets/
EXPOSE 80
