/**
 * Puente de correo institucional HPJRM.
 *
 * Despliegue: Aplicación web, ejecutar como el propietario de la cuenta
 * docenciahpjrm@gmail.com. El acceso público solo queda protegido por el
 * secreto compartido; no se debe publicar ni registrar ese secreto.
 *
 * Propiedades del proyecto (Configuración del proyecto > Propiedades de secuencia):
 *   HPJRM_RELAY_SECRET = mismo secreto configurado en Cloudflare Worker
 *   HPJRM_EXPECTED_SENDER = docenciahpjrm@gmail.com
 */
function doPost(e) {
  try {
    const props = PropertiesService.getScriptProperties();
    const expectedSecret = props.getProperty("HPJRM_RELAY_SECRET") || "";
    const expectedSender = (props.getProperty("HPJRM_EXPECTED_SENDER") || "").toLowerCase();
    const actualSender = (Session.getEffectiveUser().getEmail() || "").toLowerCase();
    const data = JSON.parse((e && e.postData && e.postData.contents) || "{}");

    if (!expectedSecret || !constantTimeEqual(String(data.secret || ""), expectedSecret)) {
      return jsonOutput({ ok: false, error: "UNAUTHORIZED" });
    }
    if (!expectedSender || expectedSender !== "docenciahpjrm@gmail.com" ||
        actualSender !== expectedSender || String(data.from || "").toLowerCase() !== expectedSender) {
      return jsonOutput({ ok: false, error: "SENDER_NOT_AUTHORIZED" });
    }

    const to = String(data.to || "").trim();
    const subject = String(data.subject || "").trim();
    const text = String(data.text || "");
    const html = String(data.html || "");
    if (!/^[^\\s@,;]+@[^\\s@,;]+\\.[^\\s@,;]{2,}$/.test(to) ||
        to.length > 254 || !subject || subject.length > 180 ||
        !text || text.length > 20000 || html.length > 50000) {
      return jsonOutput({ ok: false, error: "INVALID_MESSAGE" });
    }

    GmailApp.sendEmail(to, subject, text, {
      htmlBody: html || undefined,
      name: "HPJRM en línea",
      replyTo: "docenciahpjrm@gmail.com"
    });
    return jsonOutput({ ok: true });
  } catch (err) {
    // No registrar cuerpos, destinatarios, datos personales ni secretos.
    console.error("HPJRM mail relay error: " + String(err && err.message || "SEND_FAILED"));
    return jsonOutput({ ok: false, error: "SEND_FAILED" });
  }
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function jsonOutput(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
