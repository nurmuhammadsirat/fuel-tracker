FROM nginx:stable-alpine

COPY frontend/ /usr/share/nginx/html/
