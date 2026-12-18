const TERMINAL = new Set(["accepted", "rejected", "cancelled", "expired"]);
const ALLOWED = {
  offered: new Set(["accepted", "rejected", "cancelled", "expired"]),
  accepted: new Set(), rejected: new Set(), cancelled: new Set(), expired: new Set()
};

function validIsoDate(value) {
  if (typeof value !== "string" || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const date = new Date(value + "T12:00:00.000Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * Pure state transition for a family rescheduling offer.
 * Persistence, identity verification, appointment mutation and delivery are
 * deliberately handled by separate server-side operations.
 */
export function transitionRescheduleOffer({ offer, decision, now = new Date().toISOString() }) {
  if (!offer || typeof offer !== "object") throw new Error("OFFER_NOT_FOUND");
  if (!["offered", ...TERMINAL].includes(offer.status)) throw new Error("OFFER_STATUS_INVALID");
  if (!["accepted", "rejected", "cancelled", "expired"].includes(decision)) throw new Error("OFFER_DECISION_INVALID");
  if (!validIsoDate(offer.proposed_date) || !validIsoDate(offer.expires_at?.slice(0, 10))) {
    throw new Error("OFFER_DATES_INVALID");
  }
  if (offer.status === decision) {
    return { changed: false, status: offer.status, idempotent: true, appointment_may_be_confirmed: false };
  }
  if (offer.status !== "offered" || !ALLOWED.offered.has(decision)) {
    throw new Error("OFFER_ALREADY_FINAL");
  }
  if (decision === "accepted" && Date.parse(now) >= Date.parse(offer.expires_at)) {
    return { changed: true, status: "expired", idempotent: false, appointment_may_be_confirmed: false };
  }
  if (decision === "expired" && Date.parse(now) < Date.parse(offer.expires_at)) {
    throw new Error("OFFER_NOT_EXPIRED");
  }
  return {
    changed: true,
    status: decision,
    idempotent: false,
    appointment_may_be_confirmed: decision === "accepted",
    accepted_at: decision === "accepted" ? now : null
  };
}

export function canConfirmOfferedAppointment({ offer, appointment, now = new Date().toISOString() }) {
  if (!offer || offer.status !== "accepted") return false;
  if (!appointment || appointment.status !== "confirmed") return false;
  if (!validIsoDate(offer.proposed_date) || appointment.appointment_date !== offer.proposed_date) return false;
  if (offer.proposed_time && appointment.slot_start !== offer.proposed_time) return false;
  if (Date.parse(offer.expires_at) <= Date.parse(now)) return false;
  return true;
}
