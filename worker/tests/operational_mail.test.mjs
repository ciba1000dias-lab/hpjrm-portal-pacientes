import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/operational.js", import.meta.url), "utf8");
const isolated = source
  .replace('import { sendInstitutionalEmail, renderInstitutionalEmail } from "./family.js";', `
    const renderInstitutionalEmail = ({ status, title, intro, details = [], notice = "" }) => ({
      html: "<html></html>",
      text: [status, title, intro, ...details.map(item => item.label + ": " + item.value), notice].join("\\n")
    });
  `)
  .replace('import { confirmSenderChallenge } from "./operational_sender_verification.js";', "const confirmSenderChallenge = async () => ({ handled: true });")
  .replace('import { queueCriticalAlert, markStaleOutboxUncertain } from "./operational_delivery.js";', 'const queueCriticalAlert = async () => {}; const markStaleOutboxUncertain = async () => 0;')
  .replace('import { queueCriticalAlert } from "./operational_delivery.js";', 'const queueCriticalAlert = async () => {}; const markStaleOutboxUncertain = async () => 0;'), "const queueCriticalAlert = async () => {};");
const { operationalReplyTemplate } = await import(
  "data:text/javascript;base64," + Buffer.from(isolated).toString("base64")
);

test("acknowledgement is a fixed template and does not echo the original message", () => {
  const mail = operationalReplyTemplate("simulated", { original: "PRIVATE PATIENT DATA" });
  assert.equal(mail.template, "received");
  assert.match(mail.subject, /HPJRM/);
  assert.match(mail.text, /no se ha modificado ninguna agenda ni turno/i);
  assert.doesNotMatch(mail.text, /PRIVATE PATIENT DATA/);
});

test("clarification response contains only bounded deterministic questions", () => {
  const mail = operationalReplyTemplate("needs_clarification", {
    clarification: [
      "Indique la fecha final.",
      "Identifique un único servicio."
    ]
  });
  assert.equal(mail.template, "clarification");
  assert.match(mail.text, /fecha final/i);
  assert.match(mail.text, /único servicio/i);
  assert.doesNotMatch(mail.text, /PRIVATE PATIENT DATA/);
});

test("unrecognized states do not produce an operational reply", () => {
  assert.match(source, /\["simulated", "needs_clarification"\]/);
});

test("operational reply delivery errors enter manual-review state, not automatic retry", async () => {
  const source = await readFile(new URL("../src/operational.js", import.meta.url), "utf8");
  assert.match(source, /status='uncertain'/);
  assert.match(source, /DELIVERY_OUTCOME_UNKNOWN/);
  assert.match(source, /markStaleOutboxUncertain/);
});

test("operational mail schema supports uncertain delivery quarantine", async () => {
  const migration = await readFile(new URL("../../database/migrations/0017_operational_mail_outbox.sql", import.meta.url), "utf8");
  assert.match(migration, /'uncertain'/);
});
