import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const reconciliation = await readFile(new URL("../src/operational_reconciliation.js", import.meta.url), "utf8");
const index = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
const migration = await readFile(new URL("../../database/migrations/0019_delivery_admin_retry_limit.sql", import.meta.url), "utf8");

test("uncertain delivery reconciliation is feature-gated and requires an authenticated admin", () => {
  assert.match(reconciliation, /OPERATIONAL_RECONCILIATION_ENABLED !== "true"/);
  assert.match(reconciliation, /requireAdmin\(request, env\)/);
  assert.match(reconciliation, /must_change_password/);
  assert.match(index, /uncertain-deliveries/);
  assert.match(index, /reconcileUncertainDelivery/);
});

test("uncertain delivery listing exposes technical metadata only", () => {
  assert.match(reconciliation, /WHERE status='uncertain'/);
  assert.match(reconciliation, /attempt_count, admin_retry_count/);
  assert.doesNotMatch(reconciliation, /recipient_email|text_body|html_body|patient_name|diagnosis/);
  assert.match(reconciliation, /Object\.entries\(TABLES\)/);
  assert.match(reconciliation, /LIMIT 500/);
  assert.ok(reconciliation.includes("results.slice(0, 2000)"));
});

test("reconciliation requires a reason and uses compare-and-set state transitions", () => {
  assert.match(reconciliation, /reason\.length < 20/);
  assert.match(reconciliation, /status !== "uncertain"/);
  assert.match(reconciliation, /WHERE id=\? AND status='uncertain'/);
  assert.match(reconciliation, /operational_audit/);
  assert.ok(reconciliation.includes("VALUES (?, 'master'"));
  assert.match(reconciliation, /delivery_confirmed_by_admin/);
  assert.match(reconciliation, /delivery_uncertainty_kept/);
});

test("administrative retry is limited to one lifetime retry and four total attempts", () => {
  assert.match(reconciliation, /admin_retry_count=0 AND attempt_count<4/);
  assert.match(reconciliation, /admin_retry_count=1/);
  assert.match(migration, /admin_retry_count INTEGER NOT NULL DEFAULT 0/);
  assert.equal((migration.match(/ALTER TABLE/g) || []).length, 4);
});

test("readiness requires the one-retry schema on all four delivery queues", async () => {
  const admin = await readFile(new URL("../src/operational_admin.js", import.meta.url), "utf8");
  assert.match(admin, /retry_guard_operational_mail/);
  assert.match(admin, /retry_guard_reschedule_offer/);
  assert.match(admin, /retry_guard_digest/);
  assert.match(admin, /retry_guard_alert/);
});


test("audit INSERT...SELECT statements use valid SQL literals and parameter placeholders", () => {
  assert.ok(reconciliation.includes("SELECT ?, 'master', ?, 'delivery_uncertainty_kept', ?"));
  assert.ok(reconciliation.includes("SELECT ?, 'master', ?, ?, ?"));
  assert.equal(reconciliation.includes("'master, ?"), false);
});
