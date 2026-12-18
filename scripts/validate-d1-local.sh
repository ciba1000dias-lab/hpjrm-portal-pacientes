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
OPERATIONAL_INGEST_SECRET = "local-validation-only-secret-00000000000000000000000000000000"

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
  printf '\n' >> "$TMP_DIR/all-migrations.sql"
done
"${WRANGLER[@]}" d1 execute hpjrm-validation --local --persist-to "$PERSIST" --config "$CONFIG" --file "$TMP_DIR/all-migrations.sql"

echo "==> Creando remitente sintético verificado en D1 local"
cat > "$TMP_DIR/seed.sql" <<'SQL'
INSERT OR REPLACE INTO operational_authorized_senders
  (sender_email, display_name, role, service_scope_json, permissions_json,
   verification_status, verified_at, active)
VALUES
  ('ci-relay@example.org', 'CI relay synthetic sender', 'master', '[]',
   '["read","close_service"]', 'verified', CURRENT_TIMESTAMP, 1);
INSERT OR REPLACE INTO service_catalog
  (id, name, category, active, reference_time, schedule_mode,
   public_description, family_instructions, preparation_status, sort_order)
VALUES
  ('ci-service', 'Servicio sintético de validación', 'consulta', 1, '08:00',
   'date_only', 'Servicio ficticio de pruebas CI', 'No acudir; prueba automatizada.',
   'not_required', 999);
SQL
"${WRANGLER[@]}" d1 execute hpjrm-validation --local --persist-to "$PERSIST" --config "$CONFIG" --file "$TMP_DIR/seed.sql"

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

const ingestUrl = "http://127.0.0.1:8787/api/operational/inbox";
const ingestSecret = "local-validation-only-secret-00000000000000000000000000000000";
const service = services[0];
if (!service || !service.id || !service.name) throw new Error("No active service available for synthetic operational test");
const message = {
  message_id: "ci-relay-message-0001",
  thread_id: "ci-relay-thread-0001",
  sender: "CI Relay <ci-relay@example.org>",
  received_at: new Date().toISOString(),
  subject: "Suspender agenda de prueba",
  body: `Suspender la agenda de ${service.name} hasta nuevo aviso`,
  authentication_results: "mx.google.com; dmarc=pass header.from=example.org; spf=pass; dkim=pass"
};
const unauthorized = await fetch(ingestUrl, {
  method: "POST",
  headers: { "content-type": "application/json", "x-hpjrm-operational-secret": "wrong-secret" },
  body: JSON.stringify(message)
});
if (unauthorized.status !== 401) throw new Error(`Expected invalid relay secret to return 401, got ${unauthorized.status}`);

const acceptedResponse = await fetch(ingestUrl, {
  method: "POST",
  headers: { "content-type": "application/json", "x-hpjrm-operational-secret": ingestSecret },
  body: JSON.stringify(message)
});
if (acceptedResponse.status !== 202) throw new Error(`Expected synthetic operational message to return 202, got ${acceptedResponse.status}`);
const accepted = await acceptedResponse.json();
if (accepted.accepted !== true || accepted.status !== "simulated" ||
    accepted.sender_authorized !== true || accepted.action_recorded !== true) {
  throw new Error("Synthetic authorized message did not produce the expected simulated action");
}

const duplicateResponse = await fetch(ingestUrl, {
  method: "POST",
  headers: { "content-type": "application/json", "x-hpjrm-operational-secret": ingestSecret },
  body: JSON.stringify(message)
});
const duplicate = await duplicateResponse.json();
if (duplicateResponse.status !== 202 || duplicate.duplicate !== true) {
  throw new Error("Repeated Gmail message was not safely recognized as duplicate");
}

const unknownSenderMessage = {
  ...message,
  message_id: "ci-relay-message-0002",
  sender: "Unknown Sender <unknown@example.org>"
};
const unknownSenderResponse = await fetch(ingestUrl, {
  method: "POST",
  headers: { "content-type": "application/json", "x-hpjrm-operational-secret": ingestSecret },
  body: JSON.stringify(unknownSenderMessage)
});
const unknownSender = await unknownSenderResponse.json();
if (unknownSenderResponse.status !== 202 || unknownSender.sender_authorized !== false ||
    unknownSender.status !== "unauthorized" || unknownSender.action_recorded !== false) {
  throw new Error("Unknown sender was not rejected without creating an action");
}

console.log(JSON.stringify({
  worker: "ok",
  mode: health.mode,
  public_booking_enabled: health.booking_enabled,
  services_endpoint: "ok",
  reconciliation_route_default_off: protectedResponse.status,
  invalid_relay_secret: unauthorized.status,
  synthetic_authorized_instruction: accepted.status,
  duplicate_message: duplicate.duplicate,
  unknown_sender_status: unknownSender.status,
  unknown_sender_action_recorded: unknownSender.action_recorded
}, null, 2));
NODE

echo "D1 local + Worker runtime smoke validation passed."
