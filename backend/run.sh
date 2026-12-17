#!/bin/sh
# Atalho: roda um comando npm/npx dentro do container Node (a máquina não precisa de Node instalado).
# Uso: ./run.sh npx tsc --noEmit   |   ./run.sh npm test
cd "$(dirname "$0")"
exec docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_update_notifier=false \
  --network gestao_filas_default -e TEST_ADMIN_URL="${TEST_ADMIN_URL:-postgres://sus:sus@db:5432/postgres}" \
  -e MIGRATIONS_DIR=/migrations -v "$PWD":/app -v "$PWD/../db/migrations":/migrations:ro -w /app node:22-alpine "$@"
