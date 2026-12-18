#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

TMP_DIR="$(mktemp -d)"
CONFIG="$ROOT/.wrangler-validation.toml"
PID=""

cleanup() {
  if [[ -n "$PID" ]]; then
    kill "$PID" 2>/dev/null || true
    wait "$PID" 2>/dev/null || true
  fi
  rm -f "$CONFIG"
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

cat > "$CONFIG" <<'TOML'
name = "hpjrm-d1-validation"
main = "worker/src/index.js"
compatibility_date = "2026-12-18"

[vars]
APP_MODE = "staging"

[[d1_databases]]
binding = "DB"
database_name = "hpjrm-validation"
database_id = "00000000-0000-0000-0000-000000000001"
TOML

WRANGLER=(npx --yes wrangler@4.176.0)
PERSIST="$TMP_DIR/d1-state"

echo "==> Inicializando esquema base en D1 local (Miniflare)"
"${WRANGLER[@]}" d1 execute hpjrm-validation --local --persist-to "$PERSIST" --config "$CONFIG" --file database/schema.sql

echo "==> Aplicando secuencialmente las migraciones disponibles"
for migration in database/migrations/*.sql; do
  echo "    $migration"
  cat "$migration" >> "$TMP_DIR/all-migrations.sql"
  printf '\\n' >> "$TMP_DIR/all-migrations.sql"
done
"${WRANGLER[@]}" d1 execute hpjrm-validation --local --persist-to "$PERSIST" --config "$CONFIG" --file "$TMP_DIR/all-migrations.sql"

echo "==> Iniciando el Worker real contra D1 local"
"${WRANGLER[@]}" dev --local --persist-to "$PERSIST" --config "$CONFIG" --ip 127.0.0.1 --port 8787 > "$TMP_DIR/wrangler.log" 2>&1 &
PID=$!

ready=0
for _ in $(seq 1 40); do
  if curl --silent --fail http://127.0.0.1:8787/api/health > "$TMP_DIR/health.json"; then
    ready=1
    break
  fi
  sleep 1
done
if [[ "$ready" != "1" ]]; then
  cat "$TMP_DIR/wrangler.log"
  echo "Worker local no respondió al endpoint de salud" >&2
  exit 1
fi

echo "==> Verificando respuesta del Worker y estado seguro de reservas"
node --input-type=module <<'NODE'
const healthResponse = await fetch("http://127.0.0.1:8787/api/health");
if (!healthResponse.ok) throw new Error(`Health HTTP ${healthResponse.status}`);
const health = await healthResponse.json();
if (health.status !== "ok") throw new Error("Worker health status is not ok");
if (health.booking_enabled !== false) throw new Error("Public booking must remain disabled in local validation");
if (health.mode !== "staging") throw new Error("Worker did not load the staging configuration");

const servicesResponse = await fetch("http://127.0.0.1:8787/api/services");
if (!servicesResponse.ok) throw new Error(`Services HTTP ${servicesResponse.status}`);
const services = await servicesResponse.json();
if (!Array.isArray(services)) throw new Error("Services endpoint did not return an array");

const protectedResponse = await fetch("http://127.0.0.1:8787/api/admin/operational/uncertain-deliveries");
if (protectedResponse.status !== 404) throw new Error(`Expected reconciliation route to remain disabled by default (404), got ${protectedResponse.status}`);

console.log(JSON.stringify({
  worker: "ok",
  mode: health.mode,
  public_booking_enabled: health.booking_enabled,
  services_endpoint: "ok",
  reconciliation_route_default_off: protectedResponse.status
}, null, 2));
NODE

echo "D1 local + Worker runtime smoke validation passed."
