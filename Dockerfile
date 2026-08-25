# Dockerfile de desarrollo: hot-reload vía `npm run start:dev`.
# Para producción usar `Dockerfile.prod` (build multi-stage) junto a
# `docker-compose.prod.yml` — no este archivo.
FROM node:20-alpine

WORKDIR /usr/src/app

# Instalamos dependencias primero para aprovechar la cache de capas de Docker.
COPY package*.json ./
RUN npm install

# El código fuente se monta como volumen en docker-compose (hot-reload);
# esta copia solo asegura que la imagen sea usable de forma standalone.
COPY . .

EXPOSE 3000

CMD ["npm", "run", "start:dev"]
