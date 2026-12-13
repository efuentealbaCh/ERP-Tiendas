# syntax=docker/dockerfile:1
# Web image: the standalone Nitro server (.output), without a node_modules of its own.
#   docker build -f infra/docker/web.Dockerfile \
#     --build-arg VITE_APP_URL=https://localhost .

FROM oven/bun:1.4.5-alpine AS build
# Public URL of the app. It ends up in the JavaScript sent to the browser: it is
# not a secret, and changing it needs a new image.
ARG VITE_APP_URL
WORKDIR /repo
COPY package.json bun.lock bunfig.toml tsconfig.base.json tsconfig.package.json ./
COPY packages ./packages
COPY apps/web ./apps/web
RUN bun install --frozen-lockfile
RUN bun run build:packages && VITE_APP_URL="$VITE_APP_URL" bun run --filter @app/web build

FROM oven/bun:1.4.5-alpine AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build /repo/apps/web/.output ./.output
USER bun
CMD ["bun", "--no-env-file", ".output/server/index.mjs"]
