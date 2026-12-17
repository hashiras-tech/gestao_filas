# Contexto de build = raiz do repositório (usa api/src/core/validacao.ts). DGX Spark é arm64: imagens oficiais servem.
FROM node:22-bookworm-slim AS build
WORKDIR /app/extrator
COPY extrator/package.json extrator/package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY api/src/core/validacao.ts /app/api/src/core/validacao.ts
COPY extrator/ ./
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/extrator/package.json ./
COPY --from=build /app/extrator/node_modules ./node_modules
COPY --from=build /app/extrator/dist ./dist
USER node
CMD ["node", "dist/main.js"]
