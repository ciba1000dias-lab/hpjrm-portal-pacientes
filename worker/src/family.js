const MUNICIPALITIES = new Set([
  "Bahía Honda","Mariel","Guanajay","Caimito","Bauta","Artemisa",
  "San Antonio de los Baños","Güira de Melena","Alquízar","Candelaria",
  "San Cristóbal","Otra provincia"
]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateFamilyPayload(body, serviceCategory) {
  const p = body?.patient || {};
  const c = body?.contact || {};
  if (!p.full_name?.trim() || p.full_name.trim().length > 160) return "Indique el nombre y los apellidos del paciente.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.birth_date || "")) return "Indique una fecha de nacimiento válida.";
  const birth = new Date(p.birth_date + "T12:00:00Z");
  if (Number.isNaN(birth.getTime()) || birth.toISOString().slice(0,10) !== p.birth_date || birth > new Date()) return "La fecha de nacimiento no es válida.";
  if (!p.address?.trim() || p.address.trim().length > 300) return "Indique la dirección particular.";
  if (!MUNICIPALITIES.has(p.municipality)) return "Seleccione un municipio válido.";
  if (c.phone && !/^\+?[0-9\s()-]{7,20}$/.test(c.phone)) return "Revise el número de teléfono.";
  if (!["email","telegram"].includes(c.channel)) return "Seleccione un canal de notificación.";
  if (c.channel === "email" && !EMAIL_RE.test(c.email || "")) return "Indique un correo electrónico válido.";
  if (serviceCategory === "consulta") {
    if (!body.reason?.trim() || body.reason.trim().length > 500) return "Describa brevemente el motivo de consulta.";
    if (body.has_referral !== true) return "Para solicitar una consulta médica es obligatorio contar con remisión al servicio.";
  }
  return null;
}

function base64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function unbase64(value) {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}
export async function encryptPrivatePayload(env, payload) {
  if (!env.PII_ENCRYPTION_KEY) throw new Error("PII_ENCRYPTION_KEY_MISSING");
  const raw = unbase64(env.PII_ENCRYPTION_KEY);
  if (raw.length !== 32) throw new Error("PII_ENCRYPTION_KEY_INVALID");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = await crypto.subtle.encrypt({name:"AES-GCM",iv}, key, data);
  return "v1." + base64(iv) + "." + base64(new Uint8Array(ciphertext));
}
export async function decryptPrivatePayload(env, value) {
  if (!env.PII_ENCRYPTION_KEY || !value?.startsWith("v1.")) throw new Error("PII_ENCRYPTION_KEY_MISSING");
  const [, ivText, dataText] = value.split(".");
  const key = await crypto.subtle.importKey("raw", unbase64(env.PII_ENCRYPTION_KEY), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({name:"AES-GCM",iv:unbase64(ivText)}, key, unbase64(dataText));
  return JSON.parse(new TextDecoder().decode(plain));
}
export async function resolveTelegramLink(db, code) {
  if (!/^[A-Fa-f0-9-]{32,36}$/.test(code || "")) return null;
  const hash = await sha256(code);
  const row = await db.prepare(`SELECT chat_id FROM telegram_link_tokens
    WHERE token_hash=? AND chat_id IS NOT NULL AND consumed_at IS NULL AND expires_at > CURRENT_TIMESTAMP`).bind(hash).first();
  if (!row?.chat_id) return null;
  await db.prepare("UPDATE telegram_link_tokens SET consumed_at=CURRENT_TIMESTAMP WHERE token_hash=? AND consumed_at IS NULL").bind(hash).run();
  return row.chat_id;
}
export async function createTelegramLink(request, env) {
  if (!env.TELEGRAM_BOT_USERNAME || !env.DB) return new Response(JSON.stringify({error:"Telegram no está configurado todavía."}),{status:503,headers:{"content-type":"application/json"}});
  const token = crypto.randomUUID();
  const hash = await sha256(token);
  await env.DB.prepare("INSERT INTO telegram_link_tokens(token_hash,expires_at) VALUES(?,datetime('now','+10 minutes'))").bind(hash).run();
  return new Response(JSON.stringify({start_url:"https://t.me/"+env.TELEGRAM_BOT_USERNAME+"?start="+token,code:token,expires_in_seconds:600}),{headers:{"content-type":"application/json","cache-control":"no-store"}});
}
export async function telegramWebhook(request, env) {
  if (!env.TELEGRAM_WEBHOOK_SECRET || request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TELEGRAM_WEBHOOK_SECRET) {
    return new Response("Forbidden",{status:403});
  }
  const update = await request.json().catch(()=>null);
  const message = update?.message;
  const text = message?.text || "";
  const match = text.match(/^\/start\s+([A-Fa-f0-9-]{32,36})$/);
  if (match && message?.chat?.id != null) {
    const hash = await sha256(match[1]);
    const result = await env.DB.prepare(`UPDATE telegram_link_tokens
      SET chat_id=?, linked_at=CURRENT_TIMESTAMP
      WHERE token_hash=? AND consumed_at IS NULL AND expires_at > CURRENT_TIMESTAMP`)
      .bind(String(message.chat.id),hash).run();
    if (result.meta?.changes === 1 && env.TELEGRAM_BOT_TOKEN) {
      await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{
        method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({chat_id:message.chat.id,text:"Telegram quedó vinculado al Portal HPJRM en línea. Puede regresar al formulario y verificar la conexión."})
      }).catch(()=>{});
    }
  }
  return new Response("ok");
}
export async function telegramLinkStatus(url, env) {
  const code=url.searchParams.get("code")||"";
  if (!/^[A-Fa-f0-9-]{32,36}$/.test(code)) return new Response(JSON.stringify({error:"Código inválido."}),{status:400,headers:{"content-type":"application/json"}});
  const hash=await sha256(code);
  const row=await env.DB.prepare("SELECT chat_id,expires_at FROM telegram_link_tokens WHERE token_hash=?").bind(hash).first();
  return new Response(JSON.stringify({linked:!!row?.chat_id && !row?.consumed_at,expired:!row || row.expires_at <= new Date().toISOString().replace("T"," ").slice(0,19)}),{headers:{"content-type":"application/json","cache-control":"no-store"}});
}
export async function saveAppointmentPrivateData(env, appointmentId, body, chatId) {
  const payload={
    patient:{
      full_name:body.patient.full_name.trim(),
      birth_date:body.patient.birth_date,
      address:body.patient.address.trim(),
      municipality:body.patient.municipality
    },
    contact:{
      channel:body.contact.channel,
      email:body.contact.channel==="email"?body.contact.email.trim():null,
      phone:body.contact.phone?.trim()||null,
      telegram_chat_id:chatId||null
    },
    reason:body.reason?.trim()||null,
    has_referral:body.has_referral===true
  };
  const encrypted=await encryptPrivatePayload(env,payload);
  await env.DB.prepare("INSERT INTO appointment_private_data(appointment_id,encrypted_payload) VALUES(?,?)").bind(appointmentId,encrypted).run();
  const channel=payload.contact.channel;
  await env.DB.prepare("INSERT OR IGNORE INTO notification_outbox(id,appointment_id,notification_type,channel,status,scheduled_at) VALUES(?,?,'confirmation',?,'queued',CURRENT_TIMESTAMP)")
    .bind(crypto.randomUUID(),appointmentId,channel).run();
}
function htmlEscape(s) {
  return String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
async function deliver(env, row) {
  const appointment=await env.DB.prepare(`SELECT a.id,a.status,a.appointment_date,a.reference_time,a.service_name_snapshot,
    p.encrypted_payload FROM appointment_requests a JOIN appointment_private_data p ON p.appointment_id=a.id WHERE a.id=?`).bind(row.appointment_id).first();
  if (!appointment || appointment.status!=="confirmed") {
    await env.DB.prepare("UPDATE notification_outbox SET status='cancelled' WHERE id=?").bind(row.id).run();
    return;
  }
  const payload=await decryptPrivatePayload(env,appointment.encrypted_payload);
  const service=htmlEscape(appointment.service_name_snapshot);
  const date=htmlEscape(appointment.appointment_date);
  const time=htmlEscape(appointment.reference_time||"08:00");
  const reminder=row.notification_type==="reminder";
  const subject=reminder?"Recordatorio de turno · HPJRM":"Turno confirmado · HPJRM";
  const text=(reminder?"Le recordamos que mañana tiene un turno en el HPJRM.":"Su turno ha sido confirmado en el HPJRM.")+
    "\nServicio: "+appointment.service_name_snapshot+"\nFecha: "+appointment.appointment_date+
    "\nHora de referencia: "+(appointment.reference_time||"08:00")+
    "\nLa hora indicada es de referencia y pueden producirse demoras por dificultades técnicas, materiales u organizativas.";
  if (row.channel==="email") {
    if (!env.EMAIL || !env.EMAIL_FROM || !payload.contact.email) throw new Error("EMAIL_SENDING_NOT_CONFIGURED");
    await env.EMAIL.send({from:env.EMAIL_FROM,to:payload.contact.email,subject,text,
      html:"<h2>"+(reminder?"Mañana tiene un turno":"Su turno ha sido confirmado")+"</h2><p><b>Servicio:</b> "+service+"</p><p><b>Fecha:</b> "+date+"</p><p><b>Hora de referencia:</b> "+time+"</p><p>La hora indicada es de referencia. Pueden producirse demoras por dificultades técnicas, materiales u organizativas.</p><p>Hospital Pediátrico Docente José Ramón Martínez Álvarez · Guanajay, Artemisa.</p>"});
  } else {
    if (!env.TELEGRAM_BOT_TOKEN || !payload.contact.telegram_chat_id) throw new Error("TELEGRAM_NOT_CONFIGURED");
    const response=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({chat_id:payload.contact.telegram_chat_id,text,disable_web_page_preview:true})
    });
    const result=await response.json().catch(()=>null);
    if (!response.ok || !result?.ok) throw new Error("TELEGRAM_DELIVERY_FAILED");
  }
  await env.DB.prepare("UPDATE notification_outbox SET status='sent',sent_at=CURRENT_TIMESTAMP,attempt_count=attempt_count+1,last_error_code=NULL WHERE id=?").bind(row.id).run();
}
export async function processNotificationOutbox(env) {
  if (!env.DB) return;
  const due=await env.DB.prepare(`SELECT id,appointment_id,notification_type,channel FROM notification_outbox
    WHERE status IN ('queued','failed') AND scheduled_at<=CURRENT_TIMESTAMP AND attempt_count<4
    ORDER BY scheduled_at LIMIT 30`).all();
  for (const row of due.results||[]) {
    await env.DB.prepare("UPDATE notification_outbox SET status='sending' WHERE id=? AND status IN ('queued','failed')").bind(row.id).run();
    try { await deliver(env,row); }
    catch (error) {
      await env.DB.prepare(`UPDATE notification_outbox SET status='failed',attempt_count=attempt_count+1,
        last_error_code=?,scheduled_at=datetime('now','+30 minutes') WHERE id=?`)
        .bind(String(error?.message||"DELIVERY_ERROR").slice(0,80),row.id).run();
    }
  }
}
export async function scheduleTomorrowReminders(env) {
  const tomorrow=await env.DB.prepare("SELECT date('now','+1 day') AS d").first();
  const rows=await env.DB.prepare(`SELECT a.id,p.encrypted_payload FROM appointment_requests a
    JOIN appointment_private_data p ON p.appointment_id=a.id
    WHERE a.status='confirmed' AND a.appointment_date=?`).bind(tomorrow.d).all();
  for (const row of rows.results||[]) {
    const payload=await decryptPrivatePayload(env,row.encrypted_payload);
    await env.DB.prepare(`INSERT OR IGNORE INTO notification_outbox
      (id,appointment_id,notification_type,channel,status,scheduled_at)
      VALUES(?,?,'reminder',?,'queued',CURRENT_TIMESTAMP)`)
      .bind(crypto.randomUUID(),row.id,payload.contact.channel).run();
  }
}
async function sha256(value) {
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
