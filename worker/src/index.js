import { adminLogin, adminMe, adminLogout, adminChangePassword, adminOverview, adminCatalog } from "./admin.js";
import { handleMcpRequest } from "./mcp.js";
import { ingestOperationalMessage, processOperationalMailOutbox } from "./operational.js";
import { listOperationalSenders, createSenderChallenge, activateVerifiedSender, revokeOperationalSender } from "./operational_sender_verification.js";
import { processRescheduleOfferOutbox, enqueueDailyOperationalDigest, processOperationalDigestOutbox, processOperationalAlertOutbox } from "./operational_delivery.js";
import { listUncertainDeliveries, reconcileUncertainDelivery } from "./operational_reconciliation.js";
import { familyRescheduleOffer } from "./operational_family.js";
import { expireRescheduleOffers } from "./operational_offer_store.js";
import { operationalAdminOverview, operationalAdminDecision, operationalAdminReschedulePreview, operationalAdminCreateRescheduleOffers, operationalAdminReadiness } from "./operational_admin.js";
import { createPrivateAppointment, createArchiveSummary, createSupportRequest, lookupSupportRequest, createTelegramLink, telegramWebhook, telegramLinkStatus, manageAppointment, lookupFamilyRequest, processNotificationOutbox, scheduleTomorrowReminders, sendInstitutionalEmail, renderInstitutionalEmail, processSupportEmailRetries, publicBookingIsEnabled } from "./family.js";

const json = (data, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...extraHeaders,
    },
  });

const corsHeaders = {
  "access-control-allow-origin": "https://ciba1000dias-lab.github.io",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, idempotency-key, authorization",
};

function isoDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}
function parseDate(value) {
  if (!isoDate(value)) return null;
  const d = new Date(value + "T12:00:00.000Z");
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value ? null : d;
}
function addDays(date, amount) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + amount);
  return d;
}
function havanaToday() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Havana", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function trackingCode(secret, idempotencyKey) {
  if (!secret) throw new Error("TRACKING_SECRET is not configured");
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(idempotencyKey)));
  return [...signature.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}
function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function cors(response) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(corsHeaders)) headers.set(k, v);
  return new Response(response.body, { status: response.status, headers });
}
function dateWindow(url) {
  const today = parseDate(havanaToday());
  const start = url.searchParams.get("from") || havanaToday();
  const end = url.searchParams.get("to") || new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 6, today.getUTCDate() - 1)).toISOString().slice(0, 10);
  const a = parseDate(start), b = parseDate(end);
  if (!a || !b || b < a || (b - a) / 86400000 > 184) return null;
  return { start, end };
}

async function listServices(db) {
  return db.prepare(`
    SELECT id, name, category, reference_time, schedule_mode, public_description,
           family_instructions, preparation_status
    FROM service_catalog
    WHERE active = 1
    ORDER BY sort_order, name
  `).all();
}

async function calendar(db, serviceId, from, to) {
  const service = await db.prepare(`
    SELECT id, name, active, reference_time, schedule_mode
    FROM service_catalog WHERE id = ?
  `).bind(serviceId).first();

  if (!service || !service.active) {
    return { service_id: serviceId, dates: [], message: "Agenda no publicada." };
  }

  const [rules, closures, counts] = await Promise.all([
    db.prepare(`
      SELECT weekday, capacity, starts_on, ends_on FROM service_schedule_rules
      WHERE service_id = ? AND enabled = 1
        AND starts_on <= ? AND (ends_on IS NULL OR ends_on >= ?)
    `).bind(serviceId, to, from).all(),
    db.prepare(`
      SELECT closed_date FROM service_closures
      WHERE service_id = ? AND closed_date BETWEEN ? AND ?
    `).bind(serviceId, from, to).all(),
    db.prepare(`
      SELECT appointment_date, slot_start, COUNT(*) AS used
      FROM appointment_requests
      WHERE service_id = ? AND appointment_date BETWEEN ? AND ?
        AND status = 'confirmed'
      GROUP BY appointment_date, slot_start
    `).bind(serviceId, from, to).all(),
  ]);

  const ruleRows = rules.results || [];
  const closed = new Set((closures.results || []).map((r) => r.closed_date));
  const used = new Map();
  const usedBySlot = new Map();
  for (const row of counts.results || []) {
    used.set(row.appointment_date, (used.get(row.appointment_date) || 0) + row.used);
    if (row.slot_start) usedBySlot.set(row.appointment_date + "|" + row.slot_start, row.used);
  }
  const dates = [];
  for (let d = parseDate(from), last = parseDate(to); d <= last; d = addDays(d, 1)) {
    const date = d.toISOString().slice(0, 10);
    const weekday = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
    const effectiveRule = ruleRows
      .filter((r) => r.weekday === weekday && r.starts_on <= date && (!r.ends_on || r.ends_on >= date))
      .sort((a, b) => b.starts_on.localeCompare(a.starts_on))[0];
    const capacity = effectiveRule?.capacity;
    if (!capacity || closed.has(date)) {
      dates.push({ date, status: "unavailable" });
      continue;
    }
    if (service.schedule_mode === "fixed_slots") {
      const slotCount = serviceId === "confeccion-hc" ? 1 : Math.min(6, capacity);
      const slots = Array.from({length:slotCount},(_,n)=>{
        const [hour,minute]=service.reference_time.split(":").map(Number);
        const total=hour*60+minute+n*10;
        return String(Math.floor(total/60)).padStart(2,"0")+":"+String(total%60).padStart(2,"0");
      }).filter(slot => !usedBySlot.has(date+"|"+slot));
      dates.push({
        date,
        status: slots.length ? "available" : "full",
        remaining: slots.length,
        slots,
        reference_time: service.reference_time,
        schedule_mode: service.schedule_mode,
      });
    } else {
      const remaining = Math.max(0, capacity - (used.get(date) || 0));
      dates.push({
        date,
        status: remaining === 0 ? "full" : "available",
        remaining,
        reference_time: service.reference_time,
        schedule_mode: service.schedule_mode,
      });
    }
  }
  return { service_id: serviceId, dates };
}

async function createAppointment(request, env) {
  if (!(await publicBookingIsEnabled(env))) {
    return json({ error: "El servicio de reservas no está disponible en este momento." }, 503);
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body.service_id !== "string" || !/^[a-z0-9-]{2,40}$/.test(body.service_id) || !parseDate(body.date)) {
    return json({ error: "Solicitud incompleta o inválida." }, 400);
  }

  const idempotencyKey = request.headers.get("idempotency-key");
  if (!idempotencyKey || !/^[a-zA-Z0-9_-]{16,100}$/.test(idempotencyKey)) {
    return json({ error: "Falta una clave de solicitud válida. Intente nuevamente." }, 400);
  }

  const idempotencyHash = await sha256(idempotencyKey);
  const existing = await env.DB.prepare(`
    SELECT id, appointment_date, service_name_snapshot, reference_time,
           instructions_snapshot, preparation_status_snapshot
    FROM appointment_requests WHERE idempotency_key = ?
  `).bind(idempotencyHash).first();
  if (existing) {
    return json({
      status: "confirmed",
      tracking_code: await trackingCode(env.TRACKING_SECRET, idempotencyKey),
      appointment: {
        service: existing.service_name_snapshot,
        date: existing.appointment_date,
        reference_time: existing.reference_time,
        instructions: existing.instructions_snapshot,
        preparation_status: existing.preparation_status_snapshot,
      },
      message: "Solicitud ya procesada. Se recuperó la misma confirmación.",
    }, 200);
  }

  const today = havanaToday();
  if (body.date < today) return json({ error: "No se puede reservar una fecha pasada." }, 400);

  const service = await env.DB.prepare(`
    SELECT id, name, active, reference_time, schedule_mode, public_description,
           family_instructions, preparation_status
    FROM service_catalog WHERE id = ?
  `).bind(body.service_id).first();
  if (!service || !service.active) return json({ error: "Este servicio aún no tiene agenda publicada." }, 409);

  const id = crypto.randomUUID();
  const code = await trackingCode(env.TRACKING_SECRET, idempotencyKey);
  const codeHash = await sha256(code);
  const weekdayDate = parseDate(body.date);
  const weekday = weekdayDate.getUTCDay() === 0 ? 7 : weekdayDate.getUTCDay();
  const rule = await env.DB.prepare(`
    SELECT capacity FROM service_schedule_rules
    WHERE service_id = ? AND weekday = ? AND enabled = 1
      AND starts_on <= ? AND (ends_on IS NULL OR ends_on >= ?)
    ORDER BY starts_on DESC LIMIT 1
  `).bind(service.id, weekday, body.date, body.date).first();

  if (!rule) return json({ error: "No existe agenda publicada para esa fecha." }, 409);
  const closure = await env.DB.prepare(`
    SELECT 1 AS closed FROM service_closures
    WHERE service_id = ? AND closed_date = ?
  `).bind(service.id, body.date).first();
  if (closure) return json({ error: "El servicio no atenderá en la fecha seleccionada." }, 409);

  // Una sola sentencia INSERT...SELECT condiciona la reserva al cupo restante.
  // El índice UNIQUE de idempotencia impide que un reintento cree otra reserva.
  const result = await env.DB.prepare(`
    INSERT INTO appointment_requests
      (id, service_id, appointment_date, reference_time, status,
       tracking_code_hash, idempotency_key, service_name_snapshot,
       instructions_snapshot, preparation_status_snapshot)
    SELECT ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?, ?
    WHERE (
      SELECT COUNT(*) FROM appointment_requests
      WHERE service_id = ? AND appointment_date = ? AND status = 'confirmed'
    ) < ?
      AND NOT EXISTS (
        SELECT 1 FROM appointment_requests WHERE idempotency_key = ?
      )
  `).bind(
    id, service.id, body.date, service.reference_time, codeHash,
    idempotencyHash, service.name,
    service.family_instructions || service.public_description || "",
    service.preparation_status, service.id, body.date, rule.capacity,
    idempotencyHash
  ).run();

  if (!result.success || result.meta?.changes !== 1) {
    const replay = await env.DB.prepare(`
      SELECT id, appointment_date, service_name_snapshot, reference_time,
             instructions_snapshot, preparation_status_snapshot
      FROM appointment_requests WHERE idempotency_key = ?
    `).bind(idempotencyHash).first();
    if (replay) {
      return json({
        status: "confirmed",
        tracking_code: code,
        appointment: {
          service: replay.service_name_snapshot,
          date: replay.appointment_date,
          reference_time: replay.reference_time,
          instructions: replay.instructions_snapshot,
          preparation_status: replay.preparation_status_snapshot,
        },
        message: "Solicitud ya procesada. Se recuperó la misma confirmación.",
      }, 200);
    }
    return json({ error: "El cupo ya no está disponible. Actualice la agenda." }, 409);
  }

  return json({
    status: "confirmed",
    tracking_code: code,
    appointment: {
      service: service.name,
      date: body.date,
      reference_time: service.reference_time,
      instructions: service.family_instructions || service.public_description || "",
      preparation_status: service.preparation_status,
    },
    message: "Conserve este código. Se muestra una sola vez.",
  }, 201);
}


async function lookupAppointment(db, code) {
  if (!/^[A-F0-9]{32}$/.test(code)) return json({ error: "Código inválido." }, 400);
  const codeHash = await sha256(code);
  const row = await db.prepare(`
    SELECT a.service_id, s.schedule_mode, a.service_name_snapshot, a.appointment_date,
           a.reference_time, a.slot_start, a.status, a.instructions_snapshot,
           a.preparation_status_snapshot, a.created_at
    FROM appointment_requests a JOIN service_catalog s ON s.id=a.service_id
    WHERE a.tracking_code_hash = ?
  `).bind(codeHash).first();
  if (!row) return json({ error: "No se encontró una solicitud con ese código." }, 404);
  return json({
    status: row.status,
    service_id: row.service_id,
    schedule_mode: row.schedule_mode,
    service: row.service_name_snapshot,
    date: row.appointment_date,
    reference_time: row.reference_time,
    slot_start: row.slot_start,
    instructions: row.instructions_snapshot,
    preparation_status: row.preparation_status_snapshot,
    received_at: row.created_at,
    note: "Consulta administrativa. No contiene ni sustituye documentos clínicos.",
  });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") return cors(new Response(null, { status: 204 }));
    const url = new URL(request.url);
    try {
      if (url.pathname === "/mcp") return await handleMcpRequest(request, env, listServices, calendar, dateWindow);
      if (url.pathname === "/api/operational/inbox" && request.method === "POST") return await ingestOperationalMessage(request, env);
      if (url.pathname === "/api/admin/operational/senders" && request.method === "GET") return cors(await listOperationalSenders(request, env));
      const senderChallengeMatch = url.pathname.match(/^\/api\/admin\/operational\/senders\/([^/]+)\/challenge$/);
      if (senderChallengeMatch && request.method === "POST") return cors(await createSenderChallenge(request, env, decodeURIComponent(senderChallengeMatch[1])));
      const senderActivateMatch = url.pathname.match(/^\/api\/admin\/operational\/senders\/([^/]+)\/activate$/);
      if (senderActivateMatch && request.method === "POST") return cors(await activateVerifiedSender(request, env, decodeURIComponent(senderActivateMatch[1])));
      const senderRevokeMatch = url.pathname.match(/^\/api\/admin\/operational\/senders\/([^/]+)\/revoke$/);
      if (senderRevokeMatch && request.method === "POST") return cors(await revokeOperationalSender(request, env, decodeURIComponent(senderRevokeMatch[1])));
      const familyOfferMatch = url.pathname.match(/^\/api\/family\/reschedule-offers\/([A-Za-z0-9_-]{32,200})$/);
      if (familyOfferMatch && ["GET", "POST"].includes(request.method)) return cors(await familyRescheduleOffer(request, env, ctx, familyOfferMatch[1], request.method));
      if (url.pathname === "/api/admin/login" && request.method === "POST") return cors(await adminLogin(request, env));
      if (url.pathname === "/api/admin/me" && request.method === "GET") return cors(await adminMe(request, env));
      if (url.pathname === "/api/admin/logout" && request.method === "POST") return cors(await adminLogout(request, env));
      if (url.pathname === "/api/admin/change-password" && request.method === "POST") return cors(await adminChangePassword(request, env));
      if (url.pathname === "/api/admin/overview" && request.method === "GET") return cors(await adminOverview(request, env));
      if (url.pathname === "/api/admin/catalog" && request.method === "GET") return cors(await adminCatalog(request, env));
      if (url.pathname === "/api/admin/operational/overview" && request.method === "GET") return cors(await operationalAdminOverview(request, env));
      if (url.pathname === "/api/admin/operational/readiness" && request.method === "GET") return cors(await operationalAdminReadiness(request, env));
      if (url.pathname === "/api/admin/operational/uncertain-deliveries" && request.method === "GET") return cors(await listUncertainDeliveries(request, env));
      const deliveryReconcileMatch = url.pathname.match(/^\/api\/admin\/operational\/deliveries\/([a-z_]+)\/([A-Za-z0-9_-]{8,100})\/reconcile$/);
      if (deliveryReconcileMatch && request.method === "POST") return cors(await reconcileUncertainDelivery(request, env, deliveryReconcileMatch[1], deliveryReconcileMatch[2]));
      const operationalDecisionMatch = url.pathname.match(/^\/api\/admin\/operational\/actions\/([A-Fa-f0-9-]{20,80})\/(approve|reject)$/);
      if (operationalDecisionMatch && request.method === "POST") return cors(await operationalAdminDecision(request, env, operationalDecisionMatch[1], operationalDecisionMatch[2]));
      const operationalPreviewMatch = url.pathname.match(/^\/api\/admin\/operational\/actions\/([A-Fa-f0-9-]{20,80})\/reschedule-preview$/);
      if (operationalPreviewMatch && request.method === "GET") return cors(await operationalAdminReschedulePreview(request, env, operationalPreviewMatch[1]));
      const operationalCreateOffersMatch = url.pathname.match(/^\/api\/admin\/operational\/actions\/([A-Fa-f0-9-]{20,80})\/create-reschedule-offers$/);
      if (operationalCreateOffersMatch && request.method === "POST") return cors(await operationalAdminCreateRescheduleOffers(request, env, operationalCreateOffersMatch[1]));
      if (url.pathname === "/api/internal/email-test" && request.method === "POST") {
        const testRecipient = String(env.EMAIL_TEST_RECIPIENT || "").trim();
        const validTestRecipient = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testRecipient);
        if (env.APP_MODE !== "staging" || !env.EMAIL_TEST_SECRET ||
            !validTestRecipient || testRecipient.toLowerCase() === String(env.EMAIL_FROM || "").toLowerCase()) {
          return cors(json({ error: "Ruta no disponible: falta un destinatario de pruebas válido y separado del remitente institucional." }, 404));
        }
        const supplied = request.headers.get("x-hpjrm-email-test-token") || "";
        if (!constantTimeEqual(supplied, env.EMAIL_TEST_SECRET)) return cors(json({ error: "No autorizado." }, 401));
        const testMail = renderInstitutionalEmail({
          preheader: "Prueba técnica de la integración de correo institucional.",
          status: "Prueba técnica",
          title: "Integración de correo verificada",
          intro: "El Worker de staging se comunicó correctamente con el servicio institucional de Gmail.",
          details: [{ label: "Recorrido", value: "Worker → Apps Script → Gmail" }],
          notice: "Este mensaje es una prueba técnica. No corresponde a una solicitud ni contiene datos de pacientes."
        });
        await sendInstitutionalEmail(env, { to: testRecipient, subject: "Prueba de integración Worker | HPJRM en línea", text: testMail.text, html: testMail.html });
        return cors(json({ ok: true, destination: "configured-test-mailbox" }));
      }
      if (url.pathname === "/api/health" && request.method === "GET") {
        const bookingEnabled = await publicBookingIsEnabled(env);
        return cors(json({ status: "ok", mode: bookingEnabled ? "public" : (env.APP_MODE || "unconfigured"), booking_enabled: bookingEnabled }));
      }
      if (url.pathname === "/api/services" && request.method === "GET") {
        if (!env.DB) return cors(json({ error: "Base de datos no configurada." }, 503));
        const result = await listServices(env.DB);
        return cors(json(result.results || []));
      }
      if (url.pathname === "/api/calendar" && request.method === "GET") {
        if (!env.DB) return cors(json({ error: "Base de datos no configurada." }, 503));
        const serviceId = url.searchParams.get("service");
        const window = dateWindow(url);
        if (!serviceId || !/^[a-z0-9-]{2,40}$/.test(serviceId) || !window) {
          return cors(json({ error: "Parámetros de calendario inválidos." }, 400));
        }
        return cors(json(await calendar(env.DB, serviceId, window.start, window.end)));
      }
      if (url.pathname === "/api/appointments" && request.method === "POST") {
        if (!env.DB) return cors(json({ error: "Base de datos no configurada." }, 503));
        return cors(await createPrivateAppointment(request, env, ctx));
      }
      if (url.pathname === "/api/telegram/link" && request.method === "POST") {
        if (!env.DB) return cors(json({ error: "Base de datos no configurada." }, 503));
        return cors(await createTelegramLink(request, env));
      }
      if (url.pathname === "/api/telegram/link-status" && request.method === "GET") {
        if (!env.DB) return cors(json({ error: "Base de datos no configurada." }, 503));
        return cors(await telegramLinkStatus(url, env));
      }
      if (url.pathname === "/api/telegram/webhook" && request.method === "POST") {
        if (!env.DB) return cors(json({ error: "Base de datos no configurada." }, 503));
        return cors(await telegramWebhook(request, env));
      }
      if (url.pathname === "/api/archive/summary" && request.method === "POST") {
        if (!env.DB) return cors(json({ error: "Base de datos no configurada." }, 503));
        return cors(await createArchiveSummary(request, env, ctx));
      }
      if (url.pathname === "/api/support" && request.method === "POST") {
        return cors(await createSupportRequest(request, env));
      }
      const supportParts=url.pathname.split("/");
      if (request.method === "GET" && supportParts.length===4 && supportParts[1]==="api" && supportParts[2]==="support" && /^[A-Fa-f0-9]{32}$/.test(supportParts[3])) {
        if (!env.DB) return cors(json({ error: "Base de datos no configurada." }, 503));
        const support=await lookupSupportRequest(env.DB,supportParts[3].toUpperCase());
        return cors(support ? json(support) : json({error:"No se encontró una solicitud con ese código."},404));
      }
      const manageParts=url.pathname.split("/");
      const manageMatch=manageParts.length===5 && manageParts[1]==="api" && manageParts[2]==="requests" && /^[A-Fa-f0-9]{32}$/.test(manageParts[3]) && ["cancel","reschedule"].includes(manageParts[4]) ? [null,manageParts[3],manageParts[4]] : null;
      if (manageMatch && request.method === "POST") {
        if (!env.DB) return cors(json({ error: "Base de datos no configurada." }, 503));
        return cors(await manageAppointment(request,env,manageMatch[1].toUpperCase(),manageMatch[2],ctx));
      }
      const trackingParts=url.pathname.split("/");
      const trackingMatch=trackingParts.length===4 && trackingParts[1]==="api" && trackingParts[2]==="requests" && /^[A-Fa-f0-9]{32}$/.test(trackingParts[3]) ? [null,trackingParts[3]] : null;
      if (trackingMatch && request.method === "GET") {
        if (!env.DB) return cors(json({ error: "Base de datos no configurada." }, 503));
        const archive=await lookupFamilyRequest(env.DB,trackingMatch[1].toUpperCase());
        return cors(archive ? json(archive) : await lookupAppointment(env.DB, trackingMatch[1].toUpperCase()));
      }
      return cors(json({ error: "Ruta no encontrada." }, 404));
    } catch {
      return cors(json({ error: "No se pudo completar la operación. Intente nuevamente." }, 500));
    }
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil((async () => {
      await expireRescheduleOffers(env.DB);
      await scheduleTomorrowReminders(env);
      await processNotificationOutbox(env);
      await processSupportEmailRetries(env);
      await processOperationalMailOutbox(env);
      await processRescheduleOfferOutbox(env);
      const localParts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Havana", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
      if (localParts.find(part => part.type === "hour")?.value === "07") await enqueueDailyOperationalDigest(env);
      await processOperationalDigestOutbox(env);
      await processOperationalAlertOutbox(env);
    })());
  },
};
