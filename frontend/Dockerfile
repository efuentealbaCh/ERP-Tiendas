# Dockerfile de desarrollo: hot-reload vía el dev server de Vite.
# Para producción el frontend no corre como servicio propio — se compila a
# estático y lo sirve Caddy (ver Dockerfile.caddy en la raíz del repo).
FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 5173

# --host: sin esto Vite escucha solo en localhost DENTRO del contenedor,
# inalcanzable desde el host aunque el puerto esté mapeado en compose.
CMD ["npm", "run", "dev", "--", "--host"]
