# syntax=docker/dockerfile:1.7
# Build context: raiz do repositório (precisa de db/migrations).
FROM node:22-alpine AS deps
WORKDIR /app
COPY backend/package.json backend/package-lock.json* ./
RUN --mount=type=cache,target=/root/.npm npm ci

# Imagem de desenvolvimento/testes (código montado por volume no compose)
FROM deps AS dev
ENV MIGRATIONS_DIR=/migrations
COPY db/migrations /migrations
CMD ["npm", "run", "start:dev"]

FROM deps AS build
COPY backend/ ./
RUN npm run build && npm prune --omit=dev

# Runtime enxuto, sem shell de build, usuário não-root (pronto para EKS)
FROM node:22-alpine AS runtime
ENV NODE_ENV=production MIGRATIONS_DIR=/app/migrations PORT=3000
WORKDIR /app
RUN apk add --no-cache tini
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./
COPY --chown=node:node db/migrations ./migrations
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/api/saude || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/main.js"]
