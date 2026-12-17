const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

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

function authenticatedByGoogle(value) {
  const header = String(value || "");
  if (!/^Authentication-Results:\s*mx\.google\.com;/i.test(header)) return false;
  return /\bspf=pass\b/i.test(header) &&
    /\bdkim=pass\b/i.test(header) &&
    /\bdmarc=pass\b/i.test(header);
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

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sender + "\n" + subject + "\n" + instruction));
  const messageHash = [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, "0")).join("");
  const authPassed = authenticatedByGoogle(body.authentication_results);
  const authStatus = authPassed ? "verified" : "rejected";
  const authorized = authPassed ? await env.DB.prepare(`
    SELECT role, service_scope_json, permissions_json
    FROM operational_authorized_senders
    WHERE sender_email = ? COLLATE NOCASE AND active = 1
      AND verification_status = 'verified' AND revoked_at IS NULL
  `).bind(sender).first() : null;

  const status = !authPassed ? "unauthorized" : (authorized ? "received" : "unauthorized");
  const result = await env.DB.prepare(`
    INSERT OR IGNORE INTO operational_inbox_messages
      (message_id, thread_id, sender_email, sender_authentication, received_at,
       message_hash, processing_status, error_code)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    messageId, String(body.thread_id || "").slice(0, 200), sender, authStatus,
    receivedAt, messageHash, status,
    !authPassed ? "EMAIL_AUTHENTICATION_FAILED" : (!authorized ? "SENDER_NOT_AUTHORIZED" : null)
  ).run();

  // La primera entrega solo registra la recepción. El cuerpo no se conserva en D1
  // ni se ejecuta ninguna modificación de agenda en esta fase.
  return json({
    accepted: true,
    duplicate: result.meta?.changes === 0,
    status,
    sender_authorized: Boolean(authorized),
    authentication_passed: authPassed
  }, 202);
}
