FROM node:24-alpine
WORKDIR /app
COPY server server
COPY operator operator
COPY web/live.html web/live.js web/
USER 1000:1000
ENV BIND=0.0.0.0
EXPOSE 8080
CMD ["node","server/main.mjs"]
