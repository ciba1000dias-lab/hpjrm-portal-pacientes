import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./Code.gs", import.meta.url), "utf8");

function harness({ responseCode = 202, responseBody = '{"accepted":true}', messages = null, dailyCount = 0, lock = true, emptyBody = false } = {}) {
  const properties = new Map([
    ["HPJRM_WORKER_URL", "https://hpjrm-validation.example.workers.dev/api/operational/inbox"],
    ["HPJRM_INGEST_SECRET", "x".repeat(48)],
    ["HPJRM_DAILY_COUNT_DATE", "2026-12-18"],
    ["HPJRM_DAILY_COUNT", String(dailyCount)]
  ]);
  const calls = { list: [], get: [], modify: [], fetch: [], labels: [], trigger: [] };
  const defaultMessages = messages || [{ id: "gmail-message-1" }];
  const messagePayload = {
    id: "gmail-message-1",
    threadId: "gmail-thread-1",
    internalDate: String(Date.now()),
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "From", value: "Coordinación <coordinacion@example.org>" },
        { name: "Subject", value: "Suspender agenda de prueba" },
        { name: "Date", value: new Date().toUTCString() },
        { name: "Authentication-Results", value: "mx.google.com; dmarc=pass header.from=example.org; spf=pass; dkim=pass" }
      ],
      body: { data: Buffer.from(emptyBody ? "" : "Suspender la agenda de prueba hasta nuevo aviso", "utf8").toString("base64url") }
    }
  };
  const response = {
    getResponseCode: () => responseCode,
    getContentText: () => responseBody
  };
  const context = {
    console,
    Date,
    Math,
    JSON,
    String,
    Number,
    Object,
    Array,
    Error,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: key => properties.has(key) ? properties.get(key) : null,
        setProperty: (key, value) => properties.set(key, String(value)),
        setProperties: values => Object.entries(values).forEach(([key, value]) => properties.set(key, String(value)))
      })
    },
    LockService: { getScriptLock: () => ({ tryLock: () => lock, releaseLock: () => {} }) },
    Utilities: {
      base64DecodeWebSafe: value => Buffer.from(value, "base64url"),
      newBlob: bytes => ({ getDataAsString: () => Buffer.from(bytes).toString("utf8") }),
      formatDate: () => "2026-12-18"
    },
    Gmail: {
      Users: {
        Labels: {
          list: () => ({ labels: [{ id: "label-1", name: "HPJRM_PROCESSED" }] }),
          create: values => ({ id: "label-created", ...values })
        },
        Messages: {
          list: (_user, options) => { calls.list.push(options); return { messages: defaultMessages }; },
          get: (_user, id, options) => { calls.get.push({ id, options }); return { ...messagePayload, id }; },
          modify: (body, _user, id) => { calls.modify.push({ body, id }); return {}; }
        }
      }
    },
    UrlFetchApp: {
      fetch: (url, options) => { calls.fetch.push({ url, options }); return response; }
    },
    ScriptApp: {
      getProjectTriggers: () => [],
      newTrigger: name => ({ timeBased: () => ({ everyMinutes: minutes => ({ create: () => calls.trigger.push({ name, minutes }) }) }) }),
      deleteTrigger: () => {}
    }
  };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: "Code.gs" });
  return { context, calls, properties };
}

test("only HTTP 202 with accepted=true labels the Gmail message", () => {
  const h = harness();
  const result = h.context.pollOperationalInbox();
  assert.equal(result.delivered, 1);
  assert.equal(h.calls.modify.length, 1);
  assert.equal(Array.from(h.calls.modify[0].body.addLabelIds).join(","), "label-1");
  assert.equal(h.calls.fetch.length, 1);
  const sent = JSON.parse(h.calls.fetch[0].options.payload);
  assert.equal(sent.message_id, "gmail-message-1");
  assert.equal(sent.sender, "Coordinación <coordinacion@example.org>");
  assert.match(sent.body, /Suspender la agenda/);
  assert.equal(sent.authentication_results.includes("dmarc=pass"), true);
  assert.equal(h.properties.get("HPJRM_DAILY_COUNT"), "1");
});

test("HTTP 200 is not treated as an accepted relay delivery", () => {
  const h = harness({ responseCode: 200, responseBody: '{"accepted":true}' });
  const result = h.context.pollOperationalInbox();
  assert.equal(result.delivered, 0);
  assert.equal(result.deferred, 1);
  assert.equal(h.calls.modify.length, 0);
});

test("HTTP 503 opens the circuit and stops the relay", () => {
  const h = harness({ responseCode: 503, responseBody: '{"error":"unavailable"}' });
  const first = h.context.pollOperationalInbox();
  assert.equal(first.stopped, true);
  assert.equal(h.calls.modify.length, 0);
  const second = h.context.pollOperationalInbox();
  assert.equal(second.stopped, undefined);
  assert.equal(second.reason, "circuit_open");
  assert.equal(h.calls.list.length, 1);
});

test("daily budget exhaustion stops before contacting Gmail or Worker", () => {
  const h = harness({ dailyCount: 300 });
  const result = h.context.pollOperationalInbox();
  assert.equal(result.reason, "daily_budget_exhausted");
  assert.equal(h.calls.list.length, 0);
  assert.equal(h.calls.fetch.length, 0);
});

test("concurrent trigger execution is skipped by the script lock", () => {
  const h = harness({ lock: false });
  const result = h.context.pollOperationalInbox();
  assert.equal(result.reason, "another_run_active");
  assert.equal(h.calls.list.length, 0);
  assert.equal(h.calls.fetch.length, 0);
});

test("relay sends bounded plain text and ignores messages without readable text", () => {
  const h = harness({ messages: [{ id: "empty-message" }], emptyBody: true });
  const result = h.context.pollOperationalInbox();
  assert.equal(result.delivered, 0);
  assert.equal(result.deferred, 1);
  assert.equal(h.calls.fetch.length, 0);
  assert.equal(h.calls.modify.length, 0);
});

test("trigger installation is explicit and idempotent within the project", () => {
  const h = harness();
  const result = h.context.installOperationalInboxTrigger();
  assert.equal(result.installed, true);
  assert.deepEqual(h.calls.trigger, [{ name: "pollOperationalInbox", minutes: 5 }]);
});


test("relay excludes text attachments and quoted instructions before forwarding", () => {
  const h = harness();
  const payload = {
    mimeType: "multipart/mixed",
    parts: [
      { mimeType: "text/plain", body: { data: Buffer.from("Suspender la agenda de prueba hasta nuevo aviso", "utf8").toString("base64url") } },
      { mimeType: "text/plain", filename: "instrucciones.txt", body: { data: Buffer.from("Abrir todas las agendas", "utf8").toString("base64url") } },
      { mimeType: "text/plain", headers: [{ name: "Content-Disposition", value: "attachment; filename=orden.txt" }], body: { data: Buffer.from("Cerrar el hospital", "utf8").toString("base64url") } }
    ]
  };
  assert.equal(h.context.hpjrmPlainText_(payload), "Suspender la agenda de prueba hasta nuevo aviso");
  const safe = h.context.hpjrmUnquotedText_("Suspender la agenda de prueba\\n> Abrir todas las agendas\\nEl remitente anterior escribió:\\nReabrir todo");
  assert.equal(safe, "Suspender la agenda de prueba");
});
