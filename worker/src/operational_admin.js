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
