import { requireAdmin } from "./admin.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function validEmail(value) {
  return typeof value === "string" && value.length <= 254 &&
    /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+$/i.test(value);
}

async function adminSession(request, env) {
  const admin = await requireAdmin(request, env);
  if (!admin) return { response: json({ error: "La sesión ha caducado." }, 401) };
  if (admin.must_change_password) return { response: json({ error: "Debe cambiar la contraseña antes de continuar." }, 403) };
  return { admin };
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
}

function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map(b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export async function listOperationalSenders(request, env) {
  const auth = await adminSession(request, env);
  if (auth.response) return auth.response;
  const result = await env.DB.prepare(`
    SELECT sender_email, display_name, role, service_scope_json, permissions_json,
           verification_status, verified_at, active, created_at, revoked_at
    FROM operational_authorized_senders ORDER BY created_at DESC LIMIT 100
  `).all();
  return json({ senders: result.results || [] });
}

/** Creates a one-use challenge. The plaintext is returned once to the admin
 * for controlled manual delivery; only its SHA-256 hash is persisted. */
export async function createSenderChallenge(request, env, email) {
  const auth = await adminSession(request, env);
  if (auth.response) return auth.response;
  if (!validEmail(email)) return json({ error: "Dirección de correo inválida." }, 400);
  const sender = await env.DB.prepare(`
    SELECT sender_email, active, verification_status, revoked_at
    FROM operational_authorized_senders WHERE sender_email = ? COLLATE NOCASE
  `).bind(email).first();
  if (!sender) return json({ error: "El remitente debe estar previamente registrado por administración." }, 404);
  if (sender.active || sender.verification_status === "verified" || sender.revoked_at) {
    return json({ error: "El remitente ya está verificado, activo o revocado. Revise su estado antes de continuar." }, 409);
  }

  const code = randomCode();
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const codeHash = await digest(code);
  await env.DB.batch([
    env.DB.prepare(`
      UPDATE operational_sender_challenges SET status='revoked', revoked_at=CURRENT_TIMESTAMP
      WHERE sender_email=? COLLATE NOCASE AND status='pending'
    `).bind(email),
    env.DB.prepare(`
      INSERT INTO operational_sender_challenges
        (id, sender_email, challenge_hash, status, expires_at, created_by)
      VALUES (?, ?, ?, 'pending', ?, ?)
    `).bind(id, email, codeHash, expiresAt, auth.admin.username),
    env.DB.prepare(`
      UPDATE operational_authorized_senders
      SET verification_status='pending', verified_at=NULL, updated_at=CURRENT_TIMESTAMP
      WHERE sender_email=? COLLATE NOCASE AND active=0
    `).bind(email),
    env.DB.prepare(`
      INSERT INTO operational_audit(id,actor_type,actor_ref,event_type,details_json)
      VALUES(?, 'master', ?, 'sender_verification_challenge_created', ?)
    `).bind(crypto.randomUUID(), "admin:" + auth.admin.username,
      JSON.stringify({ sender_email: email.toLowerCase(), challenge_id: id, expires_at: expiresAt }))
  ]);
  return json({
    ok: true, challenge_id: id, sender_email: email.toLowerCase(),
    code, expires_at: expiresAt,
    delivery: "manual_admin_controlled",
    warning: "El código se muestra una sola vez. Entréguelo por un canal institucional controlado; no lo envíe desde esta aplicación."
  }, 201);
}

export async function activateVerifiedSender(request, env, email) {
  const auth = await adminSession(request, env);
  if (auth.response) return auth.response;
  if (!validEmail(email)) return json({ error: "Dirección de correo inválida." }, 400);
  const sender = await env.DB.prepare(`
    SELECT sender_email, verification_status, active, revoked_at
    FROM operational_authorized_senders WHERE sender_email=? COLLATE NOCASE
  `).bind(email).first();
  if (!sender) return json({ error: "Remitente no registrado." }, 404);
  if (sender.verification_status !== "verified" || sender.revoked_at) {
    return json({ error: "No puede activarse sin verificación independiente vigente." }, 409);
  }
  const update = await env.DB.prepare(`
    UPDATE operational_authorized_senders SET active=1, updated_at=CURRENT_TIMESTAMP
    WHERE sender_email=? COLLATE NOCASE AND verification_status='verified'
      AND revoked_at IS NULL AND active=0
  `).bind(email).run();
  if (update.meta?.changes !== 1) return json({ error: "El remitente cambió de estado. Actualice la lista." }, 409);
  await env.DB.prepare(`
    INSERT INTO operational_audit(id,actor_type,actor_ref,event_type,details_json)
    VALUES(?, 'master', ?, 'sender_activated_after_verification', ?)
  `).bind(crypto.randomUUID(), "admin:" + auth.admin.username,
    JSON.stringify({ sender_email: email.toLowerCase() })).run();
  return json({ ok: true, sender_email: email.toLowerCase(), active: true });
}

export async function revokeOperationalSender(request, env, email) {
  const auth = await adminSession(request, env);
  if (auth.response) return auth.response;
  if (!validEmail(email)) return json({ error: "Dirección de correo inválida." }, 400);
  const result = await env.DB.prepare(`
    UPDATE operational_authorized_senders
    SET active=0, revoked_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP
    WHERE sender_email=? COLLATE NOCASE
  `).bind(email).run();
  if (result.meta?.changes !== 1) return json({ error: "No se encontró el remitente." }, 404);
  await env.DB.prepare(`
    UPDATE operational_sender_challenges SET status='revoked', revoked_at=CURRENT_TIMESTAMP
    WHERE sender_email=? COLLATE NOCASE AND status='pending'
  `).bind(email).run();
  await env.DB.prepare(`
    INSERT INTO operational_audit(id,actor_type,actor_ref,event_type,details_json)
    VALUES(?, 'master', ?, 'sender_revoked', ?)
  `).bind(crypto.randomUUID(), "admin:" + auth.admin.username,
    JSON.stringify({ sender_email: email.toLowerCase() })).run();
  return json({ ok: true, sender_email: email.toLowerCase(), active: false });
}

/** Called only from the authenticated Gmail relay ingestion path. */
export async function confirmSenderChallenge(db, { email, code, messageId }) {
  if (!validEmail(email) || !/^[A-F0-9]{24}$/.test(code || "") ||
      !/^[A-Za-z0-9_-]{8,200}$/.test(messageId || "")) {
    return { handled: true, ok: false, status: "invalid_challenge_format" };
  }
  const challenge = await db.prepare(`
    SELECT id, challenge_hash, expires_at, attempts, status
    FROM operational_sender_challenges
    WHERE sender_email=? COLLATE NOCASE AND status='pending'
    ORDER BY created_at DESC LIMIT 1
  `).bind(email).first();
  if (!challenge) return { handled: true, ok: false, status: "no_pending_challenge" };
  if (challenge.expires_at <= new Date().toISOString()) {
    await db.prepare("UPDATE operational_sender_challenges SET status='expired' WHERE id=? AND status='pending'").bind(challenge.id).run();
    return { handled: true, ok: false, status: "challenge_expired" };
  }
  if (challenge.attempts >= 5) {
    await db.prepare("UPDATE operational_sender_challenges SET status='locked' WHERE id=? AND status='pending'").bind(challenge.id).run();
    return { handled: true, ok: false, status: "challenge_locked" };
  }
  const suppliedHash = await digest(code);
  if (!constantTimeEqual(suppliedHash, challenge.challenge_hash)) {
    await db.prepare("UPDATE operational_sender_challenges SET attempts=attempts+1, status=CASE WHEN attempts+1>=5 THEN 'locked' ELSE 'pending' END WHERE id=? AND status='pending' AND attempts<5")
      .bind(challenge.id).run();
    const latest = await db.prepare("SELECT status FROM operational_sender_challenges WHERE id=?").bind(challenge.id).first();
    return { handled: true, ok: false, status: latest?.status === "locked" ? "challenge_locked" : "challenge_mismatch" };
  }
  const result = await db.batch([
    db.prepare(`
      UPDATE operational_sender_challenges
      SET status='verified', verified_at=CURRENT_TIMESTAMP, verified_message_id=?
      WHERE id=? AND status='pending' AND attempts<5 AND datetime(expires_at)>CURRENT_TIMESTAMP
    `).bind(messageId, challenge.id),
    db.prepare(`
      UPDATE operational_authorized_senders
      SET verification_status='verified', verified_at=CURRENT_TIMESTAMP,
          active=0, revoked_at=NULL, updated_at=CURRENT_TIMESTAMP
      WHERE sender_email=? COLLATE NOCASE AND active=0
    `).bind(email),
    db.prepare(`
      INSERT INTO operational_audit(id,actor_type,actor_ref,event_type,details_json)
      VALUES(?, 'system', ?, 'sender_mailbox_control_verified', ?)
    `).bind(crypto.randomUUID(), email.toLowerCase(),
      JSON.stringify({ challenge_id: challenge.id, gmail_message_id: messageId, active: false }))
  ]);
  if (result[0]?.meta?.changes !== 1) return { handled: true, ok: false, status: "challenge_race_or_expired" };
  return { handled: true, ok: true, status: "verified_pending_admin_activation" };
}
