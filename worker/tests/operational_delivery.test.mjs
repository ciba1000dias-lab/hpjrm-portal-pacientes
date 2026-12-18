import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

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
