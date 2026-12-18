import { transitionRescheduleOffer } from "./operational_offers.js";

const validDate = value => {
  if (typeof value !== "string" || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const date = new Date(value + "T12:00:00.000Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Persists an offer in D1. The bearer token is never stored in plaintext.
 * Repeating the same idempotency key returns the original offer only when
 * every immutable offer field matches.
 */
export async function createRescheduleOffer(db, input) {
  if (!db || !input || typeof input !== "object") throw new Error("OFFER_INPUT_INVALID");
  const required = ["id", "operation_id", "appointment_id", "token", "idempotency_key",
    "previous_date", "proposed_date", "expires_at"];
  if (required.some(key => typeof input[key] !== "string" || !input[key].trim())) {
    throw new Error("OFFER_INPUT_INVALID");
  }
  if (input.token.length < 32 || input.token.length > 200 ||
      input.idempotency_key.length < 16 || input.idempotency_key.length > 128 ||
      !validDate(input.previous_date) || !validDate(input.proposed_date) ||
      !Number.isFinite(Date.parse(input.expires_at))) {
    throw new Error("OFFER_INPUT_INVALID");
  }

  const tokenHash = await sha256(input.token);
  const inserted = await db.prepare(`
    INSERT OR IGNORE INTO appointment_reschedule_offers
      (id, operation_id, appointment_id, token_hash, idempotency_key,
       previous_date, previous_time, proposed_date, proposed_time, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    input.id, input.operation_id, input.appointment_id, tokenHash,
    input.idempotency_key, input.previous_date, input.previous_time || null,
    input.proposed_date, input.proposed_time || null, input.expires_at
  ).run();

  const saved = await db.prepare(`
    SELECT id, operation_id, appointment_id, token_hash, idempotency_key,
           previous_date, previous_time, proposed_date, proposed_time, expires_at, status
    FROM appointment_reschedule_offers WHERE idempotency_key = ?
  `).bind(input.idempotency_key).first();

  if (!saved) throw new Error("OFFER_PERSISTENCE_FAILED");
  const matches = saved.id === input.id &&
    saved.operation_id === input.operation_id &&
    saved.appointment_id === input.appointment_id &&
    saved.token_hash === tokenHash &&
    saved.previous_date === input.previous_date &&
    (saved.previous_time || null) === (input.previous_time || null) &&
    saved.proposed_date === input.proposed_date &&
    (saved.proposed_time || null) === (input.proposed_time || null) &&
    saved.expires_at === input.expires_at;
  if (!matches) throw new Error("OFFER_IDEMPOTENCY_CONFLICT");

  return { id: saved.id, status: saved.status, token: input.token, idempotent: inserted?.meta?.changes !== 1 };
}

/** Resolves a family link without exposing token hashes or private appointment data. */
export async function getRescheduleOfferByToken(db, token) {
  if (typeof token !== "string" || token.length < 32 || token.length > 200) return null;
  const tokenHash = await sha256(token);
  return db.prepare(`
    SELECT id, appointment_id, previous_date, previous_time,
           proposed_date, proposed_time, expires_at, status, accepted_at
    FROM appointment_reschedule_offers
    WHERE token_hash = ?
  `).bind(tokenHash).first();
}

/**
 * Records a family's accept/reject decision in D1.
 * This function does NOT move or confirm the appointment and does NOT send mail.
 * The update and deterministic audit event are committed as one D1 batch.
 */
export async function recordFamilyRescheduleDecision(db, token, decision, now = new Date().toISOString()) {
  if (!["accepted", "rejected"].includes(decision)) throw new Error("OFFER_DECISION_INVALID");
  if (typeof token !== "string" || token.length < 32 || token.length > 200) throw new Error("OFFER_TOKEN_INVALID");
  const tokenHash = await sha256(token);
  const offer = await db.prepare(`
    SELECT o.id, o.operation_id, o.appointment_id, o.previous_date, o.previous_time,
           o.proposed_date, o.proposed_time, o.expires_at, o.status, o.accepted_at,
           a.appointment_date AS current_date, a.reference_time AS current_reference_time,
           a.slot_start AS current_slot_start, a.status AS appointment_status
    FROM appointment_reschedule_offers o
    JOIN appointment_requests a ON a.id = o.appointment_id
    WHERE o.token_hash = ?
  `).bind(tokenHash).first();
  if (!offer) throw new Error("OFFER_NOT_FOUND");

  if (decision === "accepted" && (
    offer.appointment_status !== "confirmed" ||
    offer.current_date !== offer.previous_date ||
    (offer.previous_time && (offer.current_slot_start || offer.current_reference_time) !== offer.previous_time)
  )) throw new Error("OFFER_APPOINTMENT_CHANGED");

  const transition = transitionRescheduleOffer({ offer, decision, now });
  if (!transition.changed) {
    return { id: offer.id, status: offer.status, idempotent: true, appointment_changed: false };
  }

  const decidedAt = now;
  const auditId = "offer-" + offer.id + "-" + transition.status;
  const batch = await db.batch([
    db.prepare(`
      UPDATE appointment_reschedule_offers
      SET status = ?, accepted_at = ?, decided_at = ?,
          decision_source = 'family', updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = 'offered'
    `).bind(transition.status, transition.accepted_at || null, decidedAt, offer.id),
    db.prepare(`
      INSERT OR IGNORE INTO operational_audit
        (id, action_id, actor_type, actor_ref, event_type, details_json)
      SELECT ?, ?, 'system', 'family_offer_token', ?, ?
      WHERE EXISTS (
        SELECT 1 FROM appointment_reschedule_offers
        WHERE id = ? AND status = ? AND decided_at = ?
      )
    `).bind(
      auditId, offer.operation_id, "family_reschedule_offer_" + transition.status,
      JSON.stringify({ offer_id: offer.id, decision, appointment_changed: false }),
      offer.id, transition.status, decidedAt
    )
  ]);

  if (batch?.[0]?.meta?.changes !== 1) {
    const latest = await db.prepare("SELECT status FROM appointment_reschedule_offers WHERE id = ?")
      .bind(offer.id).first();
    if (latest?.status === transition.status) {
      return { id: offer.id, status: latest.status, idempotent: true, appointment_changed: false };
    }
    throw new Error("OFFER_DECISION_CONFLICT");
  }

  return {
    id: offer.id,
    status: transition.status,
    idempotent: false,
    appointment_changed: false,
    accepted_at: transition.accepted_at || null
  };
}
