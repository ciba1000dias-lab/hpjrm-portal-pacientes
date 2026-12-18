import { decryptPrivatePayload, sendInstitutionalEmail, renderInstitutionalEmail } from "./family.js";

const jsonSafe = value => String(value || "").slice(0, 100);

async function hmacToken(secret, keyText) {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("RESCHEDULE_OFFER_SECRET_MISSING");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(keyText)));
  return [...signature].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function havanaDate() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Havana", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const get = key => parts.find(part => part.type === key)?.value;
  return get("year") + "-" + get("month") + "-" + get("day");
}

function dateLabel(value) {
  return new Intl.DateTimeFormat("es-CU", { dateStyle: "long", timeZone: "UTC" })
    .format(new Date(value + "T12:00:00Z"));
}

async function deliverOffer(env, row) {
  const data = await env.DB.prepare(`
    SELECT o.id, o.idempotency_key, o.status AS offer_status, o.expires_at,
           o.previous_date, o.proposed_date, o.proposed_time, a.service_name_snapshot,
           p.encrypted_payload
    FROM appointment_reschedule_offers o
    JOIN appointment_requests a ON a.id=o.appointment_id
    JOIN appointment_private_data p ON p.appointment_id=a.id
    WHERE o.id=? AND a.id=?
  `).bind(row.offer_id, row.appointment_id).first();
  if (!data || data.offer_status !== "offered" || Date.parse(data.expires_at) <= Date.now()) {
    await env.DB.prepare("UPDATE reschedule_offer_outbox SET status='cancelled' WHERE id=? AND status='sending'")
      .bind(row.id).run();
    return;
  }
  const payload = await decryptPrivatePayload(env, data.encrypted_payload);
  const channel = payload?.contact?.channel;
  const token = await hmacToken(env.RESCHEDULE_OFFER_SECRET, data.idempotency_key);
  const base = (env.PUBLIC_PORTAL_URL || "https://ciba1000dias-lab.github.io/hpjrm-portal-pacientes").replace(/\/$/, "");
  const link = base + "/reprogramacion.html?token=" + encodeURIComponent(token);
  const details = [
    { label: "Servicio", value: data.service_name_snapshot },
    { label: "Fecha anterior", value: dateLabel(data.previous_date || "") },
    { label: "Nueva fecha propuesta", value: dateLabel(data.proposed_date) },
    { label: "Hora propuesta", value: data.proposed_time || "Hora de referencia" },
    { label: "Responder antes de", value: new Date(data.expires_at).toLocaleString("es-CU", { timeZone: "America/Havana" }) }
  ];
  const rendered = renderInstitutionalEmail({
    preheader: "Tiene una propuesta de reprogramación del HPJRM.",
    status: "Propuesta de reprogramación",
    title: "Revise una nueva fecha para su turno",
    intro: "Por una modificación organizativa del servicio, se propone cambiar la fecha de su turno. La nueva fecha no se aplicará hasta que usted la acepte.",
    details,
    notice: "Abra el enlace para aceptar la nueva fecha o cancelar el turno. Si no responde antes del vencimiento, el turno original se mantiene. No comparta este enlace."
  });
  if (channel === "email" && payload.contact.email) {
    const html = rendered.html.replace("</body>", '<p><a href="' + link.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '">Revisar propuesta</a></p></body>');
    const text = rendered.text + "\n\nRevise y responda aquí: " + link;
    await sendInstitutionalEmail(env, {
      to: payload.contact.email,
      subject: "Propuesta de reprogramación · HPJRM",
      text, html
    });
    return;
  }
  if (channel === "telegram" && payload.contact.telegram_chat_id && env.TELEGRAM_BOT_TOKEN) {
    const message = "HPJRM: tiene una propuesta de reprogramación. Servicio: " +
      data.service_name_snapshot + ". Nueva fecha: " + dateLabel(data.proposed_date) +
      ". Hora: " + (data.proposed_time || "referencia") + ". Revise y responda: " + link;
    const response = await fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: payload.contact.telegram_chat_id, text: message, disable_web_page_preview: true })
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.ok) throw new Error("TELEGRAM_OFFER_DELIVERY_FAILED");
    return;
  }
  throw new Error("OFFER_CONTACT_UNAVAILABLE");
}

export async function markStaleOutboxUncertain(env, table) {
  const allowed = new Set(['operational_mail_outbox','reschedule_offer_outbox','operational_digest_outbox','operational_alert_outbox']);
  if (!allowed.has(table) || !env.DB) return 0;
  const changed = await env.DB.prepare(`UPDATE ${table} SET status='uncertain', attempt_count=MIN(attempt_count+1,4), last_error_code='DELIVERY_OUTCOME_UNKNOWN' WHERE status='sending' AND scheduled_at<datetime('now','-10 minutes')`).run();
  return Number(changed.meta?.changes || 0);
}
export async function queueCriticalAlert(env, key, detail) {
  if (typeof env.OPERATIONAL_ALERT_EMAIL !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.OPERATIONAL_ALERT_EMAIL)) return;
  await env.DB.prepare("INSERT OR IGNORE INTO operational_alert_outbox (id,alert_key,recipient_email,subject,text_body) VALUES(?,?,?,?,?)")
    .bind("alert-" + key, key, env.OPERATIONAL_ALERT_EMAIL, "ALERTA OPERATIVA HPJRM",
      "El sistema detectó un fallo persistente en una cola operativa.\nReferencia técnica: " + jsonSafe(detail) + "\nRevise el panel administrativo. No se incluyen datos personales ni clínicos.").run();
}

export async function processOperationalAlertOutbox(env) {
  if (!env.DB) return { processed: 0, failed: 0 };
  await markStaleOutboxUncertain(env, "operational_alert_outbox");
  const rows = await env.DB.prepare("SELECT id,recipient_email,subject,text_body FROM operational_alert_outbox WHERE status IN ('queued','failed') AND scheduled_at<=CURRENT_TIMESTAMP AND attempt_count<4 ORDER BY scheduled_at LIMIT 5").all();
  let processed = 0, failed = 0;
  for (const row of rows.results || []) {
    const claim = await env.DB.prepare("UPDATE operational_alert_outbox SET status='sending',scheduled_at=CURRENT_TIMESTAMP WHERE id=? AND status IN ('queued','failed') AND attempt_count<4").bind(row.id).run();
    if (claim.meta?.changes !== 1) continue;
    try {
      const rendered = renderInstitutionalEmail({ preheader: "Alerta técnica del Puesto de Mando HPJRM.", status: "Alerta operativa", title: "Requiere revisión administrativa", intro: row.text_body, notice: "Alerta técnica sin datos de pacientes. No ejecutar cambios automáticos como respuesta a este aviso." });
      await sendInstitutionalEmail(env, { to: row.recipient_email, subject: row.subject, text: row.text_body, html: rendered.html });
      await env.DB.prepare("UPDATE operational_alert_outbox SET status='sent',sent_at=CURRENT_TIMESTAMP,attempt_count=attempt_count+1,last_error_code=NULL WHERE id=? AND status='sending'").bind(row.id).run();
      processed++;
    } catch (error) {
      await env.DB.prepare("UPDATE operational_alert_outbox SET status='uncertain',attempt_count=MIN(attempt_count+1,4),last_error_code='DELIVERY_OUTCOME_UNKNOWN' WHERE id=? AND status='sending'").bind(row.id).run();
      failed++;
    }
  }
  return { processed, failed };
}
export async function enqueueRescheduleOffer(db, offerId, appointmentId) {
  await db.prepare(`
    INSERT OR IGNORE INTO reschedule_offer_outbox(id, offer_id, appointment_id)
    VALUES(?,?,?)
  `).bind("offer-delivery-" + offerId, offerId, appointmentId).run();
}

export async function processRescheduleOfferOutbox(env) {
  if (!env.DB) return { processed: 0, failed: 0 };
  await env.DB.prepare(`
    INSERT OR IGNORE INTO reschedule_offer_outbox(id,offer_id,appointment_id)
    SELECT "offer-delivery-" || o.id, o.id, o.appointment_id
    FROM appointment_reschedule_offers o
    WHERE o.status="offered" AND o.expires_at>CURRENT_TIMESTAMP
  `).run();
  const uncertainOffers = await markStaleOutboxUncertain(env, "reschedule_offer_outbox");
  if (uncertainOffers) await queueCriticalAlert(env, "offer-delivery-uncertain", "OFFER_DELIVERY_OUTCOME_UNKNOWN");
  const due = await env.DB.prepare(`
    SELECT id, offer_id, appointment_id, attempt_count FROM reschedule_offer_outbox
    WHERE status IN ('queued','failed') AND scheduled_at<=CURRENT_TIMESTAMP AND attempt_count<4
    ORDER BY scheduled_at LIMIT 10
  `).all();
  let processed = 0, failed = 0;
  for (const row of due.results || []) {
    const claim = await env.DB.prepare(`
      UPDATE reschedule_offer_outbox SET status='sending',scheduled_at=CURRENT_TIMESTAMP
      WHERE id=? AND status IN ('queued','failed') AND attempt_count<4
    `).bind(row.id).run();
    if (claim.meta?.changes !== 1) continue;
    try {
      await deliverOffer(env, row);
      await env.DB.prepare(`
        UPDATE reschedule_offer_outbox SET status='sent', sent_at=CURRENT_TIMESTAMP,
          attempt_count=attempt_count+1, last_error_code=NULL WHERE id=? AND status='sending'
      `).bind(row.id).run();
      processed++;
    } catch (error) {
      await env.DB.prepare(`
        UPDATE reschedule_offer_outbox SET status='uncertain', attempt_count=MIN(attempt_count+1,4),
          last_error_code='DELIVERY_OUTCOME_UNKNOWN' WHERE id=? AND status='sending'
      `).bind(row.id).run();
      await queueCriticalAlert(env, "offer-delivery-" + row.id, "OFFER_DELIVERY_OUTCOME_UNKNOWN");
      failed++;
    }
  }
  return { processed, failed };
}

export async function enqueueDailyOperationalDigest(env) {
  if (!env.DB || typeof env.OPERATIONAL_ALERT_EMAIL !== "string" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.OPERATIONAL_ALERT_EMAIL)) return { queued: false };
  const day = havanaDate();
  const [messages, actions, failedMail, failedOffers, pendingOffers, uncertainMail, uncertainOffers, uncertainDigests, uncertainAlerts] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS n FROM operational_inbox_messages WHERE date(received_at)=?").bind(day).first(),
    env.DB.prepare("SELECT processing_status,COUNT(*) AS n FROM operational_inbox_messages WHERE date(received_at)=? GROUP BY processing_status").bind(day).all(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM operational_mail_outbox WHERE status='failed' AND attempt_count>=4").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM reschedule_offer_outbox WHERE status='failed' AND attempt_count>=4").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM appointment_reschedule_offers WHERE status='offered'").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM operational_mail_outbox WHERE status='uncertain'").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM reschedule_offer_outbox WHERE status='uncertain'").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM operational_digest_outbox WHERE status='uncertain'").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM operational_alert_outbox WHERE status='uncertain'").first()
  ]);
  const states = (actions.results || []).map(row => row.processing_status + ": " + row.n);
  const text = [
    "PUESTO DE MANDO HPJRM · RESUMEN OPERATIVO",
    "Fecha: " + day,
    "Correos recibidos: " + (messages?.n || 0),
    "Estados: " + (states.join("; ") || "Sin actividad"),
    "Correos operativos agotados: " + (failedMail?.n || 0),
    "Entregas de reprogramación agotadas: " + (failedOffers?.n || 0),
    "Entregas con resultado incierto (correo/ofertas/resumen/alertas): " +
      [uncertainMail, uncertainOffers, uncertainDigests, uncertainAlerts].reduce((sum, item) => sum + Number(item?.n || 0), 0),
    "Ofertas familiares pendientes de respuesta: " + (pendingOffers?.n || 0),
    "",
    "Resumen administrativo sin datos identificativos ni clínicos. Las propuestas no equivalen a cambios ejecutados."
  ].join("\n");
  const result = await env.DB.prepare(`
    INSERT OR IGNORE INTO operational_digest_outbox
      (id,digest_date,recipient_email,subject,text_body)
    VALUES(?,?,?,?,?)
  `).bind("daily-digest-" + day, day, env.OPERATIONAL_ALERT_EMAIL,
    "Resumen operativo HPJRM · " + day, text).run();
  return { queued: result.meta?.changes === 1, date: day };
}

export async function processOperationalDigestOutbox(env) {
  if (!env.DB) return { processed: 0, failed: 0 };
  const uncertainDigests = await markStaleOutboxUncertain(env, "operational_digest_outbox");
  if (uncertainDigests) await queueCriticalAlert(env, "digest-delivery-uncertain", "DIGEST_DELIVERY_OUTCOME_UNKNOWN");
  const rows = await env.DB.prepare(`
    SELECT id,recipient_email,subject,text_body FROM operational_digest_outbox
    WHERE status IN ('queued','failed') AND scheduled_at<=CURRENT_TIMESTAMP AND attempt_count<4
    ORDER BY scheduled_at LIMIT 5
  `).all();
  let processed = 0, failed = 0;
  for (const row of rows.results || []) {
    const claim = await env.DB.prepare("UPDATE operational_digest_outbox SET status='sending',scheduled_at=CURRENT_TIMESTAMP WHERE id=? AND status IN ('queued','failed') AND attempt_count<4").bind(row.id).run();
    if (claim.meta?.changes !== 1) continue;
    try {
      const rendered = renderInstitutionalEmail({
        preheader: "Resumen diario del Puesto de Mando.",
        status: "Resumen operativo",
        title: "Actividad institucional del día",
        intro: row.text_body,
        notice: "Mensaje automático de uso interno. No contiene datos de pacientes."
      });
      await sendInstitutionalEmail(env, { to: row.recipient_email, subject: row.subject, text: row.text_body, html: rendered.html });
      await env.DB.prepare("UPDATE operational_digest_outbox SET status='sent',sent_at=CURRENT_TIMESTAMP,attempt_count=attempt_count+1,last_error_code=NULL WHERE id=? AND status='sending'").bind(row.id).run();
      processed++;
    } catch (error) {
      await env.DB.prepare("UPDATE operational_digest_outbox SET status='uncertain',attempt_count=MIN(attempt_count+1,4),last_error_code='DELIVERY_OUTCOME_UNKNOWN' WHERE id=? AND status='sending'").bind(row.id).run();
      await queueCriticalAlert(env, "digest-delivery-" + row.id, "DIGEST_DELIVERY_OUTCOME_UNKNOWN");
      failed++;
    }
  }
  return { processed, failed };
}
