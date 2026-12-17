#!/bin/sh
# Roda npm/npx/node dentro do container (a máquina não tem Node). Rede host: alcança backend (3100) e Ollama (11434).
cd "$(dirname "$0")"
exec docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_update_notifier=false \
  --network host -v "$PWD":/app -w /app node:22-alpine "$@"
