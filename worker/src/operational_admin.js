import { requireAdmin } from "./admin.js";
import { planAbsenceReschedule } from "./operational_reschedule.js";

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
    SELECT a.id, a.action_type, a.service_id, a.parameters_json, a.status,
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
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(absenceFrom || "") ||
      !/^\\d{4}-\\d{2}-\\d{2}$/.test(absenceTo || "") ||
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

  // Map internal IDs to temporary references only; never return patient identifiers.
  const affectedRows = affected.results || [];
  const refByPreviousDate = new Map();
  for (const row of affectedRows) {
    const key = row.appointment_date;
    refByPreviousDate.set(key, (refByPreviousDate.get(key) || 0) + 1);
  }
  return json({
    ...plan,
    service: action.service_name,
    absence: { from: absenceFrom, to: absenceTo },
    message: "Simulación de reprogramación. No se modificaron turnos ni se enviaron notificaciones."
  });
}
