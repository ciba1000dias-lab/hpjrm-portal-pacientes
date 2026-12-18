import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { markStaleOutboxUncertain } from "../src/operational_delivery.js";

const delivery = await readFile(new URL("../src/operational_delivery.js", import.meta.url), "utf8");
const relay = await readFile(new URL("../../integrations/gmail-relay/Code.gs", import.meta.url), "utf8");
const migration = await readFile(new URL("../../database/migrations/0018_operational_delivery_and_digest.sql", import.meta.url), "utf8");

test("family reschedule offers use an idempotent outbox without storing recipient data", () => {
  assert.match(delivery, /export async function enqueueRescheduleOffer/);
  assert.match(delivery, /INSERT OR IGNORE INTO reschedule_offer_outbox/);
  assert.match(delivery, /FROM appointment_reschedule_offers o/);
  assert.match(delivery, /decryptPrivatePayload/);
  assert.match(migration, /offer_id TEXT NOT NULL UNIQUE/);
  const offerOutbox = migration.split("CREATE TABLE IF NOT EXISTS reschedule_offer_outbox")[1].split("CREATE TABLE IF NOT EXISTS operational_digest_outbox")[0];
  assert.doesNotMatch(offerOutbox, /recipient_email/);
});

test("daily command-post digest is scoped to Havana date and configured institutional recipient", () => {
  assert.match(delivery, /America.Havana/);
  assert.match(delivery, /OPERATIONAL_ALERT_EMAIL/);
  assert.match(delivery, /operational_digest_outbox/);
  assert.match(delivery, /WHERE status='uncertain'/);
  assert.match(delivery, /Entregas con resultado incierto/);
  assert.match(delivery, /No contiene datos de pacientes/);
});

test("critical alerts are deduplicated and omit patient information", () => {
  assert.match(migration, /alert_key TEXT NOT NULL UNIQUE/);
  assert.match(delivery, /INSERT OR IGNORE INTO operational_alert_outbox/);
  assert.match(delivery, /No se incluyen datos personales ni clínicos/);
});

test("Gmail relay has persistent circuit breaker and daily budget", () => {
  assert.match(relay, /HPJRM_CIRCUIT_OPEN_UNTIL/);
  assert.match(relay, /HPJRM_CONSECUTIVE_FAILURES/);
  assert.match(relay, /maxDailyMessages: 300/);
  assert.match(relay, /daily_budget_exhausted/);
});

test("staging email test requires a separate configured test recipient", async () => {
  const index = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const route = index.split('url.pathname === "/api/internal/email-test"')[1]?.split('if (url.pathname === "/api/health"')[0] || "";
  assert.match(route, /EMAIL_TEST_RECIPIENT/);
  assert.match(route, /testRecipient.toLowerCase\(\).*EMAIL_FROM/);
  assert.match(route, /to: testRecipient/);
  assert.doesNotMatch(route, /to:\s*["']hpjrmenlinea@gmail\.com["']/);
});

test("ambiguous delivery outcomes are quarantined instead of automatically retried", () => {
  assert.match(delivery, /status='uncertain'/);
  assert.match(delivery, /DELIVERY_OUTCOME_UNKNOWN/);
  assert.match(delivery, /markStaleOutboxUncertain/);
  assert.doesNotMatch(delivery, /SET status='queued'[^;]*status='sending'/s);
  assert.match(migration, /'uncertain'/);
});

test("readiness blocks while delivery outcomes remain uncertain", async () => {
  const admin = await readFile(new URL("../src/operational_admin.js", import.meta.url), "utf8");
  assert.match(admin, /uncertain_delivery_counts/);
  assert.match(admin, /unresolvedDeliveries/);
  assert.match(admin, /requieren conciliación manual/);
});


test("stale sending rows are quarantined and table names are allowlisted", async () => {
  const statements = [];
  const env = { DB: { prepare(sql) {
    statements.push(sql);
    return { run: async () => ({ meta: { changes: 2 } }) };
  } } };
  const changed = await markStaleOutboxUncertain(env, "operational_mail_outbox");
  assert.equal(changed, 2);
  assert.match(statements[0], /UPDATE operational_mail_outbox SET status='uncertain'/);
  assert.match(statements[0], /status='sending'/);
  assert.match(statements[0], /-10 minutes/);
  const before = statements.length;
  const rejected = await markStaleOutboxUncertain(env, "users; DROP TABLE users");
  assert.equal(rejected, 0);
  assert.equal(statements.length, before);
});
