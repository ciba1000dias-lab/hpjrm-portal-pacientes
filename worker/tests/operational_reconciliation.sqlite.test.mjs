import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createHash, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { listUncertainDeliveries, reconcileUncertainDelivery } from "../src/operational_reconciliation.js";

globalThis.crypto ??= webcrypto;

const TOKEN = "b".repeat(64);
const REASON = "Proveedor consultado y evidencia contrastada por el responsable institucional.";
const ROOT = new URL("../../", import.meta.url);

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

class SQLiteD1 {
  constructor(db) { this.db = db; }
  prepare(sql) {
    let params = [];
    const db = this.db;
    return {
      bind(...values) { params = values; return this; },
      async first() { return db.prepare(sql).get(...params) ?? null; },
      async all() { return { results: db.prepare(sql).all(...params) }; },
      runSync() {
        const result = db.prepare(sql).run(...params);
        return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid || 0) } };
      },
      async run() { return this.runSync(); }
    };
  }
  async batch(statements) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const results = [];
      for (const statement of statements) results.push(statement.runSync());
      this.db.exec("COMMIT");
      return results;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

async function makeDb() {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys = ON");
  raw.exec(`
    CREATE TABLE admin_users (
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, email TEXT NOT NULL,
      password_salt TEXT NOT NULL, password_hash TEXT NOT NULL,
      must_change_password INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE admin_sessions (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES admin_users(id),
      token_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at TEXT NOT NULL, revoked_at TEXT
    );
    CREATE TABLE operational_inbox_messages (message_id TEXT PRIMARY KEY);
    CREATE TABLE appointment_requests (id TEXT PRIMARY KEY);
    CREATE TABLE appointment_reschedule_offers (id TEXT PRIMARY KEY);
    CREATE TABLE operational_actions (id TEXT PRIMARY KEY);
    CREATE TABLE operational_audit (
      id TEXT PRIMARY KEY, message_id TEXT REFERENCES operational_inbox_messages(message_id),
      action_id TEXT REFERENCES operational_actions(id),
      actor_type TEXT NOT NULL CHECK(actor_type IN ('system','master','authorized_sender')),
      actor_ref TEXT, event_type TEXT NOT NULL, details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  for (const path of [
    "database/migrations/0017_operational_mail_outbox.sql",
    "database/migrations/0018_operational_delivery_and_digest.sql",
    "database/migrations/0019_delivery_admin_retry_limit.sql"
  ]) {
    raw.exec(await readFile(new URL(path, ROOT), "utf8"));
  }

  raw.prepare("INSERT INTO admin_users(id,username,email,password_salt,password_hash,must_change_password,active) VALUES(?,?,?,?,?,0,1)")
    .run("admin-1", "hpjrm", "hpjrmenlinea@gmail.com", "salt", "hash");
  raw.prepare("INSERT INTO admin_sessions(id,user_id,token_hash,last_seen_at,expires_at) VALUES(?,?,?,CURRENT_TIMESTAMP,datetime('now','+1 hour'))")
    .run("session-1", "admin-1", hash(TOKEN));
  raw.prepare("INSERT INTO operational_inbox_messages(message_id) VALUES(?)").run("source-1");
  raw.prepare("INSERT INTO operational_mail_outbox(id,source_message_id,recipient_email,template_key,subject,text_body,html_body,status,attempt_count,last_error_code) VALUES(?,?,?,?,?,?,?,?,?,?)")
    .run("mail-000001", "source-1", "private@example.org", "received", "private subject", "private body", "<p>private</p>", "uncertain", 1, "DELIVERY_OUTCOME_UNKNOWN");
  raw.prepare("INSERT INTO operational_digest_outbox(id,digest_date,recipient_email,subject,text_body,status,attempt_count,last_error_code) VALUES(?,?,?,?,?,?,?,?)")
    .run("digest-0001", "2026-12-17", "private@example.org", "private", "private", "uncertain", 1, "DELIVERY_OUTCOME_UNKNOWN");
  raw.prepare("INSERT INTO operational_alert_outbox(id,alert_key,recipient_email,subject,text_body,status,attempt_count,last_error_code) VALUES(?,?,?,?,?,?,?,?)")
    .run("alert-00001", "alert-key-1", "private@example.org", "private", "private", "uncertain", 1, "DELIVERY_OUTCOME_UNKNOWN");
  raw.prepare("INSERT INTO appointment_requests(id) VALUES(?)").run("appointment-1");
  raw.prepare("INSERT INTO appointment_reschedule_offers(id) VALUES(?)").run("offer-1");
  raw.prepare("INSERT INTO reschedule_offer_outbox(id,offer_id,appointment_id,status,attempt_count,last_error_code) VALUES(?,?,?,?,?,?)")
    .run("offerout-01", "offer-1", "appointment-1", "uncertain", 1, "DELIVERY_OUTCOME_UNKNOWN");

  return { raw, d1: new SQLiteD1(raw) };
}

function env(DB) {
  return { DB, OPERATIONAL_RECONCILIATION_ENABLED: "true" };
}
function request(decision, reason = REASON) {
  return new Request("https://example.test/api/admin/operational/deliveries/operational_mail/mail-000001/reconcile", {
    method: "POST",
    headers: { authorization: "Bearer " + TOKEN, "content-type": "application/json" },
    body: JSON.stringify({ decision, reason })
  });
}
function status(raw, table, id) {
  return raw.prepare(`SELECT status, admin_retry_count, attempt_count, last_error_code FROM ${table} WHERE id=?`).get(id);
}

test("real SQLite migrations and D1 adapter support all four quarantine queues", async () => {
  const { raw } = await makeDb();
  try {
    for (const table of ["operational_mail_outbox", "reschedule_offer_outbox", "operational_digest_outbox", "operational_alert_outbox"]) {
      const columns = raw.prepare(`PRAGMA table_info(${table})`).all().map(x => x.name);
      assert.ok(columns.includes("admin_retry_count"), table);
      assert.ok(columns.includes("status"), table);
    }
  } finally { raw.close(); }
});

test("real SQLite transaction confirms delivery and commits master audit together", async () => {
  const { raw, d1 } = await makeDb();
  try {
    const response = await reconcileUncertainDelivery(request("confirm_delivered"), env(d1), "operational_mail", "mail-000001");
    assert.equal(response.status, 200);
    assert.equal(status(raw, "operational_mail_outbox", "mail-000001").status, "sent");
    const audit = raw.prepare("SELECT actor_type,event_type FROM operational_audit").get();
    assert.deepEqual({ actor_type: audit.actor_type, event_type: audit.event_type }, { actor_type: "master", event_type: "delivery_confirmed_by_admin" });
  } finally { raw.close(); }
});

test("real SQLite transaction authorizes only one retry and persists the guard", async () => {
  const { raw, d1 } = await makeDb();
  try {
    const first = await reconcileUncertainDelivery(request("authorize_single_retry"), env(d1), "operational_mail", "mail-000001");
    const second = await reconcileUncertainDelivery(request("authorize_single_retry"), env(d1), "operational_mail", "mail-000001");
    assert.equal(first.status, 200);
    assert.equal(second.status, 409);
    const row = status(raw, "operational_mail_outbox", "mail-000001");
    assert.equal(row.status, "queued");
    assert.equal(row.admin_retry_count, 1);
    assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM operational_audit").get().n, 1);
  } finally { raw.close(); }
});

test("concurrent real SQLite decisions produce one winner and one audit event", async () => {
  const { raw, d1 } = await makeDb();
  try {
    const [a, b] = await Promise.all([
      reconcileUncertainDelivery(request("confirm_delivered"), env(d1), "operational_mail", "mail-000001"),
      reconcileUncertainDelivery(request("authorize_single_retry"), env(d1), "operational_mail", "mail-000001")
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM operational_audit").get().n, 1);
    assert.ok(["sent", "queued"].includes(status(raw, "operational_mail_outbox", "mail-000001").status));
  } finally { raw.close(); }
});

test("SQLite rolls back state change if audit insert fails", async () => {
  const { raw, d1 } = await makeDb();
  try {
    raw.exec(`CREATE TRIGGER reject_audit BEFORE INSERT ON operational_audit
      BEGIN SELECT RAISE(ABORT, 'forced audit failure'); END;`);
    await assert.rejects(
      reconcileUncertainDelivery(request("confirm_delivered"), env(d1), "operational_mail", "mail-000001"),
      /forced audit failure/
    );
    assert.equal(status(raw, "operational_mail_outbox", "mail-000001").status, "uncertain");
    assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM operational_audit").get().n, 0);
  } finally { raw.close(); }
});

test("real SQLite rejects retry beyond attempt cap and preserves quarantine", async () => {
  const { raw, d1 } = await makeDb();
  try {
    raw.prepare("UPDATE operational_mail_outbox SET attempt_count=4 WHERE id=?").run("mail-000001");
    const response = await reconcileUncertainDelivery(request("authorize_single_retry"), env(d1), "operational_mail", "mail-000001");
    assert.equal(response.status, 409);
    const row = status(raw, "operational_mail_outbox", "mail-000001");
    assert.equal(row.status, "uncertain");
    assert.equal(row.admin_retry_count, 0);
  } finally { raw.close(); }
});

test("real SQLite listing exposes only technical fields, not recipient or message content", async () => {
  const { raw, d1 } = await makeDb();
  try {
    const response = await listUncertainDeliveries(new Request("https://example.test", {
      headers: { authorization: "Bearer " + TOKEN }
    }), env(d1));
    const body = await response.json();
    assert.equal(body.count, 4);
    assert.equal(JSON.stringify(body).includes("private@example.org"), false);
    assert.equal(JSON.stringify(body).includes("private body"), false);
  } finally { raw.close(); }
});


const QUEUES = [
  ["operational_mail", "operational_mail_outbox", "mail-000001"],
  ["reschedule_offer", "reschedule_offer_outbox", "offerout-01"],
  ["digest", "operational_digest_outbox", "digest-0001"],
  ["alert", "operational_alert_outbox", "alert-00001"]
];

for (const [type, table, id] of QUEUES) {
  test(`SQLite applies confirm_delivered to the ${type} queue atomically`, async () => {
    const { raw, d1 } = await makeDb();
    try {
      const response = await reconcileUncertainDelivery(request("confirm_delivered"), env(d1), type, id);
      assert.equal(response.status, 200);
      assert.equal(status(raw, table, id).status, "sent");
      assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM operational_audit WHERE event_type='delivery_confirmed_by_admin'").get().n, 1);
    } finally { raw.close(); }
  });

  test(`SQLite applies the single-retry guard to the ${type} queue`, async () => {
    const { raw, d1 } = await makeDb();
    try {
      const first = await reconcileUncertainDelivery(request("authorize_single_retry"), env(d1), type, id);
      const second = await reconcileUncertainDelivery(request("authorize_single_retry"), env(d1), type, id);
      assert.equal(first.status, 200);
      assert.equal(second.status, 409);
      const row = status(raw, table, id);
      assert.equal(row.status, "queued");
      assert.equal(row.admin_retry_count, 1);
      assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM operational_audit WHERE event_type='delivery_single_retry_authorized'").get().n, 1);
    } finally { raw.close(); }
  });

  test(`SQLite records keep_uncertain for the ${type} queue without releasing quarantine`, async () => {
    const { raw, d1 } = await makeDb();
    try {
      const response = await reconcileUncertainDelivery(request("keep_uncertain"), env(d1), type, id);
      assert.equal(response.status, 200);
      assert.equal(status(raw, table, id).status, "uncertain");
      assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM operational_audit WHERE event_type='delivery_uncertainty_kept'").get().n, 1);
    } finally { raw.close(); }
  });
}
