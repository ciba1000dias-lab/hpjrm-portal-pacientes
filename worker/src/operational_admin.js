import { enqueueRescheduleOffer } from "./operational_delivery.js";
import { requireAdmin } from "./admin.js";
import { planAbsenceReschedule } from "./operational_reschedule.js";
import { createRescheduleOffer, expireRescheduleOffers } from "./operational_offer_store.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

async function authenticatedAdmin(request, env) {
  const admin = await requireAdmin(request, env);
  if (!admin) return { response: json({ error: "La sesión ha caducado. Inicie sesión nuevamente." }, 401) };
  if (admin.must_change_password) return { response: json({ error: "Debe cambiar la contraseña antes de continuar." }, 403) };
  return { admin };
}

export async function operationalAdminOverview(request, env) {
  const auth = await authenticatedAdmin(request, env);
  if (auth.response) return auth.response;
  const [actions, senders] = await Promise.all([
    env.DB.prepare(`
      SELECT a.id, a.action_type, a.service_id, s.name AS service_name,
             a.parameters_json, a.status, a.created_at,
             m.sender_email, m.received_at, m.date_from, m.date_to,
             m.confidence, m.processing_status
      FROM operational_actions a
      JOIN operational_inbox_messages m ON m.message_id = a.message_id
      LEFT JOIN service_catalog s ON s.id = a.service_id
      ORDER BY a.created_at DESC LIMIT 100
    `).all(),
    env.DB.prepare("SELECT sender_email, display_name, role, verification_status, active, created_at FROM operational_authorized_senders ORDER BY created_at DESC LIMIT 100").all()
  ]);
  const rows = (actions.results || []).map(row => {
    let parameters = {};
    try { parameters = JSON.parse(row.parameters_json || "{}"); } catch {}
    return { ...row, indefinite: !!parameters.indefinite };
  });
  return json({
    actions: rows,
    senders: senders.results || [],
    pending_senders: (senders.results || []).filter(s => s.verification_status === "pending").length
  });
}

export async function operationalAdminDecision(request, env, actionId, decision) {
  const auth = await authenticatedAdmin(request, env);
  if (auth.response) return auth.response;
  if (!/^[A-Fa-f0-9-]{20,80}$/.test(actionId) || !["approve", "reject"].includes(decision)) {
    return json({ error: "Solicitud inválida." }, 400);
  }
  const current = await env.DB.prepare(
    "SELECT id, message_id, status FROM operational_actions WHERE id = ?"
  ).bind(actionId).first();
  if (!current) return json({ error: "No se encontró la propuesta." }, 404);
  if (current.status !== "simulated") {
    return json({ error: "La propuesta ya fue revisada o no admite esta acción." }, 409);
  }
  const nextStatus = decision === "approve" ? "ready" : "rejected";
  const updated = await env.DB.prepare(
    "UPDATE operational_actions SET status = ? WHERE id = ? AND status = 'simulated'"
  ).bind(nextStatus, actionId).run();
  if (!updated.success || updated.meta?.changes !== 1) {
    return json({ error: "La propuesta cambió durante la revisión. Actualice el panel." }, 409);
  }
  await env.DB.prepare(`
    INSERT INTO operational_audit
      (id, message_id, action_id, actor_type, actor_ref, event_type, details_json)
    VALUES (?, ?, ?, 'system', ?, ?, ?)
  `).bind(
    crypto.randomUUID(), current.message_id, actionId,
    "admin:" + auth.admin.username,
    decision === "approve" ? "admin_approved_for_future_execution" : "admin_rejected_proposal",
    JSON.stringify({ decision, execution_performed: false })
  ).run();
  return json({
    ok: true,
    status: nextStatus,
    executed: false,
    message: decision === "approve"
      ? "Propuesta aprobada para una fase posterior. No se ha ejecutado ningún cambio."
      : "Propuesta rechazada. No se ha modificado ninguna agenda ni turno."
  });
}

/**
 * Read-only preview for an approved specialist absence.
 * This endpoint never updates appointments, actions, schedules or notifications.
 */
export async function operationalAdminReschedulePreview(request, env, actionId) {
  const auth = await authenticatedAdmin(request, env);
  if (auth.response) return auth.response;
  if (!env.DB || !/^[A-Fa-f0-9-]{20,80}$/.test(actionId)) {
    return json({ error: "Solicitud inválida." }, 400);
  }

  const action = await env.DB.prepare(`
    SELECT a.id, a.action_type, a.service_id, a.parameters_json, a.status, a.created_at,
           s.name AS service_name, s.schedule_mode, s.reference_time
    FROM operational_actions a
    JOIN service_catalog s ON s.id = a.service_id
    WHERE a.id = ?
  `).bind(actionId).first();

  if (!action) return json({ error: "No se encontró la propuesta." }, 404);
  if (action.status !== "ready" || action.action_type !== "specialist_absence") {
    return json({ error: "Solo se pueden simular ausencias de especialistas previamente aprobadas." }, 409);
  }

  let parameters;
  try { parameters = JSON.parse(action.parameters_json || "{}"); }
  catch { return json({ error: "La propuesta contiene parámetros inválidos." }, 422); }
  const absenceFrom = parameters.date_from;
  const absenceTo = parameters.date_to;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(absenceFrom || "") ||
      !/^\d{4}-\d{2}-\d{2}$/.test(absenceTo || "") ||
      absenceTo < absenceFrom || parameters.indefinite) {
    return json({ error: "La ausencia debe tener fechas inicial y final válidas." }, 422);
  }

  const [affected, existing, rules, serviceClosures, institutionalClosures] = await Promise.all([
    env.DB.prepare(`
      SELECT id, appointment_date, reference_time, slot_start, created_at
      FROM appointment_requests
      WHERE service_id = ? AND status = 'confirmed'
        AND appointment_date BETWEEN ? AND ?
      ORDER BY appointment_date, created_at, id
    `).bind(action.service_id, absenceFrom, absenceTo).all(),
    env.DB.prepare(`
      SELECT id, appointment_date, slot_start
      FROM appointment_requests
      WHERE service_id = ? AND status = 'confirmed'
        AND appointment_date > ? AND appointment_date <= date(?, '+184 days')
    `).bind(action.service_id, absenceTo, absenceTo).all(),
    env.DB.prepare(`
      SELECT weekday, capacity, starts_on, ends_on, enabled
      FROM service_schedule_rules
      WHERE service_id = ? AND enabled = 1
        AND starts_on <= date(?, '+184 days')
        AND (ends_on IS NULL OR ends_on >= date(?, '+1 day'))
    `).bind(action.service_id, absenceTo, absenceTo).all(),
    env.DB.prepare(`
      SELECT closed_date FROM service_closures
      WHERE service_id = ? AND closed_date > ? AND closed_date <= date(?, '+184 days')
    `).bind(action.service_id, absenceTo, absenceTo).all(),
    env.DB.prepare(`
      SELECT calendar_date, blocks_all_services
      FROM institutional_calendar
      WHERE active = 1 AND blocks_all_services = 1
        AND calendar_date > ? AND calendar_date <= date(?, '+184 days')
    `).bind(absenceTo, absenceTo).all()
  ]);

  let plan;
  try {
    plan = planAbsenceReschedule({
      affectedAppointments: affected.results || [],
      existingAppointments: existing.results || [],
      scheduleRules: rules.results || [],
      serviceClosures: serviceClosures.results || [],
      institutionalClosures: institutionalClosures.results || [],
      absenceEnd: absenceTo,
      referenceTime: action.reference_time || "08:00",
      scheduleMode: action.schedule_mode || "date_only",
      horizonDays: 184,
      ordinaryDemandReserve: 0.4
    });
  } catch {
    return json({ error: "No se pudo calcular la simulación con los parámetros disponibles." }, 422);
  }

  return json({
    ...plan,
    service: action.service_name,
    absence: { from: absenceFrom, to: absenceTo },
    message: "Simulación de reprogramación. No se modificaron turnos ni se enviaron notificaciones."
  });
}

/**
 * Creates idempotent, tokenized family offers from the approved read-only plan.
 * It does not send notifications; stage 2 connects the offer links to Gmail/Telegram.
 */
export async function operationalAdminCreateRescheduleOffers(request, env, actionId) {
  const auth = await authenticatedAdmin(request, env);
  if (auth.response) return auth.response;
  if (!env.DB || typeof env.RESCHEDULE_OFFER_SECRET !== "string" || env.RESCHEDULE_OFFER_SECRET.length < 32 || !/^[A-Fa-f0-9-]{20,80}$/.test(actionId)) {
    return json({ error: "Servicio no disponible o configuración incompleta." }, 503);
  }
  await expireRescheduleOffers(env.DB);
  const action = await env.DB.prepare(`
    SELECT a.id, a.action_type, a.service_id, a.parameters_json, a.status,
           s.name AS service_name, s.schedule_mode, s.reference_time
    FROM operational_actions a
    JOIN service_catalog s ON s.id=a.service_id
    WHERE a.id=?
  `).bind(actionId).first();
  if (!action || action.status !== "ready" || action.action_type !== "specialist_absence") {
    return json({ error: "Solo se pueden generar ofertas para ausencias aprobadas." }, 409);
  }
  let parameters;
  try { parameters = JSON.parse(action.parameters_json || "{}"); }
  catch { return json({ error: "Parámetros de ausencia inválidos." }, 422); }
  const from = parameters.date_from, to = parameters.date_to;
  const valid = value => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T12:00:00.000Z");
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0,10) === value;
  };
  if (!valid(from) || !valid(to) || to < from || parameters.indefinite) {
    return json({ error: "La ausencia debe tener fechas inicial y final válidas." }, 422);
  }

  const [affected, existing, rules, serviceClosures, institutionalClosures] = await Promise.all([
    env.DB.prepare(`SELECT id, appointment_date, reference_time, slot_start, created_at
      FROM appointment_requests WHERE service_id=? AND status='confirmed'
        AND appointment_date BETWEEN ? AND ? ORDER BY appointment_date,created_at,id`)
      .bind(action.service_id, from, to).all(),
    env.DB.prepare(`SELECT id, appointment_date, slot_start FROM appointment_requests
      WHERE service_id=? AND status='confirmed' AND appointment_date>? AND appointment_date<=date(?,'+184 days')`)
      .bind(action.service_id, to, to).all(),
    env.DB.prepare(`SELECT weekday,capacity,starts_on,ends_on,enabled FROM service_schedule_rules
      WHERE service_id=? AND enabled=1 AND starts_on<=date(?,'+184 days')
        AND (ends_on IS NULL OR ends_on>=date(?,'+1 day'))`)
      .bind(action.service_id, to, to).all(),
    env.DB.prepare(`SELECT closed_date FROM service_closures
      WHERE service_id=? AND closed_date>? AND closed_date<=date(?,'+184 days')`)
      .bind(action.service_id, to, to).all(),
    env.DB.prepare(`SELECT calendar_date,blocks_all_services FROM institutional_calendar
      WHERE active=1 AND blocks_all_services=1 AND calendar_date>? AND calendar_date<=date(?,'+184 days')`)
      .bind(to, to).all()
  ]);
  const appointments = affected.results || [];
  const plan = planAbsenceReschedule({
    affectedAppointments: appointments,
    existingAppointments: existing.results || [],
    scheduleRules: rules.results || [],
    serviceClosures: serviceClosures.results || [],
    institutionalClosures: institutionalClosures.results || [],
    absenceEnd: to,
    referenceTime: action.reference_time || "08:00",
    scheduleMode: action.schedule_mode || "date_only",
    horizonDays: 184,
    ordinaryDemandReserve: 0.4
  });

  const secretKey = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(env.RESCHEDULE_OFFER_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const now = new Date();

  const links = [];
  for (const assignment of plan.assignments) {
    const index = Number(assignment.appointment_ref.slice(2)) - 1;
    const appointment = appointments[index];
    if (!appointment) continue;
    const idem = "absence:" + actionId + ":" + appointment.id;
    const signature = new Uint8Array(await crypto.subtle.sign(
      "HMAC", secretKey, new TextEncoder().encode(idem)
    ));
    const token = [...signature].map(byte => byte.toString(16).padStart(2,"0")).join("");
    const prior = await env.DB.prepare("SELECT expires_at FROM appointment_reschedule_offers WHERE idempotency_key=?")
      .bind(idem).first();
    const expiresAt = prior?.expires_at || new Date(now.getTime() + 72 * 60 * 60 * 1000).toISOString();
    if (Date.parse(expiresAt) <= now.getTime()) throw new Error("OFFER_BATCH_EXPIRED");
    const result = await createRescheduleOffer(env.DB, {
      id: "offer-" + token.slice(0, 32),
      operation_id: actionId,
      appointment_id: appointment.id,
      token,
      idempotency_key: idem,
      previous_date: assignment.previous_date,
      previous_time: appointment.slot_start || appointment.reference_time || action.reference_time,
      proposed_date: assignment.new_date,
      proposed_time: assignment.new_time,
      expires_at: expiresAt
    });
    await enqueueRescheduleOffer(env.DB, result.id, appointment.id);
    const base = (env.PUBLIC_PORTAL_URL || "https://ciba1000dias-lab.github.io/hpjrm-portal-pacientes").replace(/\/$/, "");
    links.push({
      appointment_ref: assignment.appointment_ref,
      offer_id: result.id,
      status: result.status,
      expires_at: expiresAt,
      family_url: base + "/reprogramacion.html?token=" + encodeURIComponent(token)
    });
  }
  await env.DB.prepare(`
    INSERT INTO operational_audit(id,action_id,actor_type,actor_ref,event_type,details_json)
    VALUES(?,?,'system',?,'admin_reschedule_offers_created',?)
  `).bind(
    crypto.randomUUID(), actionId, "admin:" + auth.admin.username,
    JSON.stringify({ created_count: links.length, unresolved_count: plan.unresolved_count, notifications_queued: links.length })
  ).run();

  return json({
    ok: true,
    service: action.service_name,
    created_count: links.length,
    unresolved_count: plan.unresolved_count,
    notifications_sent: false,
    notifications_queued: links.length,
    offers: links,
    message: "Ofertas creadas y encoladas para notificación. La entrega se procesa automáticamente cuando el programador institucional esté activo."
  });
}

/**
 * Read-only production readiness probe. It exposes booleans and blockers only;
 * it never returns secrets, recipient addresses, patient data or message bodies.
 */
export async function operationalAdminReadiness(request, env) {
  const auth = await authenticatedAdmin(request, env);
  if (auth.response) return auth.response;
  const blockers = [];
  const probes = await Promise.all([
    ["sender_challenges", "SELECT 1 FROM operational_sender_challenges LIMIT 1"],
    ["mail_outbox", "SELECT 1 FROM operational_mail_outbox LIMIT 1"],
    ["reschedule_offers", "SELECT 1 FROM appointment_reschedule_offers LIMIT 1"],
    ["operational_audit", "SELECT 1 FROM operational_audit LIMIT 1"],
    ["offer_delivery_outbox", "SELECT 1 FROM reschedule_offer_outbox LIMIT 1"],
    ["digest_outbox", "SELECT 1 FROM operational_digest_outbox LIMIT 1"],
    ["alert_outbox", "SELECT 1 FROM operational_alert_outbox LIMIT 1"],
    ["retry_guard_operational_mail", "SELECT admin_retry_count FROM operational_mail_outbox LIMIT 1"],
    ["retry_guard_reschedule_offer", "SELECT admin_retry_count FROM reschedule_offer_outbox LIMIT 1"],
    ["retry_guard_digest", "SELECT admin_retry_count FROM operational_digest_outbox LIMIT 1"],
    ["retry_guard_alert", "SELECT admin_retry_count FROM operational_alert_outbox LIMIT 1"]
  ].map(async ([key, sql]) => {
    try { await env.DB.prepare(sql).first(); return [key, true]; }
    catch { return [key, false]; }
  }));
  const database = Object.fromEntries(probes);
  for (const [key, present] of Object.entries(database)) {
    if (!present) blockers.push("Falta estructura D1: " + key);
  }
  const uncertainDeliveryCounts = {};
  for (const [key, table] of Object.entries({
    operational_mail: "operational_mail_outbox",
    reschedule_offer: "reschedule_offer_outbox",
    digest: "operational_digest_outbox",
    alert: "operational_alert_outbox"
  })) {
    try {
      const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM " + table + " WHERE status='uncertain'").first();
      uncertainDeliveryCounts[key] = Number(row?.n || 0);
    } catch { uncertainDeliveryCounts[key] = null; }
  }
  const unresolvedDeliveries = Object.values(uncertainDeliveryCounts).some(value => value === null || value > 0);
  if (unresolvedDeliveries) blockers.push("Existen entregas con resultado incierto o no verificable; requieren conciliación manual.");
  let publicBooking = null;
  try {
    const setting = await env.DB.prepare("SELECT value FROM portal_settings WHERE key='public_booking_enabled'").first();
    publicBooking = setting?.value === "false" && env.PUBLIC_BOOKING_ENABLED !== "true";
  } catch {}
  if (!publicBooking) blockers.push("Las reservas públicas no están confirmadas como desactivadas.");
  const secrets = {
    operational_ingest: typeof env.OPERATIONAL_INGEST_SECRET === "string" && env.OPERATIONAL_INGEST_SECRET.length >= 32,
    gmail_relay: typeof env.GMAIL_RELAY_URL === "string" && env.GMAIL_RELAY_URL.startsWith("https://") &&
      typeof env.GMAIL_RELAY_SECRET === "string" && env.GMAIL_RELAY_SECRET.length >= 32,
    email_identity: env.EMAIL_FROM === "hpjrmenlinea@gmail.com",
    reschedule_offer: typeof env.RESCHEDULE_OFFER_SECRET === "string" && env.RESCHEDULE_OFFER_SECRET.length >= 32,
    pii_encryption: typeof env.PII_ENCRYPTION_KEY === "string" && env.PII_ENCRYPTION_KEY.length >= 32,
    tracking: typeof env.TRACKING_SECRET === "string" && env.TRACKING_SECRET.length >= 32,
    operational_alert_email: typeof env.OPERATIONAL_ALERT_EMAIL === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.OPERATIONAL_ALERT_EMAIL)
  };
  for (const [key, configured] of Object.entries(secrets)) {
    if (!configured) blockers.push("Configuración pendiente: " + key);
  }
  let masterSender = null;
  try {
    masterSender = await env.DB.prepare(`
      SELECT verification_status, active, revoked_at
      FROM operational_authorized_senders
      WHERE role='master' ORDER BY created_at LIMIT 1
    `).first();
  } catch {}
  const masterVerifiedInactive = Boolean(masterSender &&
    masterSender.verification_status === "verified" && masterSender.active === 0 && !masterSender.revoked_at);
  if (!masterVerifiedInactive) blockers.push("La cuenta maestra no ha completado la verificación independiente.");
  return json({
    ok: blockers.length === 0,
    mode: "read_only_preflight",
    database,
    uncertain_delivery_counts: uncertainDeliveryCounts,
    secrets_configured: secrets,
    public_booking_disabled: Boolean(publicBooking),
    master_sender_verified_but_inactive: masterVerifiedInactive,
    external_checks: {
      gmail_apps_script_trigger: "requires_manual_confirmation",
      cloudflare_cron: "requires_manual_confirmation",
      backup_and_restore_test: "requires_manual_confirmation",
      worker_deployment_revision: "requires_manual_confirmation"
    },
    blockers
  });
}
