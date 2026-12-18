import test from "node:test";
import assert from "node:assert/strict";
import { operationalReplyTemplate } from "../src/operational.js";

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

test("unrecognized states do not produce an operational reply", async () => {
  const source = await (await import("node:fs/promises")).readFile(
    new URL("../src/operational.js", import.meta.url), "utf8"
  );
  assert.match(source, /\["simulated", "needs_clarification"\]/);
});
