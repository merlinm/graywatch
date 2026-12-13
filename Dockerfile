# Graywatch: the server, serving the built client. For local testing (see README).
FROM node:22-slim

RUN corepack enable
WORKDIR /app

# Dependencies first, so code changes reuse this layer.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/engine/package.json packages/engine/
COPY packages/server/package.json packages/server/
COPY packages/client/package.json packages/client/
RUN pnpm install --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages packages
# The built-in campaigns (lore and scene lists), added to a campaign from its page.
COPY content content
RUN pnpm --filter @graywatch/client build

ENV PORT=8080 \
    GRAYWATCH_STATIC_DIR=/app/packages/client/dist \
    NODE_ENV=production
EXPOSE 8080
USER node
WORKDIR /app/packages/server
CMD ["/app/node_modules/.bin/tsx", "src/main.ts"]
