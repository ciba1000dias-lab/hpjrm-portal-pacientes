import { requireAdmin } from "./admin.js";
import { decryptPrivatePayload, sendInstitutionalEmail, renderInstitutionalEmail } from "./family.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }
});
const DECISIONS = {
  family_right: "Lo sentimos, usted tiene la razón.",
  not_family_right: "Lo sentimos, usted no tiene la razón."
};
const encoder = new TextEncoder();
async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function cubaDeadline(requestedAt) {
  const source = new Date(String(requestedAt).replace(" ", "T") + "Z");
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Havana", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(source);
  const get = (type) => Number(dateParts.find((part) => part.type === type)?.value);
  const target = { year: get("year"), month: get("month"), day: get("day") + 1, hour: 8, minute: 0, second: 0 };
  const normalize = new Date(Date.UTC(target.year, target.month - 1, target.day));
  target.year = normalize.getUTCFullYear(); target.month = normalize.getUTCMonth() + 1; target.day = normalize.getUTCDate();
  let guess = Date.UTC(target.year, target.month - 1, target.day, 8, 0, 0);
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Havana", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date(guess));
    const part = (type) => Number(parts.find((item) => item.type === type)?.value);
    const represented = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
    const desired = Date.UTC(target.year, target.month - 1, target.day, 8, 0, 0);
    guess += desired - represented;
  }
  return new Date(guess).toISOString().replace("T", " ").slice(0, 19);
}
async function audit(db, admin, action, requestId) {
  await db.prepare(`INSERT INTO access_audit
    (id, actor_type, actor_ref_hash, action, resource_type, resource_id, outcome)
    VALUES (?, 'staff', ?, ?, 'support_request', ?, 'success')`)
    .bind(crypto.randomUUID(), await sha256(admin.user_id), action, requestId).run();
}
export async function adminSupportComplaints(request, env) {
  const admin = await requireAdmin(request, env);
  if (!admin) return json({ error: "La sesión ha caducado. Inicie sesión nuevamente." }, 401);
  if (admin.must_change_password) return json({ error: "Debe cambiar la contraseña antes de continuar." }, 403);
  if (!env.DB || !env.PII_ENCRYPTION_KEY) return json({ error: "El módulo no está disponible." }, 503);
  const rows = await env.DB.prepare(`SELECT s.id, s.status, s.requested_at, s.due_at, s.email_status,
      r.decision, r.response_text, r.responded_at, r.response_email_status,
      s.encrypted_payload
    FROM support_requests s
    LEFT JOIN support_resolutions r ON r.support_request_id=s.id
    WHERE s.request_type='complaint'
    ORDER BY CASE WHEN s.status IN ('received','under_review') THEN 0 ELSE 1 END,
      COALESCE(s.due_at, s.requested_at) ASC
    LIMIT 200`).all();
  const complaints = [];
  for (const row of rows.results || []) {
    const payload = await decryptPrivatePayload(env, row.encrypted_payload);
    const dueAt = row.due_at || cubaDeadline(row.requested_at);
    const overdue = row.status !== "answered" && row.status !== "closed" && Date.parse(dueAt.replace(" ", "T") + "Z") < Date.now();
    complaints.push({
      id: row.id, status: row.status, received_at: row.requested_at, due_at: dueAt,
      overdue, email_status: row.email_status, full_name: payload.full_name || "",
      email: payload.email || "", message: payload.message || "",
      decision: row.decision || null, decision_label: row.decision ? DECISIONS[row.decision] : null,
      response_text: row.response_text || null, responded_at: row.responded_at || null,
      response_email_status: row.response_email_status || null
    });
  }
  await audit(env.DB, admin, "support_complaints_viewed", "list");
  return json({ complaints, total: complaints.length });
}
export async function adminRespondToComplaint(request, env, requestId) {
  const admin = await requireAdmin(request, env);
  if (!admin) return json({ error: "La sesión ha caducado. Inicie sesión nuevamente." }, 401);
  if (admin.must_change_password) return json({ error: "Debe cambiar la contraseña antes de continuar." }, 403);
  if (!env.DB || !env.PII_ENCRYPTION_KEY) return json({ error: "El módulo no está disponible." }, 503);
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) return json({ error: "Identificador inválido." }, 400);
  const body = await request.json().catch(() => null);
  const existing = await env.DB.prepare(`SELECT r.*, s.encrypted_payload, s.request_type
    FROM support_resolutions r JOIN support_requests s ON s.id=r.support_request_id
    WHERE r.support_request_id=?`).bind(requestId).first();
  let resolution = existing;
  let payload;
  if (existing) {
    payload = await decryptPrivatePayload(env, existing.encrypted_payload);
    if (existing.response_email_status === "sent") return json({ error: "La respuesta ya fue enviada a la familia." }, 409);
    if (existing.response_email_status === "uncertain") return json({ error: "La entrega del correo no pudo confirmarse. Verifique primero las bandejas de correo antes de autorizar otro envío, para evitar duplicados." }, 409);
  } else {
    const requestRow = await env.DB.prepare("SELECT id, request_type, status, requested_at, due_at, encrypted_payload FROM support_requests WHERE id=?").bind(requestId).first();
    if (!requestRow || requestRow.request_type !== "complaint") return json({ error: "No se encontró la reclamación." }, 404);
    if (!["received","under_review"].includes(requestRow.status)) return json({ error: "La reclamación ya fue respondida o cerrada." }, 409);
    if (!body || !Object.hasOwn(DECISIONS, body.decision) || typeof body.response_text !== "string" ||
        body.response_text.trim().length < 20 || body.response_text.trim().length > 5000) {
      return json({ error: "Seleccione la decisión institucional y redacte una respuesta de 20 a 5000 caracteres." }, 400);
    }
    payload = await decryptPrivatePayload(env, requestRow.encrypted_payload);
    if (!payload.email) return json({ error: "La solicitud no contiene un correo válido para notificar la respuesta." }, 409);
    const dueAt = requestRow.due_at || cubaDeadline(requestRow.requested_at);
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO support_resolutions
        (id, support_request_id, decision, response_text, due_at, response_email_status, responded_by)
        VALUES (?, ?, ?, ?, ?, 'pending', ?)`)
        .bind(id, requestId, body.decision, body.response_text.trim(), dueAt, admin.user_id),
      env.DB.prepare("UPDATE support_requests SET status='answered', due_at=COALESCE(due_at, ?) WHERE id=? AND status IN ('received','under_review')")
        .bind(dueAt, requestId)
    ]);
    resolution = { id, decision: body.decision, response_text: body.response_text.trim(), due_at: dueAt, response_email_status: "pending" };
    await audit(env.DB, admin, "support_complaint_answered", requestId);
  }
  const mail = renderInstitutionalEmail({
    preheader: "El HPJRM ha emitido una respuesta a su reclamación.",
    status: "Respuesta institucional",
    title: "Respuesta a su reclamación",
    intro: "La institución ha revisado la comunicación que usted presentó a través del Portal HPJRM en línea.",
    details: [{ label: "Decisión institucional", value: DECISIONS[resolution.decision] }],
    trackingCode: payload.tracking_code || "",
    notice: resolution.response_text
  });
  try {
    await sendInstitutionalEmail(env, {
      to: payload.email, subject: "Respuesta a su reclamación · HPJRM",
      text: mail.text, html: mail.html
    });
    await env.DB.prepare("UPDATE support_resolutions SET response_email_status='sent' WHERE support_request_id=?").bind(requestId).run();
    await audit(env.DB, admin, "support_complaint_response_emailed", requestId);
    return json({ ok: true, message: "La respuesta institucional fue enviada al correo registrado y quedó disponible mediante el código de seguimiento." });
  } catch (error) {
    const definiteFailure = ["GMAIL_RELAY_DELIVERY_FAILED","GMAIL_RELAY_NOT_CONFIGURED","EMAIL_MESSAGE_INCOMPLETE","EMAIL_MESSAGE_TOO_LARGE","GMAIL_RELAY_URL_MUST_USE_HTTPS"].includes(String(error?.message||""));
    const deliveryStatus = definiteFailure ? "failed" : "uncertain";
    await env.DB.prepare("UPDATE support_resolutions SET response_email_status=? WHERE support_request_id=?").bind(deliveryStatus,requestId).run();
    return json({ error: definiteFailure
      ? "La respuesta quedó guardada, pero el relay confirmó que no pudo entregarla. Puede corregir la configuración y reintentar desde el panel."
      : "La respuesta quedó guardada, pero no fue posible confirmar la entrega. Verifique primero las bandejas de correo antes de autorizar otro envío para evitar duplicados." }, 503);
  }
}
