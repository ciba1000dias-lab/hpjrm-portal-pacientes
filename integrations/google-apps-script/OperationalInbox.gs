/**
 * Receptor autónomo de instrucciones operativas HPJRM.
 * Requiere autorización inicial de Gmail y configuración de dos propiedades.
 */
function setupOperationalInbox() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty("HPJRM_OPERATIONAL_API_URL") ||
      !props.getProperty("HPJRM_OPERATIONAL_SECRET")) {
    throw new Error("Faltan HPJRM_OPERATIONAL_API_URL o HPJRM_OPERATIONAL_SECRET.");
  }
  props.setProperty("HPJRM_OPERATIONAL_START_MS", String(Date.now()));
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === "pollOperationalInbox")
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("pollOperationalInbox").timeBased().everyMinutes(5).create();
  return "Receptor instalado. La lectura comenzará con los mensajes recibidos desde este momento.";
}

function pollOperationalInbox() {
  const props = PropertiesService.getScriptProperties();
  const api = props.getProperty("HPJRM_OPERATIONAL_API_URL") || "";
  const secret = props.getProperty("HPJRM_OPERATIONAL_SECRET") || "";
  const startMs = Number(props.getProperty("HPJRM_OPERATIONAL_START_MS") || 0);
  if (!api || !secret || !startMs) throw new Error("El receptor no está inicializado.");

  const executionStartMs = Date.now();
  const query = "in:inbox to:hpjrmenlinea@gmail.com after:" + Math.floor(startMs / 1000);
  let submitted = 0;
  let scanned = 0;
  // Paginación por bloques; límite de ejecución para no agotar la cuota de Apps Script.
  for (let offset = 0; ; offset += 100) {
    const threads = GmailApp.search(query, offset, 100);
    scanned += threads.length;
    if (!threads.length) break;
    for (const thread of threads) {
      for (const message of thread.getMessages()) {
        if (message.getDate().getTime() < startMs) continue;
        const payload = {
          message_id: message.getId(),
          thread_id: thread.getId(),
          sender: message.getFrom(),
          received_at: message.getDate().toISOString(),
          subject: message.getSubject().slice(0, 180),
          body: message.getPlainBody().slice(0, 12000),
          authentication_results: extractAuthenticationResults_(message.getRawContent())
        };
        const response = UrlFetchApp.fetch(api, {
          method: "post",
          contentType: "application/json",
          headers: { "x-hpjrm-operational-secret": secret },
          payload: JSON.stringify(payload),
          muteHttpExceptions: true
        });
        const status = response.getResponseCode();
        if (status >= 200 && status < 300) submitted++;
        else console.warn("HPJRM operational inbox rejected message; HTTP " + status);
      }
    }
    if (threads.length < 100 || Date.now() - executionStartMs > 4 * 60 * 1000) break;
  }
  return { submitted: submitted, scanned_threads: scanned };
}

function extractAuthenticationResults_(raw) {
  const headerBlock = String(raw || "").split(/\r?\n\r?\n/)[0] || "";
  const unfolded = headerBlock.replace(/\r?\n[ \t]+/g, " ");
  // Solo se transmite la primera cabecera insertada por el servidor receptor.
  // Nunca se combinan resultados de autenticación aportados por el remitente.
  const match = unfolded.match(/^Authentication-Results:\s*mx\.google\.com;[^\r\n]*/im);
  return match ? match[0].slice(0, 2000) : "";
}
