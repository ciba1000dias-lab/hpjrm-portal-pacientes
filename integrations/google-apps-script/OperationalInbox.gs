/**
 * Relay Gmail -> Worker HPJRM en línea.
 *
 * Requisitos:
 * - Activar el servicio avanzado Gmail API en Apps Script y su API en el
 *   proyecto de Google Cloud asociado.
 * - Configurar Script Properties:
 *   HPJRM_WORKER_URL = https://...workers.dev/api/operational/inbox
 *   HPJRM_INGEST_SECRET = secreto compartido con OPERATIONAL_INGEST_SECRET
 * - Ejecutar manualmente pollOperationalInbox para autorizar y probar.
 *
 * No instala triggers automáticamente. installOperationalInboxTrigger es
 * una acción manual explícita y no debe ejecutarse hasta autorización.
 */
const HPJRM_RELAY = Object.freeze({
  label: "HPJRM_PROCESSED",
  maxMessagesPerRun: 10,
  maxBodyChars: 12000,
  maxSubjectChars: 180,
  maxAgeDays: 14,
  maxDailyMessages: 300,
  maxConsecutiveFailures: 5,
  baseBackoffMs: 60000,
  maxBackoffMs: 21600000
});

function hpjrmProperties_() {
  const props = PropertiesService.getScriptProperties();
  const url = (props.getProperty("HPJRM_WORKER_URL") || "").trim();
  const secret = props.getProperty("HPJRM_INGEST_SECRET") || "";
  if (!/^https:\/\/[^\s]+\/api\/operational\/inbox$/.test(url) || secret.length < 32) {
    throw new Error("Configure HPJRM_WORKER_URL y HPJRM_INGEST_SECRET en Script Properties.");
  }
  return { url, secret };
}

function hpjrmHeader_(headers, name) {
  const found = (headers || []).find(h => String(h.name || "").toLowerCase() === name.toLowerCase());
  return found ? String(found.value || "") : "";
}

function hpjrmDecodePart_(part) {
  if (!part || !part.body || !part.body.data) return "";
  try {
    return Utilities.newBlob(Utilities.base64DecodeWebSafe(part.body.data)).getDataAsString("UTF-8");
  } catch (_) {
    return "";
  }
}

function hpjrmPlainText_(payload) {
  if (!payload) return "";
  const filename = String(payload.filename || "").trim();
  const headers = payload.headers || [];
  const disposition = String((headers.find(h => String(h.name || "").toLowerCase() === "content-disposition") || {}).value || "");
  if (filename || /\battachment\b/i.test(disposition)) return "";
  const mime = String(payload.mimeType || "").toLowerCase();
  if (mime === "text/plain") return hpjrmDecodePart_(payload);
  const parts = payload.parts || [];
  for (const part of parts) {
    const nested = hpjrmPlainText_(part);
    if (nested) return nested;
  }
  return "";
}

function hpjrmUnquotedText_(value) {
  const lines = String(value || "").replace(/\r\n/g, "\n").split("\n");
  const kept = [];
  for (const line of lines) {
    if (/^\s*>/.test(line)) continue;
    if (/^\s*(?:On .{1,180}wrote:|El .{1,180}escribi[oó]:|-----Original Message-----|Mensaje original:|De:\s+.{1,160})/i.test(line)) break;
    kept.push(line);
  }
  return kept.join("\n").trim();
}

function hpjrmLabelId_() {
  const labels = Gmail.Users.Labels.list("me").labels || [];
  const existing = labels.find(label => label.name === HPJRM_RELAY.label);
  if (existing) return existing.id;
  const created = Gmail.Users.Labels.create({
    name: HPJRM_RELAY.label,
    labelListVisibility: "labelShow",
    messageListVisibility: "show"
  }, "me");
  return created.id;
}

/**
 * Procesa un lote acotado. Un correo solo se etiqueta después de que el
 * Worker responda 202 y JSON accepted=true. Errores quedan para reintento.
 */
function hpjrmCircuitOpen_() {
  const props = PropertiesService.getScriptProperties();
  const until = Number(props.getProperty("HPJRM_CIRCUIT_OPEN_UNTIL") || "0");
  return until > Date.now() ? until : 0;
}
function hpjrmRecordFailure_(reason) {
  const props = PropertiesService.getScriptProperties();
  const count = Number(props.getProperty("HPJRM_CONSECUTIVE_FAILURES") || "0") + 1;
  const exponent = Math.min(8, Math.max(0, count - 1));
  const delay = Math.min(HPJRM_RELAY.maxBackoffMs, HPJRM_RELAY.baseBackoffMs * Math.pow(2, exponent));
  const until = Date.now() + (count >= HPJRM_RELAY.maxConsecutiveFailures ? Math.max(900000, delay) : delay);
  props.setProperties({ HPJRM_CONSECUTIVE_FAILURES: String(count), HPJRM_CIRCUIT_OPEN_UNTIL: String(until),
    HPJRM_LAST_FAILURE: String(reason || "RELAY_FAILURE").slice(0, 100) }, false);
  return { count: count, retry_after: new Date(until).toISOString() };
}
function hpjrmRecordSuccess_() {
  PropertiesService.getScriptProperties().setProperties({
    HPJRM_CONSECUTIVE_FAILURES: "0", HPJRM_CIRCUIT_OPEN_UNTIL: "0", HPJRM_LAST_FAILURE: ""
  }, false);
}
function hpjrmDailyBudget_() {
  const props = PropertiesService.getScriptProperties();
  const day = Utilities.formatDate(new Date(), "America/Havana", "yyyy-MM-dd");
  if (props.getProperty("HPJRM_DAILY_COUNT_DATE") !== day) {
    props.setProperties({ HPJRM_DAILY_COUNT_DATE: day, HPJRM_DAILY_COUNT: "0" }, false);
  }
  return Number(props.getProperty("HPJRM_DAILY_COUNT") || "0");
}
function hpjrmIncrementDailyBudget_() {
  PropertiesService.getScriptProperties().setProperty("HPJRM_DAILY_COUNT", String(hpjrmDailyBudget_() + 1));
}

/** Backoff persistente, circuit breaker y presupuesto diario conservador. */
function pollOperationalInbox() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { skipped: true, reason: "another_run_active" };
  try {
    const openUntil = hpjrmCircuitOpen_();
    if (openUntil) return { skipped: true, reason: "circuit_open", retry_after: new Date(openUntil).toISOString() };
    const dailyCount = hpjrmDailyBudget_();
    if (dailyCount >= HPJRM_RELAY.maxDailyMessages) return { skipped: true, reason: "daily_budget_exhausted", daily_count: dailyCount };
    const config = hpjrmProperties_();
    const labelId = hpjrmLabelId_();
    const query = "in:inbox -label:" + HPJRM_RELAY.label + " newer_than:" + HPJRM_RELAY.maxAgeDays + "d";
    const listed = Gmail.Users.Messages.list("me", {
      q: query, maxResults: Math.min(HPJRM_RELAY.maxMessagesPerRun, HPJRM_RELAY.maxDailyMessages - dailyCount)
    });
    const messages = listed.messages || [];
    let delivered = 0, deferred = 0;
    for (const item of messages) {
      let deferredCounted = false;
      let failureRecorded = false;
      try {
        const message = Gmail.Users.Messages.get("me", item.id, { format: "full" });
        const headers = message.payload && message.payload.headers || [];
        const from = hpjrmHeader_(headers, "From");
        const subject = hpjrmHeader_(headers, "Subject").slice(0, HPJRM_RELAY.maxSubjectChars);
        const received = hpjrmHeader_(headers, "Date");
        const authResults = hpjrmHeader_(headers, "Authentication-Results");
        const plain = hpjrmUnquotedText_(hpjrmPlainText_(message.payload)).slice(0, HPJRM_RELAY.maxBodyChars);
        if (!message.id || !from || !received || !plain.trim()) { deferred++; continue; }
        const payload = {
          message_id: String(message.id), thread_id: String(message.threadId || ""),
          sender: from, received_at: new Date(Number(message.internalDate)).toISOString(),
          subject: subject, body: plain, authentication_results: authResults
        };
        const response = UrlFetchApp.fetch(config.url, {
          method: "post", contentType: "application/json",
          headers: { "x-hpjrm-operational-secret": config.secret },
          payload: JSON.stringify(payload), muteHttpExceptions: true
        });
        hpjrmIncrementDailyBudget_();
        const status = response.getResponseCode();
        let result = null;
        try { result = JSON.parse(response.getContentText()); } catch (_) {}
        if (status === 202 && result && result.accepted === true) {
          Gmail.Users.Messages.modify({ addLabelIds: [labelId] }, "me", item.id);
          delivered++;
          hpjrmRecordSuccess_();
        } else {
          deferred++; deferredCounted = true;
          if (status === 401 || status === 403 || status === 429 || status >= 500) {
            hpjrmRecordFailure_("WORKER_HTTP_" + status);
            failureRecorded = true;
            throw new Error("Worker unavailable or authentication rejected; circuit breaker activated.");
          }
        }
      } catch (error) {
        if (!deferredCounted) deferred++;
        if (!failureRecorded) hpjrmRecordFailure_(String(error && error.message || "RELAY_EXCEPTION"));
        throw new Error("Relay paused after an API or delivery failure: " + String(error && error.message || "RELAY_EXCEPTION"));
      }
    }
    return { examined: messages.length, delivered: delivered, deferred: deferred, daily_count: hpjrmDailyBudget_() };
  } catch (error) {
    const until = hpjrmCircuitOpen_();
    return { stopped: true, reason: String(error && error.message || "RELAY_FAILURE"),
      retry_after: until ? new Date(until).toISOString() : null };
  } finally {
    lock.releaseLock();
  }
}

/** Ejecutar solo tras autorización institucional específica. */
function installOperationalInboxTrigger() {
  const existing = ScriptApp.getProjectTriggers()
    .some(trigger => trigger.getHandlerFunction() === "pollOperationalInbox");
  if (existing) return { installed: false, reason: "trigger_already_exists" };
  ScriptApp.newTrigger("pollOperationalInbox").timeBased().everyMinutes(5).create();
  return { installed: true, interval_minutes: 5 };
}

/** Desactivación manual del trigger, sin borrar mensajes ni etiquetas. */
function removeOperationalInboxTrigger() {
  let removed = 0;
  ScriptApp.getProjectTriggers().forEach(trigger => {
    if (trigger.getHandlerFunction() === "pollOperationalInbox") {
      ScriptApp.deleteTrigger(trigger);
      removed++;
    }
  });
  return { removed: removed };
}
