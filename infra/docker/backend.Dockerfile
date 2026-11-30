# syntax=docker/dockerfile:1
# Image of the api (also used by the `migrate` step) and of the workers:
#   docker build -f infra/docker/backend.Dockerfile --build-arg APP=api .
# APP is the folder under apps/ and the name of the @app/<APP> package.

FROM node:24.22.3-alpine AS base
# Same version as `packageManager` in package.json.
RUN npm install --global pnpm@12.9.1
WORKDIR /repo

# Downloads every locked dependency into the store. This layer is only rebuilt
# when the lockfile or the workspace settings change.
FROM base AS fetch
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch

FROM fetch AS build
ARG APP
RUN test -n "$APP" || { echo 'Build argument APP is required (api or workers)' >&2; exit 1; }
COPY package.json tsconfig.base.json tsconfig.package.json ./
COPY packages ./packages
COPY apps/${APP} ./apps/${APP}
RUN pnpm install --offline --frozen-lockfile --filter "@app/${APP}..."
# The trailing dots build the shared packages before the app.
RUN pnpm --filter "@app/${APP}..." run build
# Production dependencies plus the files listed in each package's "files".
RUN pnpm --filter "@app/${APP}" deploy --prod /out

FROM node:24.22.3-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
# Owned by root, so read-only for the process, which runs as `node`.
COPY --from=build /out ./
USER node
# Without pnpm or a shell in between, Node receives SIGTERM.
CMD ["node", "--enable-source-maps", "dist/main.js"]
