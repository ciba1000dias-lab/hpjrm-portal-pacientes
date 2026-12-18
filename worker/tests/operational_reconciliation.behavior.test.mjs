import test from "node:test";
import assert from "node:assert/strict";
import { listUncertainDeliveries, reconcileUncertainDelivery } from "../src/operational_reconciliation.js";

const TOKEN = "a".repeat(64);
const REASON = "Proveedor consultado y evidencia contrastada por el responsable institucional.";

function responseBody(response) { return response.json(); }

function makeDb({ username = "hpjrm", mustChange = 0, rows = {} } = {}) {
  const state = {
    rows: structuredClone(rows),
    audit: [],
    sessionUpdates: 0
  };
  const db = {
    state,
    prepare(sql) {
      let params = [];
      const stmt = {
        bind(...values) { params = values; return stmt; },
        async first() {
          if (sql.includes("FROM admin_sessions s JOIN admin_users")) {
            return { session_id: "session-1", user_id: "user-1", username, email: "hpjrmenlinea@gmail.com", must_change_password: mustChange };
          }
          if (sql.includes("expires_at > CURRENT_TIMESTAMP")) return { valid: 1, active: 1 };
          for (const [table, records] of Object.entries(state.rows)) {
            if (sql.includes("FROM " + table + " WHERE id=?")) return records.find(x => x.id === params[0]) || null;
          }
          return null;
        },
        async all() {
          for (const [table, records] of Object.entries(state.rows)) {
            if (sql.includes("FROM " + table) && sql.includes("status='uncertain'")) {
              return { results: records.filter(x => x.status === "uncertain").slice(0, 501).map(x => ({...x})) };
            }
          }
          return { results: [] };
        },
        async run() {
          if (sql.includes("UPDATE admin_sessions SET last_seen_at")) {
            state.sessionUpdates++;
            return { meta: { changes: 1 } };
          }
          const table = Object.keys(state.rows).find(name => sql.includes("UPDATE " + name) && (sql.includes("SET status='sent'") || sql.includes("SET status='queued'")));
          if (table) {
            const nextStatus = sql.includes("SET status='sent'") ? "sent" : "queued";
            const id = params[1];
            const row = state.rows[table]?.find(x => x.id === id && x.status === "uncertain");
            if (!row) return { meta: { changes: 0 } };
            if (nextStatus === "queued" && (row.admin_retry_count !== 0 || row.attempt_count >= 4)) return { meta: { changes: 0 } };
            row.status = nextStatus;
            row.last_error_code = params[0];
            if (nextStatus === "queued") {
              row.admin_retry_count = 1;
              row.scheduled_at = "now";
            } else {
              row.sent_at = "now";
            }
            return { meta: { changes: 1 } };
          }
          if (sql.includes("INSERT INTO operational_audit")) {
            const id = params[0];
            const event = sql.match(/'((?:delivery_[a-z_]+))'/)?.[1] || "audit";
            if (sql.includes("WHERE EXISTS")) {
              const outboxId = params[sql.includes("delivery_uncertainty_kept") ? 3 : 4];
              const requiredStatus = sql.includes("delivery_uncertainty_kept") ? "uncertain" : params[5];
              const requiredMarker = sql.includes("delivery_uncertainty_kept") ? null : params[6];
              const row = Object.values(state.rows).flat().find(x => x.id === outboxId);
              if (!row || row.status !== requiredStatus || (requiredMarker && row.last_error_code !== requiredMarker)) return { meta: { changes: 0 } };
            }
            state.audit.push({ actor_type: sql.includes("'master'") ? "master" : "system", id, actor_ref: params[1], event, details: params[2] });
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 1 } };
        }
      };
      return stmt;
    },
    async batch(statements) {
      const results = [];
      for (const stmt of statements) results.push(await stmt.run());
      return results;
    }
  };
  return db;
}

function makeEnv(db, enabled = true) {
  return { DB: db, OPERATIONAL_RECONCILIATION_ENABLED: enabled ? "true" : "false" };
}

function makeRequest(body) {
  return new Request("https://example.test/api/admin/operational/deliveries/operational_mail/mail-000001/reconcile", {
    method: "POST",
    headers: { authorization: "Bearer " + TOKEN, "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

function seededRows(status = "uncertain", retryCount = 0, attempts = 1) {
  return {
    operational_mail_outbox: [{ id: "mail-000001", status, attempt_count: attempts, admin_retry_count: retryCount, scheduled_at: "2026-12-18", created_at: "2026-12-17", sent_at: null, last_error_code: "DELIVERY_OUTCOME_UNKNOWN", recipient_email: "private@example.org", text_body: "private" }],
    reschedule_offer_outbox: [],
    operational_digest_outbox: [],
    operational_alert_outbox: []
  };
}

test("feature flag, authentication, password and master-account gates are enforced", async () => {
  const db = makeDb();
  assert.equal((await listUncertainDeliveries(new Request("https://x"), makeEnv(db, false))).status, 404);
  const noAuth = await listUncertainDeliveries(new Request("https://x"), makeEnv(db));
  assert.equal(noAuth.status, 401);
  const changed = makeDb({ mustChange: 1 });
  assert.equal((await listUncertainDeliveries(new Request("https://x", { headers: { authorization: "Bearer " + TOKEN } }), makeEnv(changed))).status, 403);
  const nonMaster = makeDb({ username: "operator-2" });
  assert.equal((await listUncertainDeliveries(new Request("https://x", { headers: { authorization: "Bearer " + TOKEN } }), makeEnv(nonMaster))).status, 403);
});

test("listing returns uncertain technical metadata and never recipient or message body", async () => {
  const db = makeDb({ rows: seededRows() });
  const response = await listUncertainDeliveries(new Request("https://x", { headers: { authorization: "Bearer " + TOKEN } }), makeEnv(db));
  const body = await responseBody(response);
  assert.equal(body.count, 1);
  assert.equal(body.items[0].id, "mail-000001");
  assert.equal(body.items[0].status, "uncertain");
  assert.equal(JSON.stringify(body).includes("private@example.org"), false);
  assert.equal(JSON.stringify(body).includes("private"), false);
});

test("confirm delivered atomically changes state and writes audit without requeue", async () => {
  const db = makeDb({ rows: seededRows() });
  const response = await reconcileUncertainDelivery(makeRequest({ decision: "confirm_delivered", reason: REASON }), makeEnv(db), "operational_mail", "mail-000001");
  assert.equal(response.status, 200);
  assert.equal(db.state.rows.operational_mail_outbox[0].status, "sent");
  assert.equal(db.state.audit.length, 1);
  assert.equal(db.state.audit[0].actor_type, "master");
});

test("one administrative retry is queued once and cannot be authorized twice", async () => {
  const db = makeDb({ rows: seededRows() });
  const first = await reconcileUncertainDelivery(makeRequest({ decision: "authorize_single_retry", reason: REASON }), makeEnv(db), "operational_mail", "mail-000001");
  assert.equal(first.status, 200);
  assert.equal(db.state.rows.operational_mail_outbox[0].status, "queued");
  assert.equal(db.state.rows.operational_mail_outbox[0].admin_retry_count, 1);
  const second = await reconcileUncertainDelivery(makeRequest({ decision: "authorize_single_retry", reason: REASON }), makeEnv(db), "operational_mail", "mail-000001");
  assert.equal(second.status, 409);
});

test("retry is rejected when the four-attempt ceiling has been reached", async () => {
  const db = makeDb({ rows: seededRows("uncertain", 0, 4) });
  const response = await reconcileUncertainDelivery(makeRequest({ decision: "authorize_single_retry", reason: REASON }), makeEnv(db), "operational_mail", "mail-000001");
  assert.equal(response.status, 409);
  assert.equal(db.state.rows.operational_mail_outbox[0].status, "uncertain");
});

test("invalid decisions and insufficient justifications are rejected", async () => {
  const db = makeDb({ rows: seededRows() });
  const badDecision = await reconcileUncertainDelivery(makeRequest({ decision: "send_anyway", reason: REASON }), makeEnv(db), "operational_mail", "mail-000001");
  assert.equal(badDecision.status, 400);
  const badReason = await reconcileUncertainDelivery(makeRequest({ decision: "keep_uncertain", reason: "no" }), makeEnv(db), "operational_mail", "mail-000001");
  assert.equal(badReason.status, 400);
});

test("keep uncertain preserves quarantine and records an audit event", async () => {
  const db = makeDb({ rows: seededRows() });
  const response = await reconcileUncertainDelivery(makeRequest({ decision: "keep_uncertain", reason: REASON }), makeEnv(db), "operational_mail", "mail-000001");
  assert.equal(response.status, 200);
  assert.equal(db.state.rows.operational_mail_outbox[0].status, "uncertain");
  assert.equal(db.state.audit.length, 1);
});

test("two simultaneous decisions cannot both resolve the same uncertain delivery", async () => {
  const db = makeDb({ rows: seededRows() });
  const requestA = makeRequest({ decision: "confirm_delivered", reason: REASON });
  const requestB = makeRequest({ decision: "authorize_single_retry", reason: REASON });
  const results = await Promise.all([
    reconcileUncertainDelivery(requestA, makeEnv(db), "operational_mail", "mail-000001"),
    reconcileUncertainDelivery(requestB, makeEnv(db), "operational_mail", "mail-000001")
  ]);
  const statuses = results.map(result => result.status).sort();
  assert.deepEqual(statuses, [200, 409]);
  assert.equal(db.state.audit.length, 1);
});

test("unknown outbox types and malformed identifiers are rejected", async () => {
  const db = makeDb({ rows: seededRows() });
  const request = makeRequest({ decision: "confirm_delivered", reason: REASON });
  assert.equal((await reconcileUncertainDelivery(request, makeEnv(db), "unknown_table", "mail-000001")).status, 400);
  assert.equal((await reconcileUncertainDelivery(request, makeEnv(db), "operational_mail", "bad/id")).status, 400);
});

test("listing does not silently omit records across the four queues", async () => {
  const rows = {};
  for (const table of ["operational_mail_outbox", "reschedule_offer_outbox", "operational_digest_outbox", "operational_alert_outbox"]) {
    rows[table] = Array.from({ length: 60 }, (_, i) => ({
      id: table + "-" + String(i).padStart(8, "0"),
      status: "uncertain",
      attempt_count: 1,
      admin_retry_count: 0,
      scheduled_at: "2026-12-18",
      created_at: "2026-12-17",
      sent_at: null,
      last_error_code: "DELIVERY_OUTCOME_UNKNOWN"
    }));
  }
  const db = makeDb({ rows });
  const response = await listUncertainDeliveries(new Request("https://x", { headers: { authorization: "Bearer " + TOKEN } }), makeEnv(db));
  const body = await responseBody(response);
  assert.equal(body.count, 240);
  assert.equal(body.items.length, 240);
  assert.equal(body.truncated, false);
});


test("listing marks a per-queue overflow instead of silently hiding records", async () => {
  const rows = seededRows();
  rows.operational_mail_outbox = Array.from({ length: 501 }, (_, i) => ({
    id: "mail-" + String(i).padStart(6, "0"),
    status: "uncertain",
    attempt_count: 1,
    admin_retry_count: 0,
    scheduled_at: "2026-12-18",
    created_at: "2026-12-17",
    sent_at: null,
    last_error_code: "DELIVERY_OUTCOME_UNKNOWN"
  }));
  const db = makeDb({ rows });
  const response = await listUncertainDeliveries(new Request("https://x", { headers: { authorization: "Bearer " + TOKEN } }), makeEnv(db));
  const body = await responseBody(response);
  assert.equal(body.count, 500);
  assert.equal(body.items.length, 500);
  assert.equal(body.truncated, true);
});
