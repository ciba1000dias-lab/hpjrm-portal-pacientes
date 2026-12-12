const encoder = new TextEncoder();
const ITERATIONS = 310000;
const SESSION_HOURS = 8;
const IDLE_MINUTES = 30;

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" }
});

function randomHex(bytes = 32) {
  const value = crypto.getRandomValues(new Uint8Array(bytes));
  return [...value].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function digest(value) {
  const valueBytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(valueBytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function passwordHash(password, saltHex) {
  const salt = Uint8Array.from(saltHex.match(/.{2}/g), (x) => parseInt(x, 16));
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" }, material, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function equal(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}
function validPassword(value) {
  return typeof value === "string" && value.length >= 14 && value.length <= 128 &&
    /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && /[^A-Za-z0-9]/.test(value);
}
async function bootstrapAdmin(db, env) {
  const count = await db.prepare("SELECT COUNT(*) AS n FROM admin_users").first();
  if (count?.n) return;
  if (!env.ADMIN_INITIAL_PASSWORD || env.ADMIN_INITIAL_PASSWORD.length < 14) {
    throw new Error("ADMIN_INITIAL_PASSWORD_NOT_CONFIGURED");
  }
  const salt = randomHex(16);
  const hash = await passwordHash(env.ADMIN_INITIAL_PASSWORD, salt);
  await db.prepare(`INSERT OR IGNORE INTO admin_users
    (id, username, email, password_salt, password_hash, must_change_password, active)
    VALUES (?, 'admin', 'hpjrmenlinea@gmail.com', ?, ?, 1, 1)`)
    .bind(crypto.randomUUID(), salt, hash).run();
}
async function audit(db, userId, action, outcome = "success", resourceType = "admin") {
  await db.prepare(`INSERT INTO access_audit
    (id, actor_type, actor_ref_hash, action, resource_type, outcome)
    VALUES (?, 'staff', ?, ?, ?, ?)`)
    .bind(crypto.randomUUID(), await digest(userId || "unknown"), action, resourceType, outcome).run();
}
function requestIp(request) {
  return request.headers.get("cf-connecting-ip") || "unknown";
}
async function login(request, env) {
  const body = await request.json().catch(() => null);
  const username = String(body?.username || "").trim().toLowerCase();
  const password = typeof body?.password === "string" ? body.password : "";
  if (!/^[a-z0-9._-]{3,40}$/.test(username) || password.length > 128 || !env.DB) {
    return json({ error: "Usuario o contraseña incorrectos." }, 401);
  }
  await bootstrapAdmin(env.DB, env);
  const ipHash = await digest(requestIp(request));
  const lock = await env.DB.prepare(`SELECT failed_attempts, locked_until FROM admin_login_attempts
    WHERE username = ? AND ip_hash = ?`).bind(username, ipHash).first();
  if (lock?.locked_until && lock.locked_until > new Date().toISOString().replace("T", " ").slice(0, 19)) {
    return json({ error: "Acceso temporalmente bloqueado. Inténtelo más tarde." }, 429);
  }
  const user = await env.DB.prepare("SELECT id, username, password_salt, password_hash, must_change_password, active FROM admin_users WHERE username = ?").bind(username).first();
  const salt = user?.password_salt || "00000000000000000000000000000000";
  const candidate = await passwordHash(password || "invalid-password", salt);
  if (!user || !user.active || !equal(candidate, user.password_hash)) {
    const failures = (lock?.failed_attempts || 0) + 1;
    const lockedUntil = failures >= 5 ? "datetime('now','+15 minutes')" : "NULL";
    await env.DB.prepare(`INSERT INTO admin_login_attempts(username, ip_hash, failed_attempts, locked_until, updated_at)
      VALUES (?, ?, ?, ${lockedUntil}, CURRENT_TIMESTAMP)
      ON CONFLICT(username, ip_hash) DO UPDATE SET failed_attempts=excluded.failed_attempts,
      locked_until=${lockedUntil}, updated_at=CURRENT_TIMESTAMP`)
      .bind(username, ipHash, failures).run();
    await audit(env.DB, user?.id || username, "login_failed", "denied", "session");
    return json({ error: "Usuario o contraseña incorrectos." }, 401);
  }
  await env.DB.prepare("DELETE FROM admin_login_attempts WHERE username = ? AND ip_hash = ?").bind(username, ipHash).run();
  const token = randomHex(32);
  const tokenHash = await digest(token);
  await env.DB.prepare(`INSERT INTO admin_sessions(id, user_id, token_hash, created_at, last_seen_at, expires_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, datetime('now','+8 hours'))`)
    .bind(crypto.randomUUID(), user.id, tokenHash).run();
  await audit(env.DB, user.id, "login", "success", "session");
  return json({
    token,
    expires_in_seconds: SESSION_HOURS * 60 * 60,
    must_change_password: !!user.must_change_password,
    user: { username: user.username, email: "hpjrmenlinea@gmail.com" }
  });
}
export async function requireAdmin(request, env) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!/^[a-f0-9]{64}$/.test(token) || !env.DB) return null;
  const tokenHash = await digest(token);
  const session = await env.DB.prepare(`SELECT s.id AS session_id, s.user_id, s.last_seen_at, s.expires_at,
    u.username, u.email, u.must_change_password
    FROM admin_sessions s JOIN admin_users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.revoked_at IS NULL AND u.active=1`).bind(tokenHash).first();
  if (!session) return null;
  const freshness = await env.DB.prepare(`SELECT
    (expires_at > CURRENT_TIMESTAMP) AS valid,
    (last_seen_at > datetime('now','-30 minutes')) AS active
    FROM admin_sessions WHERE id=?`).bind(session.session_id).first();
  if (!freshness?.valid || !freshness?.active) {
    await env.DB.prepare("UPDATE admin_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE id=?").bind(session.session_id).run();
    return null;
  }
  await env.DB.prepare("UPDATE admin_sessions SET last_seen_at=CURRENT_TIMESTAMP WHERE id=?").bind(session.session_id).run();
  return { ...session, must_change_password: !!session.must_change_password };
}
export async function adminLogin(request, env) {
  try { return await login(request, env); }
  catch (error) {
    if (String(error?.message).includes("ADMIN_INITIAL_PASSWORD_NOT_CONFIGURED")) {
      return json({ error: "El acceso administrativo aún no ha sido inicializado por el responsable técnico." }, 503);
    }
    return json({ error: "No se pudo iniciar la sesión." }, 500);
  }
}
export async function adminMe(request, env) {
  const admin = await requireAdmin(request, env);
  if (!admin) return json({ error: "La sesión ha caducado. Inicie sesión nuevamente." }, 401);
  return json({ user: { username: admin.username, email: admin.email }, must_change_password: admin.must_change_password, expires_at: admin.expires_at });
}
export async function adminLogout(request, env) {
  const admin = await requireAdmin(request, env);
  if (!admin) return json({ ok: true });
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  await env.DB.prepare("UPDATE admin_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE token_hash=?").bind(await digest(token)).run();
  await audit(env.DB, admin.user_id, "logout", "success", "session");
  return json({ ok: true });
}
export async function adminChangePassword(request, env) {
  const admin = await requireAdmin(request, env);
  if (!admin) return json({ error: "La sesión ha caducado. Inicie sesión nuevamente." }, 401);
  const body = await request.json().catch(() => null);
  const current = typeof body?.current_password === "string" ? body.current_password : "";
  const next = typeof body?.new_password === "string" ? body.new_password : "";
  if (!validPassword(next)) return json({ error: "La nueva contraseña debe tener al menos 14 caracteres e incluir mayúsculas, minúsculas, números y símbolos." }, 400);
  const user = await env.DB.prepare("SELECT password_salt, password_hash FROM admin_users WHERE id=?").bind(admin.user_id).first();
  const currentHash = await passwordHash(current, user.password_salt);
  if (!equal(currentHash, user.password_hash)) return json({ error: "La contraseña actual no es correcta." }, 403);
  if (equal(await passwordHash(next, user.password_salt), user.password_hash)) return json({ error: "La nueva contraseña debe ser diferente de la actual." }, 400);
  const salt = randomHex(16);
  const hash = await passwordHash(next, salt);
  await env.DB.batch([
    env.DB.prepare("UPDATE admin_users SET password_salt=?, password_hash=?, must_change_password=0, updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(salt, hash, admin.user_id),
    env.DB.prepare("UPDATE admin_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND id<>?").bind(admin.user_id, admin.session_id)
  ]);
  await audit(env.DB, admin.user_id, "password_changed", "success", "credentials");
  return json({ ok: true, message: "Contraseña actualizada. La sesión actual continúa activa." });
}
export async function adminOverview(request, env) {
  const admin = await requireAdmin(request, env);
  if (!admin) return json({ error: "La sesión ha caducado. Inicie sesión nuevamente." }, 401);
  if (admin.must_change_password) return json({ error: "Debe cambiar la contraseña antes de continuar." }, 403);
  const [appointments, archive, support, services, hc] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status='confirmed' THEN 1 ELSE 0 END) AS confirmed, SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed FROM appointment_requests").first(),
    env.DB.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status='pending_review' THEN 1 ELSE 0 END) AS pending FROM archive_requests").first(),
    env.DB.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status IN ('received','under_review') THEN 1 ELSE 0 END) AS pending FROM support_requests").first(),
    env.DB.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN active=1 THEN 1 ELSE 0 END) AS active FROM service_catalog").first(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM family_hc_catalog").first()
  ]);
  return json({ appointments: appointments || {}, archive: archive || {}, support: support || {}, services: services || {}, hc_catalog: hc || {} });
}
export async function adminCatalog(request, env) {
  const admin = await requireAdmin(request, env);
  if (!admin) return json({ error: "La sesión ha caducado. Inicie sesión nuevamente." }, 401);
  if (admin.must_change_password) return json({ error: "Debe cambiar la contraseña antes de continuar." }, 403);
  const services = await env.DB.prepare(`SELECT id, name, category, active, reference_time, schedule_mode,
    capacity_per_day, public_description, family_instructions, preparation_status, sort_order, updated_at
    FROM service_catalog ORDER BY category, sort_order, name`).all();
  const rules = await env.DB.prepare(`SELECT id, service_id, weekday, capacity, starts_on, ends_on, enabled
    FROM service_schedule_rules ORDER BY service_id, weekday, starts_on`).all();
  const closures = await env.DB.prepare(`SELECT id, service_id, closed_date, reason_public
    FROM service_closures ORDER BY closed_date DESC LIMIT 200`).all();
  return json({ services: services.results || [], rules: rules.results || [], closures: closures.results || [] });
}
