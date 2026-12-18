import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile(new URL("../src/operational.js", import.meta.url), "utf8");
const isolated = source
  .replace('import { sendInstitutionalEmail, renderInstitutionalEmail } from "./family.js";', 'const sendInstitutionalEmail = async () => {}; const renderInstitutionalEmail = () => ({ html: "", text: "" });')
  .replace('import { confirmSenderChallenge } from "./operational_sender_verification.js";', 'const confirmSenderChallenge = async () => ({ handled: true });')
  .replace('import { queueCriticalAlert, markStaleOutboxUncertain } from "./operational_delivery.js";', 'const queueCriticalAlert = async () => {}; const markStaleOutboxUncertain = async () => 0;')
  .replace('import { queueCriticalAlert } from "./operational_delivery.js";', 'const queueCriticalAlert = async () => {}; const markStaleOutboxUncertain = async () => 0;'), 'const queueCriticalAlert = async () => {}; ');
const { interpretOperationalInstruction, authenticatedByGoogle } = await import(
  "data:text/javascript;base64," + Buffer.from(isolated).toString("base64")
);

const services = [
  { id: "fisiatria", name: "Fisiatría" },
  { id: "hemograma", name: "Hemograma" }
];

test("detecta ausencia de Fisiatría y calcula año siguiente cuando corresponde", () => {
  const result = interpretOperationalInstruction({
    subject: "Vacaciones de Fisiatría",
    body: "La Fisiatra salió de vacaciones hasta el 31 de enero.",
    services,
    receivedAt: "2026-12-17T12:00:00-04:00"
  });
  assert.equal(result.intent, "specialist_absence");
  assert.equal(result.service_id, "fisiatria");
  assert.equal(result.date_from, "2026-12-17");
  assert.equal(result.date_to, "2027-01-31");
  assert.equal(result.status, "simulated");
});

test("interpreta suspensión hasta nuevo aviso sin fecha final", () => {
  const result = interpretOperationalInstruction({
    body: "Suspender nuevos turnos para Hemograma hasta nuevo aviso.",
    services,
    receivedAt: "2026-12-17T12:00:00-04:00"
  });
  assert.equal(result.intent, "close_service");
  assert.equal(result.service_id, "hemograma");
  assert.equal(result.indefinite, true);
  assert.equal(result.date_to, null);
  assert.equal(result.status, "simulated");
});

test("no inventa fecha final cuando falta", () => {
  const result = interpretOperationalInstruction({
    body: "Suspender la agenda de Hemograma.",
    services,
    receivedAt: "2026-12-17T12:00:00-04:00"
  });
  assert.equal(result.status, "needs_clarification");
  assert.equal(result.date_to, null);
});

test("rechaza servicio ambiguo o no identificado", () => {
  const result = interpretOperationalInstruction({
    body: "Suspender la agenda hasta nuevo aviso.",
    services,
    receivedAt: "2026-12-17T12:00:00-04:00"
  });
  assert.equal(result.status, "needs_clarification");
  assert.equal(result.service_id, null);
});

test("exige capacidad expresada con unidad", () => {
  const result = interpretOperationalInstruction({
    body: "Reducir capacidad de Hemograma a 3 plazas.",
    services,
    receivedAt: "2026-12-17T12:00:00-04:00"
  });
  assert.equal(result.intent, "set_capacity");
  assert.equal(result.capacity, 3);
  assert.equal(result.status, "simulated");
});

test("acepta autenticación de Google con DMARC alineado al remitente", () => {
  const header = "Authentication-Results: mx.google.com; dkim=pass; spf=pass; dmarc=pass (p=NONE) header.from=gmail.com";
  assert.equal(authenticatedByGoogle(header, "rodneyjauregui@gmail.com"), true);
  assert.equal(authenticatedByGoogle(header.replace("Authentication-Results: ", ""), "rodneyjauregui@gmail.com"), true);
});

test("rechaza cabecera de autenticación sin servidor Google", () => {
  const header = "Authentication-Results: attacker.example; dkim=pass; spf=pass; dmarc=pass header.from=gmail.com";
  assert.equal(authenticatedByGoogle(header, "rodneyjauregui@gmail.com"), false);
});

test("rechaza DMARC pass de un dominio distinto al remitente", () => {
  const header = "Authentication-Results: mx.google.com; dkim=pass; spf=pass; dmarc=pass header.from=attacker.example";
  assert.equal(authenticatedByGoogle(header, "rodneyjauregui@gmail.com"), false);
});

test("el módulo administrativo exporta el endpoint de simulación importado por el Worker", async () => {
  const adminSource = await readFile(new URL("../src/operational_admin.js", import.meta.url), "utf8");
  assert.ok(adminSource.includes("export async function operationalAdminReschedulePreview("));
});
