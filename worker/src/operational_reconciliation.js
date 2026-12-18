import { requireAdmin } from "./admin.js";

const TABLES = Object.freeze({
  operational_mail: "operational_mail_outbox",
  reschedule_offer: "reschedule_offer_outbox",
  digest: "operational_digest_outbox",
  alert: "operational_alert_outbox"
});

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer"
  }
});

async function authorize(request, env) {
  if (env.OPERATIONAL_RECONCILIATION_ENABLED !== "true") {
    return { response: json({ error: "La conciliación administrativa no está habilitada." }, 404) };
  }
  const admin = await requireAdmin(request, env);
  if (!admin) return { response: json({ error: "La sesión ha caducado. Inicie sesión nuevamente." }, 401) };
  if (admin.must_change_password) {
    return { response: json({ error: "Debe cambiar la contraseña antes de continuar." }, 403) };
  }
  if (admin.username !== "hpjrm") {
    return { response: json({ error: "Esta operación requiere la cuenta maestra institucional." }, 403) };
  }
  return { admin };
}

export async function listUncertainDeliveries(request, env) {
  const auth = await authorize(request, env);
  if (auth.response) return auth.response;
  const results = [];
  let truncated = false;
  for (const [type, table] of Object.entries(TABLES)) {
    const rows = await env.DB.prepare(`
      SELECT id, status, attempt_count, admin_retry_count, scheduled_at,
             created_at, sent_at, last_error_code
      FROM ${table}
      WHERE status='uncertain'
      ORDER BY created_at ASC
      LIMIT 501
    `).all();
    const fetched = rows.results || [];
    if (fetched.length > 500) truncated = true;
    for (const row of fetched.slice(0, 500)) {
      results.push({
        outbox_type: type,
        id: row.id,
        status: row.status,
        attempt_count: Number(row.attempt_count || 0),
        retry_already_authorized: Number(row.admin_retry_count || 0) > 0,
        scheduled_at: row.scheduled_at,
        created_at: row.created_at,
        sent_at: row.sent_at,
        error_code: row.last_error_code
      });
    }
  }
  if (results.length > 2000) truncated = true;
  return json({ items: results.slice(0, 2000), count: Math.min(results.length, 2000), truncated });
}

export async function reconcileUncertainDelivery(request, env, outboxType, outboxId) {
  const auth = await authorize(request, env);
  if (auth.response) return auth.response;
  const table = TABLES[outboxType];
  if (!table || typeof outboxId !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(outboxId)) {
    return json({ error: "Solicitud inválida." }, 400);
  }
  const body = await request.json().catch(() => null);
  const decision = body?.decision;
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (!["confirm_delivered", "authorize_single_retry", "keep_uncertain"].includes(decision) ||
      reason.length < 20 || reason.length > 500) {
    return json({ error: "Indique una decisión válida y una justificación de 20 a 500 caracteres." }, 400);
  }

  const current = await env.DB.prepare(`
    SELECT id, status, attempt_count, admin_retry_count
    FROM ${table} WHERE id=?
  `).bind(outboxId).first();
  if (!current) return json({ error: "No se encontró la entrega." }, 404);
  if (current.status !== "uncertain") {
    return json({ error: "La entrega ya no está en cuarentena. Actualice el listado." }, 409);
  }

  if (decision === "keep_uncertain") {
    const audited = await env.DB.prepare(`
      INSERT INTO operational_audit
        (id, actor_type, actor_ref, event_type, details_json)
      SELECT ?, 'master', ?, 'delivery_uncertainty_kept', ?
      WHERE EXISTS (SELECT 1 FROM ${table} WHERE id=? AND status='uncertain')
    `).bind(
      crypto.randomUUID(),
      "admin:" + auth.admin.username,
      JSON.stringify({ outbox_type: outboxType, outbox_id: outboxId, decision, reason }),
      outboxId
    ).run();
    if (audited?.meta?.changes !== 1) {
      return json({ error: "La entrega cambió durante la conciliación. Actualice el listado." }, 409);
    }
    return json({ ok: true, status: "uncertain", message: "La entrega permanece en cuarentena." });
  }

  let nextStatus;
  let marker;
  if (decision === "confirm_delivered") {
    nextStatus = "sent";
    marker = "ADMIN_CONFIRMED_DELIVERED:" + crypto.randomUUID();
  } else {
    if (Number(current.admin_retry_count || 0) >= 1 || Number(current.attempt_count || 0) >= 4) {
      return json({ error: "Esta entrega ya consumió su único reintento administrativo o alcanzó el límite de intentos." }, 409);
    }
    nextStatus = "queued";
    marker = "ADMIN_AUTHORIZED_SINGLE_RETRY:" + crypto.randomUUID();
  }

  const updateSql = decision === "confirm_delivered"
    ? `UPDATE ${table}
       SET status='sent', sent_at=CURRENT_TIMESTAMP, last_error_code=?
       WHERE id=? AND status='uncertain'`
    : `UPDATE ${table}
       SET status='queued', scheduled_at=CURRENT_TIMESTAMP,
           admin_retry_count=1, last_error_code=?
       WHERE id=? AND status='uncertain' AND admin_retry_count=0 AND attempt_count<4`;

  const auditSql = `
    INSERT INTO operational_audit
      (id, actor_type, actor_ref, event_type, details_json)
    SELECT ?, 'master', ?, ?, ?
    WHERE EXISTS (
      SELECT 1 FROM ${table} WHERE id=? AND status=? AND last_error_code=?
    )
  `;
  const auditEvent = decision === "confirm_delivered"
    ? "delivery_confirmed_by_admin"
    : "delivery_single_retry_authorized";
  const batch = await env.DB.batch([
    env.DB.prepare(updateSql).bind(marker, outboxId),
    env.DB.prepare(auditSql).bind(
      crypto.randomUUID(),
      "admin:" + auth.admin.username,
      auditEvent,
      JSON.stringify({ outbox_type: outboxType, outbox_id: outboxId, decision, reason }),
      outboxId, nextStatus, marker
    )
  ]);
  if (batch?.[0]?.meta?.changes !== 1 || batch?.[1]?.meta?.changes !== 1) {
    return json({ error: "La entrega cambió durante la conciliación. Actualice el listado." }, 409);
  }
  return json({
    ok: true,
    status: nextStatus,
    retry_authorized: decision === "authorize_single_retry",
    message: decision === "confirm_delivered"
      ? "La entrega quedó registrada como confirmada. No se enviará nuevamente."
      : "Se autorizó un único reintento. La entrega volverá a la cola programada."
  });
}
