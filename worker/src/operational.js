import { sendInstitutionalEmail, renderInstitutionalEmail } from "./family.js";
import { queueCriticalAlert, markStaleOutboxUncertain } from "./operational_delivery.js";
import { confirmSenderChallenge } from "./operational_sender_verification.js";
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

const normalize = (value) => String(value || "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const MONTHS = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
  julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10,
  noviembre: 11, diciembre: 12
};

function isoDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

function parseDatePhrase(text, referenceDate) {
  const iso = text.match(/\b(20\d{2})-(0[1-9]|1[0-2])-([0-2]\d|3[01])\b/);
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const named = text.match(/\b([0-3]?\d)\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+de\s+(20\d{2}))?\b/);
  if (named) {
    const month = MONTHS[named[2]];
    let year = named[3] ? Number(named[3]) : Number(referenceDate.slice(0, 4));
    const candidate = isoDate(year, month, Number(named[1]));
    if (!candidate) return null;
    if (!named[3] && candidate < referenceDate) year += 1;
    return isoDate(year, month, Number(named[1]));
  }
  return null;
}

function detectIntent(text) {
  const t = normalize(text);
  if (/\b(suspender|suspension|cerrar|cierre|cancelar la agenda|no asignar|no dar turnos|interrumpir)\b/.test(t)) return "close_service";
  if (/\b(reabrir|reactivar|restablecer|reanudar|abrir nuevamente|retomar)\b/.test(t)) return "reopen_service";
  if (/\b(capacidad|cupo|plazas|turnos disponibles|aumentar|reducir)\b/.test(t) && /\b(capacidad|cupo|plazas|turnos)\b/.test(t)) return "set_capacity";
  if (/\b(vacaciones|ausencia|salio|salió|licencia|fuera de servicio|no estara|no estará)\b/.test(t)) return "specialist_absence";
  return null;
}

function detectService(text, services) {
  const normalized = normalize(text);
  const matches = services.map(service => ({
    id: service.id,
    name: service.name,
    terms: [service.name, service.id.replace(/-/g, " ")]
  })).map(service => ({
    ...service,
    score: service.terms.reduce((best, term) => {
      const n = normalize(term);
      return n && (normalized.includes(n) || n.includes(normalized)) ? Math.max(best, n.length) : best;
    }, 0)
  })).filter(x => x.score > 2).sort((a, b) => b.score - a.score);
  if (!matches.length) return null;
  if (matches.length > 1 && matches[0].score === matches[1].score && matches[0].id !== matches[1].id) return null;
  return { id: matches[0].id, name: matches[0].name };
}

export function interpretOperationalInstruction({ subject = "", body = "", services = [], receivedAt }) {
  const text = (subject + "\n" + body).slice(0, 14000);
  const referenceDate = (receivedAt || new Date().toISOString()).slice(0, 10);
  const intent = detectIntent(text);
  const service = detectService(text, services);
  const normalized = normalize(text);
  const indefinite = /\b(hasta nuevo aviso|hasta nueva orden|sin fecha de reapertura|indefinidamente)\b/.test(normalized);
  const fromMatch = text.match(/\b(?:desde|a partir del|del)\b([\s\S]{0,100})/i);
  const toMatch = text.match(/\bhasta\b([\s\S]{0,100})/i);
  const fromDate = fromMatch ? parseDatePhrase(fromMatch[1], referenceDate) : null;
  const toDate = toMatch ? parseDatePhrase(toMatch[1], referenceDate) : null;
  const hasDateLanguage = /\b(desde|a partir del|hasta|entre|del)\b/.test(normalized);
  const dateFrom = fromDate || (intent === "close_service" || intent === "specialist_absence" ? referenceDate : null);
  const dateTo = indefinite ? null : toDate;
  const needs = [];
  if (!intent) needs.push("No se pudo identificar una operación inequívoca.");
  if (!service) needs.push("No se pudo identificar un único servicio.");
  if (intent === "close_service" && !indefinite && !dateTo) needs.push("Indique la fecha final o escriba «hasta nuevo aviso».");
  if (intent === "specialist_absence" && !dateTo) needs.push("Indique hasta qué fecha dura la ausencia.");
  if (intent === "reopen_service" && !fromDate) needs.push("Indique desde qué fecha debe reabrirse el servicio.");
  if (intent === "set_capacity" && !/\b(?:a|en|de)\s+\d+\s*(?:turnos|plazas|cupos|pacientes)\b/.test(normalized)) needs.push("Indique la nueva capacidad, por ejemplo: 3 plazas por día.");
  const confidence = needs.length === 0 ? 95 : Math.max(15, 70 - needs.length * 18);
  return {
    intent,
    service_id: service?.id || null,
    service_name: service?.name || null,
    date_from: dateFrom,
    date_to: dateTo,
    indefinite,
    capacity: intent === "set_capacity" ? Number(normalized.match(/\b(?:a|en|de)\s+(\d+)\s*(?:turnos|plazas|cupos|pacientes)\b/)?.[1] || 0) || null : null,
    confidence,
    status: needs.length ? "needs_clarification" : "simulated",
    clarification: needs,
    safety_note: "Interpretación preliminar. No modifica agendas ni turnos."
  };
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function extractAddress(value) {
  const match = String(value || "").match(/<([^<>\s]+@[^<>\s]+)>|^\s*([^\s<>]+@[^\s<>]+)\s*$/);
  return (match?.[1] || match?.[2] || "").trim().toLowerCase();
}

// La cabecera de autenticación es solo una señal. La autorización de remitentes
// permanece desactivada hasta completar la verificación independiente de identidad.
export function authenticatedByGoogle(value, sender) {
  const header = String(value || "").replace(/\r?\n[ \t]+/g, " ").trim();
  if (!/^(?:Authentication-Results:\s*)?mx\.google\.com;/i.test(header)) return false;
  // Require DMARC pass and exact From-domain alignment with the parsed sender.
  // Exact alignment is deliberately conservative for the first release.
  const senderDomain = String(sender || "").toLowerCase().split("@").pop();
  const dmarc = header.match(/\bdmarc=pass\b[^;]*\bheader\.from=([a-z0-9.-]+)\b/i);
  return Boolean(senderDomain && dmarc && dmarc[1].toLowerCase() === senderDomain) &&
    /\bspf=pass\b/i.test(header) &&
    /\bdkim=pass\b/i.test(header);
}

export function operationalReplyTemplate(status, interpretation) {
  if (status === "needs_clarification") {
    const questions = Array.isArray(interpretation?.clarification)
      ? interpretation.clarification.slice(0, 4).map(item => String(item).slice(0, 220))
      : ["La instrucción requiere información adicional."];
    const intro = "El mensaje fue recibido, pero no se ha generado una propuesta porque faltan datos o existe alguna ambigüedad.";
    const notice = "Si desea continuar, envíe una nueva comunicación completa al canal institucional, indicando servicio, operación y fechas. No envíe solo el dato pendiente ni incluya datos de pacientes o información clínica.";
    const rendered = renderInstitutionalEmail({
      preheader: "Se necesita una aclaración para continuar.",
      status: "Requiere aclaración",
      title: "Necesitamos precisar su comunicación",
      intro,
      details: questions.map((value, index) => ({ label: "Dato pendiente " + (index + 1), value })),
      notice
    });
    return { template: "clarification", subject: "Aclaración necesaria · HPJRM", ...rendered };
  }
  const rendered = renderInstitutionalEmail({
    preheader: "Su comunicación institucional fue recibida.",
    status: "Recepción confirmada",
    title: "Su comunicación fue recibida",
    intro: "El HPJRM recibió su mensaje. La interpretación inicial quedó registrada para revisión administrativa.",
    details: [{ label: "Estado", value: "Pendiente de revisión. No se ha modificado ninguna agenda ni turno." }],
    notice: "Este mensaje confirma únicamente la recepción. No constituye aprobación ni ejecución de una instrucción."
  });
  return { template: "received", subject: "Comunicación recibida · HPJRM", ...rendered };
}

async function enqueueOperationalReply(db, { messageId, recipient, status, interpretation }) {
  if (!["simulated", "needs_clarification"].includes(status)) return;
  const mail = operationalReplyTemplate(status, interpretation);
  await db.prepare(`
    INSERT OR IGNORE INTO operational_mail_outbox
      (id, source_message_id, recipient_email, template_key, subject, text_body, html_body)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(), messageId, recipient, mail.template,
    mail.subject, mail.text, mail.html
  ).run();
}

export async function processOperationalMailOutbox(env) {
  if (!env.DB) return { processed: 0, failed: 0 };
  const uncertainMail = await markStaleOutboxUncertain(env, "operational_mail_outbox");
  if (uncertainMail) await queueCriticalAlert(env, "operational-mail-uncertain", "OPERATIONAL_MAIL_DELIVERY_OUTCOME_UNKNOWN");
  const due = await env.DB.prepare(`
    SELECT id, recipient_email, subject, text_body, html_body, attempt_count
    FROM operational_mail_outbox
    WHERE status IN ('queued','failed') AND scheduled_at<=CURRENT_TIMESTAMP
      AND attempt_count<4
    ORDER BY scheduled_at LIMIT 10
  `).all();
  let processed = 0, failed = 0;
  for (const row of due.results || []) {
    const claim = await env.DB.prepare(`
      UPDATE operational_mail_outbox SET status='sending',scheduled_at=CURRENT_TIMESTAMP
      WHERE id=? AND status IN ('queued','failed') AND attempt_count<4
    `).bind(row.id).run();
    if (claim.meta?.changes !== 1) continue;
    try {
      await sendInstitutionalEmail(env, {
        to: row.recipient_email, subject: row.subject,
        text: row.text_body, html: row.html_body
      });
      await env.DB.prepare(`
        UPDATE operational_mail_outbox
        SET status='sent', sent_at=CURRENT_TIMESTAMP,
            attempt_count=attempt_count+1, last_error_code=NULL
        WHERE id=? AND status='sending'
      `).bind(row.id).run();
      processed++;
    } catch (error) {
      await env.DB.prepare(`
        UPDATE operational_mail_outbox
        SET status='failed', attempt_count=attempt_count+1,
            last_error_code=?, scheduled_at=datetime('now','+30 minutes')
        WHERE id=? AND status='sending'
      `).bind(String(error?.message || "DELIVERY_ERROR").slice(0, 80), row.id).run();
      if (Number(row.attempt_count || 0) >= 3) await queueCriticalAlert(env, "operational-mail-" + row.id, "OPERATIONAL_MAIL_DELIVERY_EXHAUSTED");
      failed++;
    }
  }
  return { processed, failed };
}

export async function ingestOperationalMessage(request, env) {
  if (!env.DB || !env.OPERATIONAL_INGEST_SECRET) return json({ error: "Operational inbox unavailable." }, 503);
  const supplied = request.headers.get("x-hpjrm-operational-secret") || "";
  if (!constantTimeEqual(supplied, env.OPERATIONAL_INGEST_SECRET)) return json({ error: "Unauthorized." }, 401);

  const raw = await request.text();
  if (raw.length > 20000) return json({ error: "Payload too large." }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: "Invalid JSON." }, 400); }

  const messageId = String(body.message_id || "");
  const sender = extractAddress(body.sender);
  const receivedAt = String(body.received_at || "");
  const subject = String(body.subject || "").slice(0, 180);
  const instruction = String(body.body || "").trim();
  if (!/^[A-Za-z0-9_-]{8,200}$/.test(messageId) || !sender ||
      !/^\d{4}-\d{2}-\d{2}T/.test(receivedAt) || !instruction || instruction.length > 12000) {
    return json({ error: "Invalid message fields." }, 400);
  }

  const authPassed = authenticatedByGoogle(body.authentication_results, sender);
  const verificationMatch = instruction.match(/^VERIFICAR\s+([A-F0-9]{24})$/i);
  if (verificationMatch) {
    if (!authPassed) return json({ accepted: false, status: "email_authentication_failed" }, 202);
    const verification = await confirmSenderChallenge(env.DB, {
      email: sender, code: verificationMatch[1].toUpperCase(), messageId
    });
    return json({ accepted: true, verification: verification.status }, 202);
  }
  const authorized = authPassed ? await env.DB.prepare(`
    SELECT role, service_scope_json, permissions_json
    FROM operational_authorized_senders
    WHERE sender_email = ? COLLATE NOCASE AND active = 1
      AND verification_status = 'verified' AND revoked_at IS NULL
  `).bind(sender).first() : null;

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sender + "\n" + subject + "\n" + instruction));
  const messageHash = [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, "0")).join("");
  const existing = await env.DB.prepare("SELECT message_id FROM operational_inbox_messages WHERE message_id=?").bind(messageId).first();
  if (existing) return json({ accepted: true, duplicate: true, status: "duplicate" }, 202);

  let interpretation = null;
  let status = "unauthorized";
  let errorCode = !authPassed ? "EMAIL_AUTHENTICATION_FAILED" : "SENDER_NOT_AUTHORIZED";
  if (authorized) {
    const services = await env.DB.prepare("SELECT id, name FROM service_catalog WHERE active=1").all();
    interpretation = interpretOperationalInstruction({
      subject, body: instruction, services: services.results || [], receivedAt
    });
    let permissions = [];
    let serviceScope = [];
    try { permissions = JSON.parse(authorized.permissions_json || "[]"); } catch {}
    try { serviceScope = JSON.parse(authorized.service_scope_json || "[]"); } catch {}
    const clarificationOnly = interpretation.status === "needs_clarification";
    const permissionGranted = Array.isArray(permissions) &&
      (clarificationOnly
        ? (permissions.includes("read") || (interpretation.intent && permissions.includes(interpretation.intent)))
        : permissions.includes(interpretation.intent));
    const scopeGranted = authorized.role === "master" ||
      (interpretation.service_id
        ? (Array.isArray(serviceScope) && serviceScope.includes(interpretation.service_id))
        : clarificationOnly && Array.isArray(permissions) && permissions.includes("read"));
    if (!permissionGranted || !scopeGranted) {
      status = "unauthorized";
      errorCode = "SENDER_PERMISSION_DENIED";
    } else {
      status = interpretation.status;
      errorCode = null;
    }
  }

  await env.DB.prepare(`
    INSERT INTO operational_inbox_messages
      (message_id, thread_id, sender_email, sender_authentication, received_at,
       message_hash, processing_status, intent, service_id, date_from, date_to,
       confidence, interpretation_json, error_code, processed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
  `).bind(
    messageId, String(body.thread_id || "").slice(0, 200), sender,
    authPassed ? "verified" : "rejected", receivedAt, messageHash, status,
    interpretation?.intent || null, interpretation?.service_id || null,
    interpretation?.date_from || null, interpretation?.date_to || null,
    interpretation?.confidence ?? null,
    interpretation ? JSON.stringify(interpretation) : null, errorCode
  ).run();

  let actionRecorded = false;
  if (authorized && status === "simulated" && interpretation?.status === "simulated" && interpretation.intent && interpretation.service_id) {
    const actionId = crypto.randomUUID();
    const idempotencyKey = [...new Uint8Array(await crypto.subtle.digest(
      "SHA-256", new TextEncoder().encode(messageId + ":" + interpretation.intent)
    ))].map(v => v.toString(16).padStart(2, "0")).join("");
    await env.DB.prepare(`
      INSERT OR IGNORE INTO operational_actions
        (id, message_id, action_type, service_id, parameters_json, status, idempotency_key, result_summary)
      VALUES (?, ?, ?, ?, ?, 'simulated', ?, ?)
    `).bind(
      actionId, messageId, interpretation.intent, interpretation.service_id,
      JSON.stringify(interpretation), idempotencyKey,
      "Propuesta registrada. No se modificó la agenda ni se notificó a pacientes."
    ).run();
    await env.DB.prepare(`
      INSERT INTO operational_audit
        (id, message_id, action_id, actor_type, actor_ref, event_type, details_json)
      VALUES (?, ?, ?, 'system', ?, 'interpretation_simulated', ?)
    `).bind(
      crypto.randomUUID(), messageId, actionId, sender,
      JSON.stringify({ confidence: interpretation.confidence, service_id: interpretation.service_id, intent: interpretation.intent })
    ).run();
    actionRecorded = true;
  }

  if (authorized && ["simulated", "needs_clarification"].includes(status)) {
    await enqueueOperationalReply(env.DB, {
      messageId, recipient: sender, status, interpretation
    });
  }

  return json({
    accepted: true, duplicate: false, status,
    sender_authorized: Boolean(authorized),
    action_recorded: actionRecorded,
    interpretation
  }, 202);
}
