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
  maxAgeDays: 14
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
  const mime = String(payload.mimeType || "").toLowerCase();
  if (mime === "text/plain") return hpjrmDecodePart_(payload);
  const parts = payload.parts || [];
  for (const part of parts) {
    const nested = hpjrmPlainText_(part);
    if (nested) return nested;
  }
  return "";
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
function pollOperationalInbox() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { skipped: true, reason: "another_run_active" };
  try {
    const config = hpjrmProperties_();
    const labelId = hpjrmLabelId_();
    const query = "in:anywhere -label:" + HPJRM_RELAY.label +
      " newer_than:" + HPJRM_RELAY.maxAgeDays + "d";
    const listed = Gmail.Users.Messages.list("me", {
      q: query,
      maxResults: HPJRM_RELAY.maxMessagesPerRun
    });
    const messages = listed.messages || [];
    let delivered = 0;
    let deferred = 0;
    for (const item of messages) {
      try {
        const message = Gmail.Users.Messages.get("me", item.id, { format: "full" });
        const headers = message.payload && message.payload.headers || [];
        const from = hpjrmHeader_(headers, "From");
        const subject = hpjrmHeader_(headers, "Subject").slice(0, HPJRM_RELAY.maxSubjectChars);
        const received = hpjrmHeader_(headers, "Date");
        const authResults = hpjrmHeader_(headers, "Authentication-Results");
        const plain = hpjrmPlainText_(message.payload).slice(0, HPJRM_RELAY.maxBodyChars);
        if (!message.id || !from || !received || !plain.trim()) {
          deferred++;
          continue;
        }
        const payload = {
          message_id: String(message.id),
          thread_id: String(message.threadId || ""),
          sender: from,
          received_at: new Date(Number(message.internalDate)).toISOString(),
          subject: subject,
          body: plain,
          authentication_results: authResults
        };
        const response = UrlFetchApp.fetch(config.url, {
          method: "post",
          contentType: "application/json",
          headers: { "x-hpjrm-operational-secret": config.secret },
          payload: JSON.stringify(payload),
          muteHttpExceptions: true
        });
        const status = response.getResponseCode();
        let result = null;
        try { result = JSON.parse(response.getContentText()); } catch (_) {}
        if (status === 202 && result && result.accepted === true) {
          Gmail.Users.Messages.modify({ addLabelIds: [labelId] }, "me", item.id);
          delivered++;
        } else {
          deferred++;
          if (status === 401 || status === 403) {
            throw new Error("Relay authentication rejected; stop batch.");
          }
          if (status === 429 || status >= 500) {
            throw new Error("Worker temporarily unavailable; stop batch for safe retry.");
          }
        }
      } catch (error) {
        deferred++;
        if (/authentication rejected|temporarily unavailable/i.test(String(error))) throw error;
      }
    }
    return { examined: messages.length, delivered: delivered, deferred: deferred };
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
