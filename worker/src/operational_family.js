import { getRescheduleOfferByToken, recordFamilyRescheduleDecision } from "./operational_offer_store.js";
import { processNotificationOutbox } from "./family.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store, private",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff"
  }
});

export async function familyRescheduleOffer(request, env, ctx, token, method) {
  if (!env.DB) return json({ error: "El servicio no está disponible." }, 503);
  if (typeof token !== "string" || token.length < 32 || token.length > 200 ||
      !/^[A-Za-z0-9_-]+$/.test(token)) return json({ error: "Enlace inválido." }, 400);

  if (method === "GET") {
    const offer = await getRescheduleOfferByToken(env.DB, token);
    if (!offer) return json({ error: "No se encontró esta propuesta o el enlace ya no es válido." }, 404);
    if (offer.status === "offered" && Date.parse(offer.expires_at) <= Date.now()) {
      return json({ status: "expired", message: "El plazo para responder esta propuesta ha vencido." }, 410);
    }
    return json({
      status: offer.status,
      service: offer.service_name_snapshot,
      previous: { date: offer.previous_date, time: offer.previous_time },
      proposed: { date: offer.proposed_date, time: offer.proposed_time },
      expires_at: offer.expires_at,
      can_respond: offer.status === "offered",
      message: offer.status === "offered"
        ? "Revise la nueva fecha y elija aceptar o rechazar. La cita solo cambiará después de su aceptación."
        : offer.status === "accepted"
          ? "La propuesta fue aceptada y el turno quedó actualizado."
          : offer.status === "cancelled"
            ? "El turno fue cancelado a solicitud de la familia."
            : offer.status === "rejected"
              ? "La propuesta fue rechazada."
              : "Esta propuesta ya no admite respuestas."
    });
  }

  if (method !== "POST") return json({ error: "Método no permitido." }, 405);
  const body = await request.json().catch(() => null);
  if (!body || !["accepted", "cancelled"].includes(body.decision)) {
    return json({ error: "Seleccione aceptar la nueva fecha o cancelar el turno." }, 400);
  }

  try {
    const result = await recordFamilyRescheduleDecision(env.DB, env, token, body.decision);
    if (result.appointment_changed && ctx?.waitUntil) {
      ctx.waitUntil(processNotificationOutbox(env));
    }
    return json({
      status: result.status,
      appointment_changed: result.appointment_changed,
      appointment: result.appointment || null,
      idempotent: result.idempotent,
      message: result.status === "accepted"
        ? "La propuesta fue aceptada. El turno quedó actualizado."
        : result.status === "cancelled"
          ? "El turno fue cancelado a solicitud de la familia."
          : "El plazo de respuesta ha vencido. El turno original se mantiene."
    });
  } catch (error) {
    const code = error?.message || "";
    const responses = {
      OFFER_NOT_FOUND: [404, "No se encontró esta propuesta."],
      OFFER_ALREADY_FINAL: [409, "Esta propuesta ya fue respondida."],
      OFFER_APPOINTMENT_CHANGED: [409, "El turno original cambió y esta propuesta ya no puede aceptarse."],
      OFFER_CONTACT_UNAVAILABLE: [409, "No se pudo verificar el canal de notificación de la familia."],
      OFFER_CAPACITY_OR_APPOINTMENT_CHANGED: [409, "La disponibilidad cambió. El turno original se mantiene."],
      OFFER_DECISION_CONFLICT: [409, "La propuesta recibió otra respuesta. Actualice la página."]
    };
    const [status, message] = responses[code] || [500, "No se pudo registrar la respuesta. Intente nuevamente."];
    return json({ error: message }, status);
  }
}
