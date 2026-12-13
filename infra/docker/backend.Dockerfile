# syntax=docker/dockerfile:1
# Image of the api (also used by the `migrate` step) and of the workers:
#   docker build -f infra/docker/backend.Dockerfile --build-arg APP=api .
# APP is the folder under apps/ and the name of the @app/<APP> package.

FROM oven/bun:1.4.5-alpine AS base
WORKDIR /repo

FROM base AS build
ARG APP
RUN test -n "$APP" || { echo 'Build argument APP is required (api or workers)' >&2; exit 1; }
COPY package.json bun.lock bunfig.toml tsconfig.base.json tsconfig.package.json ./
COPY packages ./packages
COPY apps/${APP} ./apps/${APP}
RUN bun install --frozen-lockfile
RUN bun run build:packages && bun run --filter "@app/${APP}" build
RUN rm -rf node_modules apps/${APP}/node_modules packages/*/node_modules \
 && bun install --frozen-lockfile --production

FROM oven/bun:1.4.5-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
ARG APP
COPY --from=build /repo/package.json ./package.json
COPY --from=build /repo/bunfig.toml ./bunfig.toml
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/apps/${APP}/package.json ./apps/${APP}/package.json
COPY --from=build /repo/apps/${APP}/node_modules ./apps/${APP}/node_modules
COPY --from=build /repo/apps/${APP}/dist ./apps/${APP}/dist
WORKDIR /app/apps/${APP}
USER bun
# Without a shell in between, Bun receives SIGTERM directly.
CMD ["bun", "--no-env-file", "dist/main.js"]
