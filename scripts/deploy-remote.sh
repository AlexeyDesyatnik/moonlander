#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-$(pwd)}"
MOONLANDER_IMAGE="${MOONLANDER_IMAGE:?MOONLANDER_IMAGE is required}"
KEEP_BACKUPS="${KEEP_BACKUPS:-10}"

cd "${APP_DIR}"

if [[ ! -f .env ]]; then
  echo "ERROR: ${APP_DIR}/.env not found. Create it from .env.example before deploying." >&2
  exit 1
fi

LOGGED_IN=0
cleanup() {
  if [[ "${LOGGED_IN}" -eq 1 ]]; then
    docker logout ghcr.io >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

if [[ "${GHCR_TOKEN_STDIN:-0}" == "1" ]]; then
  GHCR_TOKEN="$(cat)"
fi

if [[ -n "${GHCR_TOKEN:-}" && -n "${GHCR_USER:-}" ]]; then
  echo "==> Logging into ghcr.io..."
  printf '%s' "${GHCR_TOKEN}" | docker login ghcr.io -u "${GHCR_USER}" --password-stdin
  LOGGED_IN=1
fi

export MOONLANDER_IMAGE

echo "==> Pulling image: ${MOONLANDER_IMAGE}"
docker compose pull app

if docker compose ps --status running --services | grep -qx 'app'; then
  echo "==> Creating hot SQLite backup before restart..."
  mkdir -p backups
  BACKUP_NAME="pre-deploy-$(date -u +%Y%m%d-%H%M%S).db"
  docker compose exec -T app node -e '
    const { rmSync } = require("node:fs");
    const { DatabaseSync } = require("node:sqlite");
    rmSync("/tmp/backup.db", { force: true });
    const db = new DatabaseSync("/data/moonlander.db");
    db.exec("VACUUM INTO '\''/tmp/backup.db'\''");
    db.close();
  '
  docker compose cp app:/tmp/backup.db "./backups/${BACKUP_NAME}"
  docker compose exec -T app rm -f /tmp/backup.db
  echo "    Saved ./backups/${BACKUP_NAME}"

  # Keep only the newest pre-deploy backups to prevent disk exhaustion
  mapfile -t OLD_BACKUPS < <(ls -1t backups/pre-deploy-*.db 2>/dev/null | tail -n +"$((KEEP_BACKUPS + 1))")
  if [[ "${#OLD_BACKUPS[@]}" -gt 0 ]]; then
    rm -f -- "${OLD_BACKUPS[@]}"
    echo "    Pruned ${#OLD_BACKUPS[@]} old pre-deploy backup(s)"
  fi
else
  echo "==> App container is not running yet; skipping pre-deploy backup."
fi

echo "==> Starting updated containers..."
if ! docker compose up -d --no-build --wait --wait-timeout 90; then
  echo "ERROR: Containers failed to become healthy. Recent app logs:" >&2
  docker compose logs --tail=50 app >&2 || true
  exit 1
fi

echo "==> Reloading Caddy configuration..."
if ! docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile; then
  echo "ERROR: Failed to reload Caddy configuration." >&2
  exit 1
fi

echo "==> Verifying /api/health..."
HEALTH_RESPONSE="$(docker compose exec -T app node -e '
  fetch("http://127.0.0.1:3000/api/health")
    .then(async (r) => {
      const text = await r.text();
      if (!r.ok) {
        console.error("Health check failed:", r.status, text);
        process.exit(1);
      }
      console.log(text);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
')"
echo "    Health response: ${HEALTH_RESPONSE}"

echo "==> Pruning dangling Docker images..."
docker image prune -f >/dev/null 2>&1 || true

echo "==> Deployment complete (${MOONLANDER_IMAGE})."
