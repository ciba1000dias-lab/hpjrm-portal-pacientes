export async function publicBookingIsEnabled(env) {
  if (env.PUBLIC_BOOKING_ENABLED === "true") return true;
  if (!env.DB) return false;
  try {
    const setting = await env.DB.prepare("SELECT value FROM portal_settings WHERE key='public_booking_enabled'").first();
    return setting?.value === "true";
  } catch {
    return false;
  }
}

const MUNICIPALITIES = new Set([
  "Bahía Honda","Mariel","Guanajay","Caimito","Bauta","Artemisa",
  "San Antonio de los Baños","Güira de Melena","Alquízar","Candelaria",
  "San Cristóbal","Otra provincia"
]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateFamilyPayload(body, serviceCategory) {
  const p = body?.patient || {};
  const c = body?.contact || {};
  const g = body?.guardian || {};
  if (!g.full_name?.trim() || g.full_name.trim().length > 160) return "Indique el nombre de la madre, padre o persona responsable.";
  if (!["madre","padre","tutor","otro"].includes(g.relationship)) return "Seleccione el vínculo de la persona responsable.";
  if (!p.full_name?.trim() || p.full_name.trim().length > 160) return "Indique el nombre y los apellidos del paciente.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.birth_date || "")) return "Indique una fecha de nacimiento válida.";
  const birth = new Date(p.birth_date + "T12:00:00Z");
  if (Number.isNaN(birth.getTime()) || birth.toISOString().slice(0,10) !== p.birth_date || birth > new Date()) return "La fecha de nacimiento no es válida.";
  if (!p.address?.trim() || p.address.trim().length > 300) return "Indique la dirección particular.";
  if (!MUNICIPALITIES.has(p.municipality)) return "Seleccione un municipio válido.";
  if (body.hc_number && (typeof body.hc_number!=="string" || !/^[A-Za-z0-9][A-Za-z0-9 .\/-]{0,39}$/.test(body.hc_number.trim()))) return "Revise el número de historia clínica.";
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

async function recordHcCatalog(env,hcNumber,sourceType,sourceId) {
  const normalized=String(hcNumber||"").trim().toUpperCase().replace(/\s+/g," ");
  if(!normalized) return;
  if(!env.PII_ENCRYPTION_KEY) throw new Error("PII_ENCRYPTION_KEY_MISSING");
  const key=await crypto.subtle.importKey("raw",unbase64(env.PII_ENCRYPTION_KEY),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const signature=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(normalized)));
  const digest=[...signature].map(b=>b.toString(16).padStart(2,"0")).join("");
  const encrypted=await encryptPrivatePayload(env,{hc_number:normalized});
  await env.DB.batch([
    env.DB.prepare("INSERT INTO family_hc_catalog(hc_number_hash,encrypted_hc_number) VALUES(?,?) ON CONFLICT(hc_number_hash) DO UPDATE SET last_seen_at=CURRENT_TIMESTAMP").bind(digest,encrypted),
    env.DB.prepare("INSERT OR IGNORE INTO family_hc_catalog_sources(id,hc_number_hash,source_type,source_id) VALUES(?,?,?,?)").bind(crypto.randomUUID(),digest,sourceType,sourceId)
  ]);
}
export async function resolveTelegramLink(db, code) {
  if (!/^[A-Fa-f0-9-]{32,36}$/.test(code || "")) return null;
  const hash = await sha256(code);
  const row = await db.prepare(`SELECT chat_id FROM telegram_link_tokens
    WHERE token_hash=? AND chat_id IS NOT NULL AND consumed_at IS NULL AND expires_at > CURRENT_TIMESTAMP`).bind(hash).first();
  if (!row?.chat_id) return null;
  await db.prepare("UPDATE telegram_link_tokens SET consumed_at=CURRENT_TIMESTAMP,chat_id=NULL WHERE token_hash=? AND consumed_at IS NULL").bind(hash).run();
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
  const row=await env.DB.prepare("SELECT chat_id,expires_at,consumed_at,(expires_at>CURRENT_TIMESTAMP) AS valid FROM telegram_link_tokens WHERE token_hash=?").bind(hash).first();
  return new Response(JSON.stringify({linked:!!row?.chat_id && !row?.consumed_at && !!row?.valid,expired:!row || !row.valid}),{headers:{"content-type":"application/json","cache-control":"no-store"}});
}
export async function saveAppointmentPrivateData(env, appointmentId, body, chatId, trackingCode) {
  const payload={
    patient:{
      full_name:body.patient.full_name.trim(),
      birth_date:body.patient.birth_date,
      address:body.patient.address.trim(),
      municipality:body.patient.municipality
    },
    guardian:{
      full_name:body.guardian.full_name.trim(),
      relationship:body.guardian.relationship
    },
    no_existing_hc:body.no_existing_hc===true,
    hc_number:body.hc_number?.trim()||null,
    contact:{
      channel:body.contact.channel,
      email:body.contact.channel==="email"?body.contact.email.trim():null,
      telegram_chat_id:chatId||null
    },
    reason:body.reason?.trim()||null,
    has_referral:body.has_referral===true,
    tracking_code:trackingCode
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
const EMAIL_BRAND = {
  logoUrl: "https://ciba1000dias-lab.github.io/hpjrm-portal-pacientes/assets/logo-hpjrm.svg",
  portal: "HPJRM en línea",
  hospital: "Hospital Pediátrico Docente José Ramón Martínez Álvarez",
  location: "Guanajay, Artemisa, Cuba",
  motto: "Guardianes de la Salud de los niños Artemiseños",
  reply: "hpjrmenlinea@gmail.com"
};

export function renderInstitutionalEmail({ preheader, status, title, intro, details = [], trackingCode = "", instructions = "", notice = "" }) {
  const safe = htmlEscape;
  const detailRows = details.map(item =>
    '<tr><td style="padding:11px 14px;border-bottom:1px solid #e7edf2;color:#5c7182;font-size:13px;width:38%;">' +
    safe(item.label) + '</td><td style="padding:11px 14px;border-bottom:1px solid #e7edf2;color:#173b56;font-size:14px;font-weight:700;">' +
    safe(item.value) + '</td></tr>'
  ).join("");
  const detailsBlock = detailRows
    ? '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e2eaf0;border-radius:12px;border-collapse:separate;background:#ffffff;">' + detailRows + '</table>'
    : "";
  const trackingBlock = trackingCode
    ? '<div style="margin:20px 0;padding:17px 18px;text-align:center;background:#eef6fa;border:1px dashed #9dbbca;border-radius:12px;">' +
      '<div style="font-size:12px;color:#547083;margin-bottom:7px;">CÓDIGO DE SEGUIMIENTO</div>' +
      '<div style="font-family:Arial,sans-serif;font-size:21px;letter-spacing:2px;font-weight:700;color:#125b78;word-break:break-all;">' + safe(trackingCode) + '</div>' +
      '<div style="font-size:12px;color:#5c7182;margin-top:8px;">Guárdelo para consultar el estado de su solicitud.</div></div>'
    : "";
  const instructionsBlock = instructions
    ? '<div style="margin-top:18px;padding:15px 16px;background:#f5f8fa;border-left:4px solid #2b8298;border-radius:7px;">' +
      '<div style="font-size:13px;font-weight:700;color:#174d69;margin-bottom:6px;">Información del servicio</div>' +
      '<div style="font-size:14px;line-height:1.65;color:#385366;white-space:pre-line;">' + safe(instructions) + '</div></div>'
    : "";
  const noticeBlock = notice
    ? '<div style="margin-top:18px;padding:14px 16px;background:#fff8e9;border:1px solid #f0dfb8;border-radius:9px;color:#72551e;font-size:13px;line-height:1.6;">' + safe(notice) + '</div>'
    : "";
  const html =
    '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:0;background:#edf2f6;font-family:Arial,Helvetica,sans-serif;color:#183b55;">' +
    '<div style="display:none;font-size:1px;color:#edf2f6;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">' + safe(preheader || title) + '</div>' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#edf2f6;"><tr><td align="center" style="padding:26px 12px;">' +
    '<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;">' +
    '<tr><td bgcolor="#123d5a" style="padding:22px 25px;background:#123d5a;">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>' +
    '<td width="82" valign="middle" style="width:82px;padding-right:16px;"><img src="' + EMAIL_BRAND.logoUrl + '" width="68" alt="Logotipo oficial del HPJRM" style="display:block;width:68px;height:auto;max-height:88px;border:0;outline:none;text-decoration:none;"></td>' +
    '<td valign="middle"><div style="font-size:21px;line-height:1.2;font-weight:700;color:#ffffff;">' + EMAIL_BRAND.portal + '</div>' +
    '<div style="font-size:12px;line-height:1.5;color:#d9e8f0;margin-top:5px;">' + EMAIL_BRAND.hospital + '</div>' +
    '<div style="font-size:11px;line-height:1.4;color:#b9d7e3;margin-top:5px;font-style:italic;">' + EMAIL_BRAND.motto + '</div></td>' +
    '</tr></table></td></tr>' +
    '<tr><td style="padding:29px 28px 25px;">' +
    '<div style="display:inline-block;padding:6px 10px;background:#e8f3f6;border-radius:20px;color:#17647b;font-size:11px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;">' + safe(status || "Información institucional") + '</div>' +
    '<h1 style="margin:15px 0 10px;font-size:23px;line-height:1.3;color:#173e5a;">' + safe(title) + '</h1>' +
    '<p style="margin:0 0 21px;font-size:15px;line-height:1.7;color:#40596b;">' + safe(intro) + '</p>' +
    detailsBlock + trackingBlock + instructionsBlock + noticeBlock +
    '<p style="margin:24px 0 0;font-size:14px;line-height:1.65;color:#40596b;">Atentamente,<br><strong style="color:#173e5a;">Equipo de HPJRM en línea</strong></p>' +
    '</td></tr>' +
    '<tr><td bgcolor="#f4f7f9" style="padding:19px 25px;text-align:center;background:#f4f7f9;border-top:1px solid #e5ebef;">' +
    '<div style="font-size:12px;line-height:1.6;color:#486173;font-weight:700;">' + EMAIL_BRAND.hospital + '</div>' +
    '<div style="font-size:11px;line-height:1.6;color:#6b7f8d;">' + EMAIL_BRAND.location + '</div>' +
    '<div style="font-size:11px;line-height:1.6;color:#17647b;font-style:italic;margin-top:5px;">' + EMAIL_BRAND.motto + '</div>' +
    '<div style="font-size:10px;line-height:1.5;color:#8796a0;margin-top:10px;">Mensaje automático. No responda a este correo para gestionar turnos.</div>' +
    '</td></tr></table></td></tr></table></body></html>';
  const textLines = [
    EMAIL_BRAND.portal,
    EMAIL_BRAND.hospital,
    EMAIL_BRAND.motto,
    "",
    status || "Información institucional",
    title,
    "",
    intro,
    ...details.map(item => item.label + ": " + item.value),
    trackingCode ? "Código de seguimiento: " + trackingCode : "",
    instructions ? "Información del servicio: " + instructions : "",
    notice,
    "",
    "Equipo de HPJRM en línea",
    EMAIL_BRAND.location
  ].filter(Boolean);
  return { html, text: textLines.join("\n") };
}

export async function sendInstitutionalEmail(env, message) {
  if (!env.GMAIL_RELAY_URL || !env.GMAIL_RELAY_SECRET || env.EMAIL_FROM !== EMAIL_BRAND.reply) {
    throw new Error("GMAIL_RELAY_NOT_CONFIGURED");
  }
  if (!message?.to || !message?.subject || !message?.text || !message?.html) {
    throw new Error("EMAIL_MESSAGE_INCOMPLETE");
  }
  if (message.subject.length > 180 || message.text.length > 20000 || message.html.length > 50000) {
    throw new Error("EMAIL_MESSAGE_TOO_LARGE");
  }
  const endpoint = new URL(env.GMAIL_RELAY_URL);
  if (endpoint.protocol !== "https:") throw new Error("GMAIL_RELAY_URL_MUST_USE_HTTPS");
  const response = await fetch(endpoint.toString(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      secret: env.GMAIL_RELAY_SECRET,
      from: env.EMAIL_FROM,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html
    })
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.ok !== true) throw new Error("GMAIL_RELAY_DELIVERY_FAILED");
}

function familyPersonalDetails(payload) {
  const patient=payload?.patient||{},guardian=payload?.guardian||{},contact=payload?.contact||{};
  const relations={madre:"Madre",padre:"Padre",tutor:"Tutor legal",otro:"Otro familiar o responsable"};
  const rows=[
    {label:"Nombre del paciente",value:patient.full_name},
    {label:"Fecha de nacimiento",value:patient.birth_date},
    {label:"Dirección particular",value:patient.address},
    {label:"Municipio",value:patient.municipality},
    {label:"Adulto responsable",value:guardian.full_name},
    {label:"Vínculo",value:relations[guardian.relationship]||guardian.relationship},
    {label:"Correo de contacto",value:contact.email},
    {label:"Número de historia clínica",value:payload?.hc_number}
  ];
  return rows.filter(item=>String(item.value||"").trim()).map(item=>({...item,value:String(item.value).trim()}));
}
const FAMILY_ATTENDANCE_NOTICE="Para la atención presencial, el paciente debe acudir acompañado por un adulto familiar o tutor responsable. Lleve la tarjeta de menor o el carné de identidad, según corresponda.";

async function deliver(env, row) {
  const appointment=await env.DB.prepare(`SELECT a.id,a.status,a.appointment_date,a.reference_time,a.service_name_snapshot,
    a.instructions_snapshot,p.encrypted_payload FROM appointment_requests a JOIN appointment_private_data p ON p.appointment_id=a.id WHERE a.id=?`).bind(row.appointment_id).first();
  if (!appointment || (appointment.status!=="confirmed" && row.notification_type!=="cancelled")) {
    await env.DB.prepare("UPDATE notification_outbox SET status='cancelled' WHERE id=?").bind(row.id).run();
    return;
  }
  const payload=await decryptPrivatePayload(env,appointment.encrypted_payload);
  const reminder=row.notification_type==="reminder";
  const cancelled=row.notification_type==="cancelled";
  const rescheduled=row.notification_type==="rescheduled";
  const dateLabel=new Intl.DateTimeFormat("es-CU",{dateStyle:"long",timeZone:"UTC"}).format(new Date(appointment.appointment_date+"T12:00:00Z"));
  const time=appointment.reference_time||"08:00";
  const service=appointment.service_name_snapshot;
  const subject=cancelled?"Turno cancelado · HPJRM":rescheduled?"Turno reprogramado · HPJRM":reminder?"Recordatorio de turno · HPJRM":"Turno confirmado · HPJRM";
  const title=cancelled?"Su turno ha sido cancelado":rescheduled?"Su turno ha sido reprogramado":reminder?"Mañana tiene un turno en el HPJRM":"Su turno está confirmado";
  const intro=cancelled
    ?"Le informamos que el turno indicado a continuación ha sido cancelado. Si necesita una nueva fecha, consulte la agenda disponible en el Portal HPJRM en línea."
    :rescheduled
    ?"La reprogramación de su turno se ha registrado correctamente. Estos son los nuevos datos de la atención."
    :reminder
    ?"Le recordamos que mañana está prevista su atención en el Hospital Pediátrico Docente José Ramón Martínez Álvarez."
    :"Su solicitud de turno fue procesada correctamente. La atención quedó registrada con los siguientes datos.";
  const notice="La hora indicada es de referencia. Pueden producirse demoras por dificultades técnicas, materiales u organizativas. Conserve este mensaje y su código de seguimiento.";
  const details=[
    {label:"Servicio",value:service},
    {label:"Fecha",value:dateLabel},
    {label:"Hora de referencia",value:time}
  ];
  const rendered=renderInstitutionalEmail({
    preheader:subject+" | "+service+" | "+dateLabel,
    status:cancelled?"Turno cancelado":rescheduled?"Turno actualizado":reminder?"Recordatorio de atención":"Turno confirmado",
    title,
    intro,
    details:[...familyPersonalDetails(payload),...details],
    trackingCode:reminder?"":(payload.tracking_code||""),
    instructions:appointment.instructions_snapshot||"",
    notice:notice+"\n\n"+FAMILY_ATTENDANCE_NOTICE
  });
  if (row.channel==="email") {
    if (!payload.contact.email) throw new Error("EMAIL_RECIPIENT_MISSING");
    await sendInstitutionalEmail(env,{to:payload.contact.email,subject,text:rendered.text,html:rendered.html});
  } else {
    if (!env.TELEGRAM_BOT_TOKEN || !payload.contact.telegram_chat_id) throw new Error("TELEGRAM_NOT_CONFIGURED");
    const response=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({chat_id:payload.contact.telegram_chat_id,text:rendered.text,disable_web_page_preview:true})
    });
    const result=await response.json().catch(()=>null);
    if (!response.ok || !result?.ok) throw new Error("TELEGRAM_DELIVERY_FAILED");
  }
  await env.DB.prepare("UPDATE notification_outbox SET status='sent',sent_at=CURRENT_TIMESTAMP,attempt_count=attempt_count+1,last_error_code=NULL WHERE id=?").bind(row.id).run();
}
export async function processNotificationOutbox(env) {
  if (!env.DB) return;
  await env.DB.prepare("UPDATE notification_outbox SET status='queued' WHERE status='sending' AND scheduled_at<datetime('now','-10 minutes')").run();
  const due=await env.DB.prepare(`SELECT id,appointment_id,archive_request_id,notification_type,channel FROM notification_outbox
    WHERE status IN ('queued','failed') AND scheduled_at<=CURRENT_TIMESTAMP AND attempt_count<4
    ORDER BY scheduled_at LIMIT 30`).all();
  for (const row of due.results||[]) {
    const claim=await env.DB.prepare("UPDATE notification_outbox SET status='sending' WHERE id=? AND status IN ('queued','failed')").bind(row.id).run();
    if (claim.meta?.changes!==1) continue;
    try { if (row.archive_request_id) await deliverArchive(env,row); else await deliver(env,row); }
    catch (error) {
      await env.DB.prepare(`UPDATE notification_outbox SET status='failed',attempt_count=attempt_count+1,
        last_error_code=?,scheduled_at=datetime('now','+30 minutes') WHERE id=?`)
        .bind(String(error?.message||"DELIVERY_ERROR").slice(0,80),row.id).run();
    }
  }
}
export async function scheduleTomorrowReminders(env) {
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Havana",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const get=t=>parts.find(p=>p.type===t)?.value;
  const today=new Date(Date.UTC(Number(get("year")),Number(get("month"))-1,Number(get("day"))));
  today.setUTCDate(today.getUTCDate()+1);
  const tomorrow=today.toISOString().slice(0,10);
  const rows=await env.DB.prepare(`SELECT a.id,p.encrypted_payload FROM appointment_requests a
    JOIN appointment_private_data p ON p.appointment_id=a.id
    WHERE a.status='confirmed' AND a.appointment_date=?`).bind(tomorrow).all();
  for (const row of rows.results||[]) {
    const payload=await decryptPrivatePayload(env,row.encrypted_payload);
    await env.DB.prepare(`INSERT INTO notification_outbox
      (id,appointment_id,notification_type,channel,status,scheduled_at)
      VALUES(?,?,'reminder',?,'queued',CURRENT_TIMESTAMP)
      ON CONFLICT DO UPDATE SET
      status='queued',scheduled_at=CURRENT_TIMESTAMP,attempt_count=0,last_error_code=NULL
      WHERE notification_outbox.status IN ('cancelled','failed')`)
      .bind(crypto.randomUUID(),row.id,payload.contact.channel).run();
  }
}
async function sha256(value) {
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
}

async function hmacCode(secret, keyText) {
  if (!secret) throw new Error("TRACKING_SECRET_MISSING");
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(keyText)));
  return [...sig.slice(0,16)].map(b=>b.toString(16).padStart(2,"0")).join("").toUpperCase();
}
export async function createPrivateAppointment(request, env, ctx) {
  if (!(await publicBookingIsEnabled(env))) return new Response(JSON.stringify({error:"El servicio de reservas no está disponible en este momento."}),{status:503,headers:{"content-type":"application/json"}});
  const body=await request.json().catch(()=>null);
  if (!body || typeof body.service_id!=="string" || !/^[a-z0-9-]{2,40}$/.test(body.service_id) || !/^\d{4}-\d{2}-\d{2}$/.test(body.date||""))
    return new Response(JSON.stringify({error:"Solicitud incompleta o inválida."}),{status:400,headers:{"content-type":"application/json"}});
  const idem=request.headers.get("idempotency-key");
  if (!idem || !/^[a-zA-Z0-9_-]{16,100}$/.test(idem)) return new Response(JSON.stringify({error:"Falta una clave de solicitud válida."}),{status:400,headers:{"content-type":"application/json"}});
  const idemHash=await sha256(idem);
  const replay=await env.DB.prepare("SELECT id,appointment_date,service_name_snapshot,reference_time FROM appointment_requests WHERE idempotency_key=?").bind(idemHash).first();
  if (replay) return new Response(JSON.stringify({status:"confirmed",tracking_code:await hmacCode(env.TRACKING_SECRET,idem),appointment:{service:replay.service_name_snapshot,date:replay.appointment_date,reference_time:replay.reference_time},message:"Solicitud ya procesada."}),{headers:{"content-type":"application/json","cache-control":"no-store"}});
  const service=await env.DB.prepare("SELECT id,name,active,category,reference_time,schedule_mode,public_description,family_instructions,preparation_status FROM service_catalog WHERE id=?").bind(body.service_id).first();
  if (!service || !service.active) return new Response(JSON.stringify({error:"Este servicio aún no tiene agenda publicada."}),{status:409,headers:{"content-type":"application/json"}});
  if (service.id==="confeccion-hc" && body.no_existing_hc!==true) return new Response(JSON.stringify({error:"La confección de historia clínica solo puede solicitarse si el paciente no tiene una historia previa en el HPJRM."}),{status:400,headers:{"content-type":"application/json"}});
  const validation=validateFamilyPayload(body,service.category);
  if (validation) return new Response(JSON.stringify({error:validation}),{status:400,headers:{"content-type":"application/json"}});
  if (!env.PII_ENCRYPTION_KEY) return new Response(JSON.stringify({error:"El sistema de protección de datos aún no está configurado."}),{status:503,headers:{"content-type":"application/json"}});
  const channel=body.contact.channel;
  if (channel==="email" && (!env.GMAIL_RELAY_URL || !env.GMAIL_RELAY_SECRET || env.EMAIL_FROM !== "hpjrmenlinea@gmail.com")) return new Response(JSON.stringify({error:"El envío institucional de correo aún no está configurado."}),{status:503,headers:{"content-type":"application/json"}});
  if (channel==="telegram" && (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_BOT_USERNAME)) return new Response(JSON.stringify({error:"Telegram aún no está configurado."}),{status:503,headers:{"content-type":"application/json"}});
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Havana",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const todayDate=new Date(today+"T12:00:00Z");
  const maxDate=new Date(todayDate); maxDate.setUTCMonth(maxDate.getUTCMonth()+6); maxDate.setUTCDate(maxDate.getUTCDate()-1);
  if (body.date<today || body.date>maxDate.toISOString().slice(0,10)) return new Response(JSON.stringify({error:"Seleccione una fecha dentro de los próximos seis meses."}),{status:400,headers:{"content-type":"application/json"}});
  const date=new Date(body.date+"T12:00:00Z");
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0,10)!==body.date) return new Response(JSON.stringify({error:"Fecha inválida."}),{status:400,headers:{"content-type":"application/json"}});
  const weekday=date.getUTCDay()===0?7:date.getUTCDay();
  const rule=await env.DB.prepare(`SELECT capacity FROM service_schedule_rules WHERE service_id=? AND weekday=? AND enabled=1
    AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?) ORDER BY starts_on DESC LIMIT 1`).bind(service.id,weekday,body.date,body.date).first();
  const validSlots=service.id==="confeccion-hc"?["10:00"]:Array.from({length:6},(_,n)=>{const minutes=600+n*10;return String(Math.floor(minutes/60)).padStart(2,"0")+":"+String(minutes%60).padStart(2,"0");});
  const slotStart=service.schedule_mode==="fixed_slots"?(body.slot_start||""):null;
  if (service.schedule_mode==="fixed_slots" && !validSlots.includes(slotStart)) return new Response(JSON.stringify({error:"Seleccione uno de los horarios disponibles de Archivo."}),{status:400,headers:{"content-type":"application/json"}});
  if (service.schedule_mode!=="fixed_slots" && body.slot_start) return new Response(JSON.stringify({error:"Este servicio no utiliza horarios individuales."}),{status:400,headers:{"content-type":"application/json"}});
  if (!rule) return new Response(JSON.stringify({error:"No existe agenda publicada para esa fecha."}),{status:409,headers:{"content-type":"application/json"}});
  const closure=await env.DB.prepare("SELECT 1 AS closed FROM service_closures WHERE service_id=? AND closed_date=?").bind(service.id,body.date).first();
  if (closure) return new Response(JSON.stringify({error:"El servicio no atenderá en la fecha seleccionada."}),{status:409,headers:{"content-type":"application/json"}});
  let chatId=null;
  if (channel==="telegram") {
    const token=body.contact.telegram_link_code||"";
    if (!/^[A-Fa-f0-9-]{32,36}$/.test(token)) return new Response(JSON.stringify({error:"Vincule primero su cuenta de Telegram."}),{status:400,headers:{"content-type":"application/json"}});
    const tokenHash=await sha256(token);
    const linked=await env.DB.prepare("SELECT chat_id FROM telegram_link_tokens WHERE token_hash=? AND chat_id IS NOT NULL AND consumed_at IS NULL AND expires_at>CURRENT_TIMESTAMP").bind(tokenHash).first();
    if (!linked?.chat_id) return new Response(JSON.stringify({error:"Telegram todavía no está vinculado o el enlace expiró."}),{status:409,headers:{"content-type":"application/json"}});
    chatId=linked.chat_id;
  }
  const id=crypto.randomUUID(), tracking=await hmacCode(env.TRACKING_SECRET,idem), codeHash=await sha256(tracking);
  const appointmentTime=slotStart||service.reference_time;
  const inserted=await env.DB.prepare(`INSERT INTO appointment_requests
    (id,service_id,appointment_date,reference_time,slot_start,status,tracking_code_hash,idempotency_key,
     service_name_snapshot,instructions_snapshot,preparation_status_snapshot)
    SELECT ?,?,?,?,?, 'confirmed',?,?,?,?,?
    WHERE (SELECT COUNT(*) FROM appointment_requests WHERE service_id=? AND appointment_date=? AND status='confirmed') < ?
      AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM appointment_requests WHERE service_id=? AND appointment_date=? AND slot_start=? AND status='confirmed'))
      AND NOT EXISTS (SELECT 1 FROM appointment_requests WHERE idempotency_key=?)`)
    .bind(id,service.id,body.date,appointmentTime,slotStart,codeHash,idemHash,service.name,
      service.family_instructions||service.public_description||"",service.preparation_status,
      service.id,body.date,service.id==="confeccion-hc"?1:rule.capacity,slotStart,service.id,body.date,slotStart,idemHash).run().catch(()=>({success:false,meta:{changes:0}}));
  if (!inserted.success || inserted.meta?.changes!==1) return new Response(JSON.stringify({error:"El cupo ya no está disponible. Actualice la agenda."}),{status:409,headers:{"content-type":"application/json"}});
  try {
    await saveAppointmentPrivateData(env,id,body,chatId,tracking);
    await recordHcCatalog(env,body.hc_number,"appointment",id);
    await env.DB.prepare("INSERT INTO access_audit(id,actor_type,actor_ref_hash,action,resource_type,resource_id,outcome) VALUES(?,'family',?,'appointment_created','appointment',?,'success')")
      .bind(crypto.randomUUID(),codeHash,id).run();
    if (channel==="telegram") {
      await env.DB.prepare("UPDATE telegram_link_tokens SET consumed_at=CURRENT_TIMESTAMP WHERE token_hash=?").bind(await sha256(body.contact.telegram_link_code)).run();
    }
    if (ctx?.waitUntil) ctx.waitUntil(processNotificationOutbox(env));
    else await processNotificationOutbox(env);
  } catch (error) {
    await env.DB.prepare("UPDATE appointment_requests SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(id).run();
    return new Response(JSON.stringify({error:"No se pudo proteger o registrar la solicitud. No se ha conservado el turno; inténtelo más tarde."}),{status:503,headers:{"content-type":"application/json"}});
  }
  return new Response(JSON.stringify({status:"confirmed",tracking_code:tracking,notification_channel:channel,
    appointment:{service:service.name,date:body.date,reference_time:appointmentTime,slot_start:slotStart,
      instructions:service.family_instructions||service.public_description||"",preparation_status:service.preparation_status},
    message:"Turno confirmado automáticamente. Conserve su código de seguimiento."}),
    {status:201,headers:{"content-type":"application/json","cache-control":"no-store"}});
}
export async function createArchiveSummary(request, env, ctx) {
  if (!(await publicBookingIsEnabled(env))) return new Response(JSON.stringify({error:"El servicio no está disponible en este momento."}),{status:503,headers:{"content-type":"application/json"}});
  const body=await request.json().catch(()=>null);
  const idem=request.headers.get("idempotency-key");
  if (!body || !idem || !/^[a-zA-Z0-9_-]{16,100}$/.test(idem)) return new Response(JSON.stringify({error:"Solicitud incompleta o inválida."}),{status:400,headers:{"content-type":"application/json"}});
  const validation=validateFamilyPayload(body,"archivo");
  if (validation) return new Response(JSON.stringify({error:validation}),{status:400,headers:{"content-type":"application/json"}});
  if (!env.PII_ENCRYPTION_KEY) return new Response(JSON.stringify({error:"El sistema de protección de datos aún no está configurado."}),{status:503,headers:{"content-type":"application/json"}});
  const channel=body.contact.channel;
  if (channel==="email" && (!env.GMAIL_RELAY_URL || !env.GMAIL_RELAY_SECRET || env.EMAIL_FROM !== "hpjrmenlinea@gmail.com")) return new Response(JSON.stringify({error:"El envío institucional de correo aún no está configurado."}),{status:503,headers:{"content-type":"application/json"}});
  if (channel==="telegram" && (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_BOT_USERNAME)) return new Response(JSON.stringify({error:"Telegram aún no está configurado."}),{status:503,headers:{"content-type":"application/json"}});
  const idemHash=await sha256(idem);
  const prior=await env.DB.prepare("SELECT id FROM archive_requests WHERE idempotency_key=?").bind(idemHash).first();
  if (prior) return new Response(JSON.stringify({status:"pending_review",tracking_code:await hmacCode(env.TRACKING_SECRET,idem),message:"Solicitud ya recibida."}),{headers:{"content-type":"application/json","cache-control":"no-store"}});
  let chatId=null;
  if (channel==="telegram") {
    const token=body.contact.telegram_link_code||"";
    const hash=await sha256(token);
    const linked=await env.DB.prepare("SELECT chat_id FROM telegram_link_tokens WHERE token_hash=? AND chat_id IS NOT NULL AND consumed_at IS NULL AND expires_at>CURRENT_TIMESTAMP").bind(hash).first();
    if (!linked?.chat_id) return new Response(JSON.stringify({error:"Vincule primero su cuenta de Telegram."}),{status:409,headers:{"content-type":"application/json"}});
    chatId=linked.chat_id;
  }
  const localParts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Havana",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const part=t=>localParts.find(p=>p.type===t)?.value;
  const localDate=part("year")+"-"+part("month")+"-"+part("day");
  const id=crypto.randomUUID(),tracking=await hmacCode(env.TRACKING_SECRET,idem),trackingHash=await sha256(tracking);
  const payload={patient:{full_name:body.patient.full_name.trim(),birth_date:body.patient.birth_date,address:body.patient.address.trim(),municipality:body.patient.municipality},guardian:{full_name:body.guardian.full_name.trim(),relationship:body.guardian.relationship},contact:{channel,email:channel==="email"?body.contact.email.trim():null,telegram_chat_id:chatId},hc_number:body.hc_number||null,tracking_code:tracking};
  const encrypted=await encryptPrivatePayload(env,payload);
  const inserted=await env.DB.prepare(`INSERT INTO archive_requests(id,request_type,status,tracking_code_hash,idempotency_key,encrypted_payload,requested_local_date)
    VALUES(?,'summary_hc','pending_review',?,?,?,?)`).bind(id,trackingHash,idemHash,encrypted,localDate).run().catch(()=>null);
  if(!inserted?.success) return new Response(JSON.stringify({error:"El cupo diario para solicitudes de resumen de historia clínica ya está ocupado."}),{status:429,headers:{"content-type":"application/json"}});
  try { await recordHcCatalog(env,body.hc_number,"archive_summary",id); }
  catch { await env.DB.prepare("DELETE FROM archive_requests WHERE id=?").bind(id).run(); return new Response(JSON.stringify({error:"No se pudo actualizar el catálogo protegido de historias clínicas. Inténtelo más tarde."}),{status:503,headers:{"content-type":"application/json"}}); }
  if (channel==="telegram") await env.DB.prepare("UPDATE telegram_link_tokens SET consumed_at=CURRENT_TIMESTAMP WHERE token_hash=?").bind(await sha256(body.contact.telegram_link_code)).run();
  await env.DB.prepare(`INSERT INTO notification_outbox(id,archive_request_id,notification_type,channel,status,scheduled_at)
    VALUES(?,?,'confirmation',?,'queued',CURRENT_TIMESTAMP)`).bind(crypto.randomUUID(),id,channel).run();
  const internalNotice=renderInstitutionalEmail({
    preheader:"Nueva solicitud de resumen de historia clínica.",
    status:"Nueva solicitud recibida",
    title:"Solicitud de Archivo pendiente de revisión",
    intro:"Una familia registró una solicitud de resumen de historia clínica desde el portal.",
    details:[{label:"Identificador interno",value:id},{label:"Código de seguimiento",value:tracking}],
    notice:"La solicitud requiere comprobación de disponibilidad por el Departamento de Archivo. El plazo de 15 días hábiles comienza tras la aceptación del trámite."
  });
  try { await sendInstitutionalEmail(env,{to:env.EMAIL_FROM,subject:"Nueva solicitud de Archivo · HPJRM",text:internalNotice.text,html:internalNotice.html}); } catch {}
  await env.DB.prepare("INSERT INTO access_audit(id,actor_type,actor_ref_hash,action,resource_type,resource_id,outcome) VALUES(?,'family',?,'archive_summary_requested','archive_request',?,'success')")
    .bind(crypto.randomUUID(),trackingHash,id).run();
  if (ctx?.waitUntil) ctx.waitUntil(processNotificationOutbox(env)); else await processNotificationOutbox(env);
  return new Response(JSON.stringify({status:"pending_review",tracking_code:tracking,message:"Solicitud recibida. Archivo debe comprobar la disponibilidad de la historia clínica; esta comunicación no constituye aprobación."}),{status:201,headers:{"content-type":"application/json","cache-control":"no-store"}});
}
async function deliverArchive(env,row) {
  const req=await env.DB.prepare("SELECT id,status,encrypted_payload FROM archive_requests WHERE id=?").bind(row.archive_request_id).first();
  if (!req || req.status==="cancelled") {
    await env.DB.prepare("UPDATE notification_outbox SET status='cancelled' WHERE id=?").bind(row.id).run();
    return;
  }
  const payload=await decryptPrivatePayload(env,req.encrypted_payload);
  const subject="Solicitud recibida · Archivo HPJRM";
  const title="Recibimos su solicitud de Archivo";
  const intro="La solicitud de resumen de historia clínica fue registrada y está pendiente de revisión por el Departamento de Archivo del hospital.";
  const notice="Esta confirmación no significa que la historia clínica esté disponible ni que la solicitud haya sido aprobada. El plazo de 15 días hábiles comenzará únicamente después de que Archivo compruebe la disponibilidad de la historia y confirme la aceptación del trámite.";
  const rendered=renderInstitutionalEmail({
    preheader:"Su solicitud de resumen de historia clínica fue recibida.",
    status:"Solicitud recibida · Pendiente de revisión",
    title,
    intro,
    details:[...familyPersonalDetails(payload),{label:"Trámite",value:"Resumen de historia clínica"},{label:"Estado",value:"Pendiente de revisión por Archivo"}],
    trackingCode:payload.tracking_code||"",
    notice:notice+"\n\n"+FAMILY_ATTENDANCE_NOTICE
  });
  if (row.channel==="email") {
    if (!payload.contact.email) throw new Error("EMAIL_RECIPIENT_MISSING");
    await sendInstitutionalEmail(env,{to:payload.contact.email,subject,text:rendered.text,html:rendered.html});
  } else {
    if (!env.TELEGRAM_BOT_TOKEN || !payload.contact.telegram_chat_id) throw new Error("TELEGRAM_NOT_CONFIGURED");
    const response=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({chat_id:payload.contact.telegram_chat_id,text:rendered.text,disable_web_page_preview:true})
    });
    const result=await response.json().catch(()=>null);
    if (!response.ok || !result?.ok) throw new Error("TELEGRAM_DELIVERY_FAILED");
  }
  await env.DB.prepare("UPDATE notification_outbox SET status='sent',sent_at=CURRENT_TIMESTAMP,attempt_count=attempt_count+1,last_error_code=NULL WHERE id=?").bind(row.id).run();
}
export async function manageAppointment(request,env,code,action,ctx) {
  if (!/^[A-F0-9]{32}$/.test(code)) return new Response(JSON.stringify({error:"Código inválido."}),{status:400,headers:{"content-type":"application/json"}});
  const body=await request.json().catch(()=>null);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body?.birth_date||"")) return new Response(JSON.stringify({error:"Indique la fecha de nacimiento para verificar la solicitud."}),{status:400,headers:{"content-type":"application/json"}});
  const hash=await sha256(code);
  const row=await env.DB.prepare(`SELECT a.id,a.service_id,a.appointment_date,a.status,a.slot_start,p.encrypted_payload
    FROM appointment_requests a JOIN appointment_private_data p ON p.appointment_id=a.id WHERE a.tracking_code_hash=?`).bind(hash).first();
  if (!row) return new Response(JSON.stringify({error:"No se encontró la solicitud."}),{status:404,headers:{"content-type":"application/json"}});
  const payload=await decryptPrivatePayload(env,row.encrypted_payload);
  if (payload.patient.birth_date!==body.birth_date) return new Response(JSON.stringify({error:"No se pudo verificar la identidad con los datos aportados."}),{status:403,headers:{"content-type":"application/json"}});
  if (row.status!=="confirmed") return new Response(JSON.stringify({error:"Este turno ya no está activo."}),{status:409,headers:{"content-type":"application/json"}});
  if (action==="cancel") {
    await env.DB.batch([
      env.DB.prepare("UPDATE appointment_requests SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='confirmed'").bind(row.id),
      env.DB.prepare("UPDATE notification_outbox SET status='cancelled' WHERE appointment_id=? AND notification_type='reminder' AND status IN ('queued','failed')").bind(row.id),
      env.DB.prepare("INSERT INTO notification_outbox(id,appointment_id,notification_type,channel,status) VALUES(?,?,'cancelled',?,'queued') ON CONFLICT DO UPDATE SET status='queued',scheduled_at=CURRENT_TIMESTAMP,attempt_count=0").bind(crypto.randomUUID(),row.id,payload.contact.channel),
      env.DB.prepare("INSERT INTO access_audit(id,actor_type,actor_ref_hash,action,resource_type,resource_id,outcome) VALUES(?,'family',?,'appointment_cancelled','appointment',?,'success')").bind(crypto.randomUUID(),hash,row.id)
    ]);
    if (ctx?.waitUntil) ctx.waitUntil(processNotificationOutbox(env));
    return new Response(JSON.stringify({status:"cancelled",message:"El turno fue cancelado."}),{headers:{"content-type":"application/json"}});
  }
  if (action==="reschedule") {
    const next=body.date;
    const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Havana",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
    const maxDate=new Date(today+"T12:00:00Z");maxDate.setUTCMonth(maxDate.getUTCMonth()+6);maxDate.setUTCDate(maxDate.getUTCDate()-1);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next||"") || next<=today || next>maxDate.toISOString().slice(0,10)) return new Response(JSON.stringify({error:"Seleccione una fecha futura dentro de los próximos seis meses."}),{status:400,headers:{"content-type":"application/json"}});
    const service=await env.DB.prepare("SELECT reference_time,schedule_mode FROM service_catalog WHERE id=? AND active=1").bind(row.service_id).first();
    const date=new Date(next+"T12:00:00Z"); const weekday=date.getUTCDay()===0?7:date.getUTCDay();
    const validSlots=service.id==="confeccion-hc"?["10:00"]:Array.from({length:6},(_,n)=>{const minutes=600+n*10;return String(Math.floor(minutes/60)).padStart(2,"0")+":"+String(minutes%60).padStart(2,"0");});
    const nextSlot=service?.schedule_mode==="fixed_slots"?(body.slot_start||""):null;
    if(service?.schedule_mode==="fixed_slots"&&!validSlots.includes(nextSlot)) return new Response(JSON.stringify({error:"Seleccione un horario válido de Archivo."}),{status:400,headers:{"content-type":"application/json"}});
    const rule=await env.DB.prepare("SELECT capacity FROM service_schedule_rules WHERE service_id=? AND weekday=? AND enabled=1 AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?) ORDER BY starts_on DESC LIMIT 1").bind(row.service_id,weekday,next,next).first();
    const closure=await env.DB.prepare("SELECT 1 FROM service_closures WHERE service_id=? AND closed_date=?").bind(row.service_id,next).first();
    if(!service||!rule||closure) return new Response(JSON.stringify({error:"No existe disponibilidad publicada para esa fecha."}),{status:409,headers:{"content-type":"application/json"}});
    const nextTime=nextSlot||service.reference_time;
    const update=await env.DB.prepare(`UPDATE appointment_requests SET appointment_date=?,reference_time=?,slot_start=?,updated_at=CURRENT_TIMESTAMP
      WHERE id=? AND status='confirmed' AND (SELECT COUNT(*) FROM appointment_requests
      WHERE service_id=? AND appointment_date=? AND status='confirmed' AND id<>?) < ?
      AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM appointment_requests WHERE service_id=? AND appointment_date=? AND slot_start=? AND status='confirmed' AND id<>?))`)
      .bind(next,nextTime,nextSlot,row.id,row.service_id,next,row.id,rule.capacity,nextSlot,row.service_id,next,nextSlot,row.id).run().catch(()=>({success:false,meta:{changes:0}}));
    if(!update.success||update.meta?.changes!==1) return new Response(JSON.stringify({error:"El cupo ya no está disponible. Actualice la agenda."}),{status:409,headers:{"content-type":"application/json"}});
    await env.DB.batch([
      env.DB.prepare("INSERT INTO notification_outbox(id,appointment_id,notification_type,channel,status) VALUES(?,?,'rescheduled',?,'queued') ON CONFLICT DO UPDATE SET status='queued',scheduled_at=CURRENT_TIMESTAMP,attempt_count=0").bind(crypto.randomUUID(),row.id,payload.contact.channel),
      env.DB.prepare("UPDATE notification_outbox SET status='cancelled' WHERE appointment_id=? AND notification_type='reminder' AND status IN ('queued','failed')").bind(row.id),
      env.DB.prepare("INSERT INTO access_audit(id,actor_type,actor_ref_hash,action,resource_type,resource_id,outcome) VALUES(?,'family',?,'appointment_rescheduled','appointment',?,'success')").bind(crypto.randomUUID(),hash,row.id)
    ]);
    if (ctx?.waitUntil) ctx.waitUntil(processNotificationOutbox(env));
    return new Response(JSON.stringify({status:"confirmed",date:next,message:"Turno reprogramado. Se enviará una nueva confirmación por el canal elegido."}),{headers:{"content-type":"application/json"}});
  }
  return new Response(JSON.stringify({error:"Acción no válida."}),{status:400,headers:{"content-type":"application/json"}});
}

const SUPPORT_TYPES = new Set(["information","complaint","suggestion","recognition","incident","contact","satisfaction"]);
const SUPPORT_TYPE_LABELS={information:"Información sobre trámites",complaint:"Queja o reclamación",suggestion:"Sugerencia",recognition:"Reconocimiento o agradecimiento",incident:"Reporte de dificultad",contact:"Solicitud de contacto institucional",satisfaction:"Encuesta de satisfacción"};
function renderSupportInternalEmail(payload,id,tracking){
 const anonymous=payload.type==="satisfaction";
 return renderInstitutionalEmail({
  preheader:anonymous?"Nueva encuesta anónima.":"Nueva comunicación de una familia.",
  status:anonymous?"Encuesta anónima recibida":"Nueva solicitud",
  title:anonymous?"Nueva respuesta anónima de satisfacción":"Nueva comunicación en Soporte",
  intro:anonymous?"El portal recibió una respuesta voluntaria y anónima sobre la atención y las instalaciones.":"El portal recibió una nueva comunicación que requiere revisión institucional.",
  details:[{label:"Tipo de solicitud",value:SUPPORT_TYPE_LABELS[payload.type]||payload.type},{label:"Identificador interno",value:id},{label:"Código de seguimiento",value:anonymous?"No se emite para encuestas anónimas":tracking}],
  notice:anonymous
   ?"Valoración de la atención: "+payload.rating_attention+"/5. Valoración de las instalaciones y condiciones: "+payload.rating_conditions+"/5. Comentarios: "+(payload.message||"Sin comentarios.")
   :"Consulte la solicitud en el registro institucional protegido. Los datos personales no se incluyen en este aviso."+
    (payload.attachments?.length?" Archivos adjuntos recibidos: "+payload.attachments.map(file=>file.name).join(", ")+".":"")+
    (payload.type==="recognition"?" Autorización de difusión institucional: "+(payload.publication_consent?"Sí.":"No."):"")
 });
}
function cubaSupportDeadline(value) {
 const source=new Date(value.endsWith('Z')?value:value.replace(' ','T')+'Z');
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Havana',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(source);
 const get=t=>Number(parts.find(p=>p.type===t)?.value);
 const normalized=new Date(Date.UTC(get('year'),get('month')-1,get('day')+1));
 const target={year:normalized.getUTCFullYear(),month:normalized.getUTCMonth()+1,day:normalized.getUTCDate()};
 let guess=Date.UTC(target.year,target.month-1,target.day,8);
 for(let i=0;i<3;i++){
  const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Havana',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(guess));
  const v=t=>Number(p.find(x=>x.type===t)?.value);
  guess+=Date.UTC(target.year,target.month-1,target.day,8)-Date.UTC(v('year'),v('month')-1,v('day'),v('hour'),v('minute'),v('second'));
 }
 return new Date(guess).toISOString().replace('T',' ').slice(0,19);
}
async function deliverSupportInternalEmail(env,payload,id,tracking){
 const mail=renderSupportInternalEmail(payload,id,tracking);
 await sendInstitutionalEmail(env,{to:EMAIL_BRAND.reply,subject:payload.type==="satisfaction"?"Encuesta anónima · Soporte HPJRM":"Nueva comunicación · Soporte HPJRM",text:mail.text,html:mail.html});
}
export async function createSupportRequest(request, env) {
  if (!env.DB || !env.PII_ENCRYPTION_KEY || !env.TRACKING_SECRET) {
    return new Response(JSON.stringify({error:"El servicio no está disponible en este momento."}),{status:503,headers:{"content-type":"application/json"}});
  }
  const body=await request.json().catch(()=>null);
  const idem=request.headers.get("idempotency-key")||"";
  const anonymousSurvey=body?.type==="satisfaction";
  const validRating=value=>Number.isInteger(value)&&value>=1&&value<=5;
  const validIdentity=anonymousSurvey
    ? validRating(body?.rating_attention)&&validRating(body?.rating_conditions)
    : Boolean(body?.full_name?.trim())&&body.full_name.trim().length<=160&&EMAIL_RE.test(body.email||"")&&body.consent===true;
  const validMessage=typeof body?.message==="string"&&body.message.trim().length<=3000&&
    (anonymousSurvey||body.message.trim().length>=8);
  const attachments=Array.isArray(body?.attachments)?body.attachments:[];
  const allowedAttachmentTypes=new Set(["image/jpeg","image/png","application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document"]);
  const validAttachments=body?.type==="recognition"
    ? attachments.length<=2&&attachments.every(file=>file&&typeof file.name==="string"&&file.name.length<=180&&
        allowedAttachmentTypes.has(file.type)&&typeof file.data==="string"&&
        file.data.startsWith("data:"+file.type+";base64,")&&file.data.length<=420000)&&
      attachments.reduce((sum,file)=>sum+file.data.length,0)<=840000
    : attachments.length===0;
  if (!body || !SUPPORT_TYPES.has(body.type) || !validIdentity || !validMessage || !validAttachments ||
      !/^[a-zA-Z0-9_-]{16,100}$/.test(idem)) {
    return new Response(JSON.stringify({error:anonymousSurvey?"Seleccione una valoración para ambos aspectos e inténtelo nuevamente.":"Revise los datos y autorice el uso de la información para tramitar la solicitud."}),{status:400,headers:{"content-type":"application/json"}});
  }
  const idemHash=await sha256(idem);
  const prior=await env.DB.prepare("SELECT id,email_status,encrypted_payload FROM support_requests WHERE idempotency_key=?").bind(idemHash).first();
  const tracking=await hmacCode(env.TRACKING_SECRET,idem);
  if (prior) {
    if(prior.email_status!=="sent"){
      try {
        const previousPayload=await decryptPrivatePayload(env,prior.encrypted_payload);
        await deliverSupportInternalEmail(env,previousPayload,prior.id,previousPayload.tracking_code||tracking);
        await env.DB.prepare("UPDATE support_requests SET email_status='sent' WHERE id=?").bind(prior.id).run();
      } catch {
        await env.DB.prepare("UPDATE support_requests SET email_status='failed' WHERE id=?").bind(prior.id).run();
        return new Response(JSON.stringify({error:"La comunicación quedó registrada, pero no se pudo enviar el aviso al hospital. Vuelva a intentarlo; no necesita crear otra solicitud."}),{status:503,headers:{"content-type":"application/json","cache-control":"no-store"}});
      }
    }
    return new Response(JSON.stringify({status:"received",message:"La solicitud está registrada y el aviso institucional fue enviado.",...(anonymousSurvey?{}:{tracking_code:tracking})}),{headers:{"content-type":"application/json","cache-control":"no-store"}});
  }
  const id=crypto.randomUUID(),trackingHash=await sha256(tracking);
  const payload={
    full_name:anonymousSurvey?"":body.full_name.trim(),
    email:anonymousSurvey?"":body.email.trim(),
    message:body.message.trim(),
    type:body.type,
    rating:Number.isInteger(body.rating)?Math.max(1,Math.min(5,body.rating)):null,
    rating_attention:anonymousSurvey?body.rating_attention:null,
    rating_conditions:anonymousSurvey?body.rating_conditions:null,
    attachments:body.type==="recognition"?attachments.map(file=>({name:file.name,type:file.type,data:file.data})):[],
    publication_consent:body.type==="recognition"&&body.publication_consent===true,
    tracking_code:tracking
  };
  const encrypted=await encryptPrivatePayload(env,payload);
  const dueAt=cubaSupportDeadline(new Date().toISOString());
  const inserted=await env.DB.prepare("INSERT INTO support_requests(id,request_type,status,tracking_code_hash,idempotency_key,encrypted_payload,due_at) VALUES(?,?,'received',?,?,?,?)")
    .bind(id,body.type,trackingHash,idemHash,encrypted,dueAt).run().catch(()=>null);
  if (!inserted?.success) return new Response(JSON.stringify({error:"No se pudo registrar la solicitud. Inténtelo nuevamente."}),{status:503,headers:{"content-type":"application/json"}});
  try {
    await deliverSupportInternalEmail(env,payload,id,tracking);
    await env.DB.prepare("UPDATE support_requests SET email_status='sent' WHERE id=?").bind(id).run();
  } catch {
    await env.DB.prepare("UPDATE support_requests SET email_status='failed' WHERE id=?").bind(id).run();
    return new Response(JSON.stringify({error:"La comunicación quedó registrada, pero no se pudo enviar el aviso al hospital. Vuelva a intentarlo; no necesita crear otra solicitud."}),{status:503,headers:{"content-type":"application/json","cache-control":"no-store"}});
  }
  if (!anonymousSurvey) {
    const familyMail=renderInstitutionalEmail({
      preheader:"Su comunicación fue recibida por el HPJRM.",
      status:"Solicitud recibida",
      title:"Recibimos su comunicación",
      intro:"Su comunicación fue registrada en el canal de Soporte y retroalimentación del hospital.",
      details:[{label:"Nombre y apellidos",value:payload.full_name},{label:"Correo electrónico",value:payload.email},{label:"Tipo de solicitud",value:SUPPORT_TYPE_LABELS[body.type]}],
      trackingCode:tracking,
      notice:"Conserve el código de seguimiento. La recepción de esta comunicación no sustituye los canales de urgencia médica. "+FAMILY_ATTENDANCE_NOTICE
    });
    try { await sendInstitutionalEmail(env,{to:payload.email,subject:"Solicitud recibida · Soporte HPJRM",text:familyMail.text,html:familyMail.html}); }
    catch { /* La notificación institucional ya fue entregada; no invalidar el registro si falla el acuse a la familia. */ }
  }
  await env.DB.prepare("INSERT INTO access_audit(id,actor_type,actor_ref_hash,action,resource_type,resource_id,outcome) VALUES(?,'family',?,'support_request_created','support_request',?,'success')")
    .bind(crypto.randomUUID(),trackingHash,id).run();
  return new Response(JSON.stringify({
    status:"received",
    ...(anonymousSurvey?{}:{tracking_code:tracking}),
    message:anonymousSurvey
      ?"Su encuesta anónima fue recibida. Gracias por contribuir a mejorar nuestros servicios."
      :"Su comunicación fue registrada. Recibirá un correo automático de confirmación. Conserve el código para consultar su estado."
  }),{status:201,headers:{"content-type":"application/json","cache-control":"no-store"}});
}
export async function processSupportEmailRetries(env) {
 if(!env.DB||!env.PII_ENCRYPTION_KEY||!env.TRACKING_SECRET)return;
 const rows=await env.DB.prepare("SELECT id,encrypted_payload FROM support_requests WHERE email_status IN ('pending','failed') AND requested_at>=datetime('now','-48 hours') ORDER BY requested_at ASC LIMIT 20").all();
 for(const row of rows.results||[]){
  try{
   const payload=await decryptPrivatePayload(env,row.encrypted_payload);
   const tracking=payload.tracking_code||"";
   await deliverSupportInternalEmail(env,payload,row.id,tracking);
   await env.DB.prepare("UPDATE support_requests SET email_status='sent' WHERE id=? AND email_status IN ('pending','failed')").bind(row.id).run();
  }catch{
   await env.DB.prepare("UPDATE support_requests SET email_status='failed' WHERE id=?").bind(row.id).run();
  }
 }
}

export async function lookupSupportRequest(db,code) {
  if (!/^[A-F0-9]{32}$/.test(code)) return null;
  const hash=await sha256(code);
  const row=await db.prepare("SELECT s.request_type,s.status,s.requested_at,s.due_at,r.decision,r.response_text,r.responded_at FROM support_requests s LEFT JOIN support_resolutions r ON r.support_request_id=s.id WHERE s.tracking_code_hash=?").bind(hash).first();
  if (!row) return null;
  const labels={received:"Recibida",under_review:"Estamos trabajando",answered:"Respuesta institucional emitida",closed:"Cerrada"};
  const decisions={family_right:"Lo sentimos, usted tiene la razón.",not_family_right:"Lo sentimos, usted no tiene la razón."};
  return {status:row.status,status_label:labels[row.status]||row.status,type:row.request_type,received_at:row.requested_at,due_at:row.due_at||cubaSupportDeadline(row.requested_at),decision:row.decision?decisions[row.decision]:null,response:row.response_text||null,responded_at:row.responded_at||null,
    note:row.request_type==="complaint"?"La reclamación fue recibida por el canal de Soporte. El plazo institucional vence a las 8:00 a. m. del día siguiente a su recepción.":"La comunicación fue recibida por el canal de Soporte y retroalimentación."};
}

export async function lookupFamilyRequest(db,code) {
  const hash=await sha256(code);
  const row=await db.prepare("SELECT status,request_type,requested_at,approved_at,due_date,decision_note_public FROM archive_requests WHERE tracking_code_hash=?").bind(hash).first();
  if(!row) return null;
  return {status:row.status,request_type:row.request_type,received_at:row.requested_at,approved_at:row.approved_at,due_date:row.due_date,decision:row.decision_note_public||null,note:row.status==="pending_review"?"Solicitud recibida; pendiente de revisión por Archivo. El plazo de 15 días hábiles aún no ha comenzado.":"Consulta administrativa. No contiene documentos clínicos."};
}
