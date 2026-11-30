# syntax=docker/dockerfile:1
# Web image: the standalone Nitro server (.output), without a node_modules of its own.
#   docker build -f infra/docker/web.Dockerfile \
#     --build-arg VITE_APP_URL=https://localhost .

FROM node:24.22.3-alpine AS base
# Same version as `packageManager` in package.json.
RUN npm install --global pnpm@12.9.1
WORKDIR /repo

FROM base AS fetch
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch

FROM fetch AS build
# Public URL of the app. It ends up in the JavaScript sent to the browser: it is
# not a secret, and changing it needs a new image.
ARG VITE_APP_URL
RUN test -n "$VITE_APP_URL" || { echo 'Build argument VITE_APP_URL is required' >&2; exit 1; }
COPY package.json tsconfig.base.json tsconfig.package.json ./
COPY packages ./packages
COPY apps/web ./apps/web
RUN pnpm install --offline --frozen-lockfile --filter "@app/web..."
RUN VITE_APP_URL="$VITE_APP_URL" pnpm --filter "@app/web..." run build

FROM node:24.22.3-alpine AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build /repo/apps/web/.output ./.output
USER node
CMD ["node", ".output/server/index.mjs"]
