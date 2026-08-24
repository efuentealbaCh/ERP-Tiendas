# Dockerfile de desarrollo: hot-reload vía `npm run start:dev`.
# Para producción se recomienda un build multi-stage separado (no cubierto en este bootstrap).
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
