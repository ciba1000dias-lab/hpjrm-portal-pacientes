import { transitionRescheduleOffer } from "./operational_offers.js";
import { decryptPrivatePayload } from "./family.js";

const validDate = value => {
  if (typeof value !== "string" || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const date = new Date(value + "T12:00:00.000Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function createRescheduleOffer(db, input) {
  if (!db || !input || typeof input !== "object") throw new Error("OFFER_INPUT_INVALID");
  const required = ["id", "operation_id", "appointment_id", "token", "idempotency_key",
    "previous_date", "proposed_date", "expires_at"];
  if (required.some(key => typeof input[key] !== "string" || !input[key].trim())) throw new Error("OFFER_INPUT_INVALID");
  if (input.token.length < 32 || input.token.length > 200 ||
      input.idempotency_key.length < 16 || input.idempotency_key.length > 128 ||
      !validDate(input.previous_date) || !validDate(input.proposed_date) ||
      !Number.isFinite(Date.parse(input.expires_at)) ||
      (input.previous_time && !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(input.previous_time)) ||
      (input.proposed_time && !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(input.proposed_time))) {
    throw new Error("OFFER_INPUT_INVALID");
  }

  const tokenHash = await sha256(input.token);
  const inserted = await db.prepare(`
    INSERT OR IGNORE INTO appointment_reschedule_offers
      (id, operation_id, appointment_id, token_hash, idempotency_key,
       previous_date, previous_time, proposed_date, proposed_time, expires_at)
    SELECT ?, ?, a.id, ?, ?, ?, ?, ?, ?, ?
    FROM appointment_requests a
    WHERE a.id = ? AND a.status = 'confirmed'
      AND a.appointment_date = ?
      AND COALESCE(a.slot_start, a.reference_time) = COALESCE(?, a.reference_time)
      AND EXISTS (SELECT 1 FROM operational_actions op WHERE op.id = ? AND op.status = 'ready')
  `).bind(
    input.id, input.operation_id, tokenHash, input.idempotency_key,
    input.previous_date, input.previous_time || null, input.proposed_date,
    input.proposed_time || null, input.expires_at, input.appointment_id,
    input.previous_date, input.previous_time || null, input.operation_id
  ).run();

  const saved = await db.prepare(`
    SELECT id, operation_id, appointment_id, token_hash, idempotency_key,
           previous_date, previous_time, proposed_date, proposed_time, expires_at, status
    FROM appointment_reschedule_offers WHERE idempotency_key = ?
  `).bind(input.idempotency_key).first();
  if (!saved) throw new Error("OFFER_APPOINTMENT_NOT_ELIGIBLE");
  const matches = saved.id === input.id && saved.operation_id === input.operation_id &&
    saved.appointment_id === input.appointment_id && saved.token_hash === tokenHash &&
    saved.previous_date === input.previous_date &&
    (saved.previous_time || null) === (input.previous_time || null) &&
    saved.proposed_date === input.proposed_date &&
    (saved.proposed_time || null) === (input.proposed_time || null) &&
    saved.expires_at === input.expires_at;
  if (!matches) throw new Error("OFFER_IDEMPOTENCY_CONFLICT");
  return { id: saved.id, status: saved.status, token: input.token, idempotent: inserted?.meta?.changes !== 1 };
}

export async function getRescheduleOfferByToken(db, token) {
  if (typeof token !== "string" || token.length < 32 || token.length > 200) return null;
  const tokenHash = await sha256(token);
  return db.prepare(`
    SELECT o.id, o.appointment_id, o.previous_date, o.previous_time,
           o.proposed_date, o.proposed_time, o.expires_at, o.status, o.accepted_at,
           a.service_name_snapshot
    FROM appointment_reschedule_offers o
    JOIN appointment_requests a ON a.id = o.appointment_id
    WHERE o.token_hash = ?
  `).bind(tokenHash).first();
}

/**
 * A family acceptance moves the existing appointment, writes its history,
 * finalizes the offer and queues the new confirmation in one D1 batch.
 * Rejection/expiry only finalize and audit the offer.
 */
export async function recordFamilyRescheduleDecision(db, env, token, decision, now = new Date().toISOString()) {
  if (!["accepted", "cancelled"].includes(decision)) throw new Error("OFFER_DECISION_INVALID");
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

  if (offer.status === decision) {
    const history = await db.prepare("SELECT new_date,new_time FROM appointment_reschedule_history WHERE operation_id=? AND appointment_id=?")
      .bind(offer.operation_id, offer.appointment_id).first();
    return {
      id: offer.id, status: offer.status, idempotent: true,
      appointment_changed: offer.status === "accepted" ? !!history : offer.status === "cancelled" && offer.appointment_status === "cancelled",
      appointment: history || (offer.status === "cancelled" ? { status: "cancelled" } : null)
    };
  }
  if (offer.status !== "offered") throw new Error("OFFER_ALREADY_FINAL");
  const transition = transitionRescheduleOffer({ offer, decision, now });
  if (!transition.changed) return { id: offer.id, status: offer.status, idempotent: true, appointment_changed: false };

  if (transition.status === "expired") {
    const batch = await db.batch([
      db.prepare(`
        UPDATE appointment_reschedule_offers
        SET status='expired', accepted_at=NULL, decided_at=?, decision_source='family', updated_at=CURRENT_TIMESTAMP
        WHERE id=? AND status='offered'
      `).bind(now, offer.id),
      db.prepare(`
        INSERT OR IGNORE INTO operational_audit
          (id, action_id, actor_type, actor_ref, event_type, details_json)
        SELECT ?, ?, 'system', 'family_offer_token', 'family_reschedule_offer_expired', ?
        WHERE EXISTS (SELECT 1 FROM appointment_reschedule_offers WHERE id=? AND status='expired' AND decided_at=?)
      `).bind("offer-" + offer.id + "-expired", offer.operation_id,
        JSON.stringify({ offer_id: offer.id, appointment_changed: false }), offer.id, now)
    ]);
    if (batch?.[0]?.meta?.changes !== 1) throw new Error("OFFER_DECISION_CONFLICT");
    return { id: offer.id, status: "expired", idempotent: false, appointment_changed: false };
  }

  if (offer.appointment_status !== "confirmed" ||
      offer.current_date !== offer.previous_date ||
      (offer.previous_time && (offer.current_slot_start || offer.current_reference_time) !== offer.previous_time)) {
    throw new Error("OFFER_APPOINTMENT_CHANGED");
  }

  const privateRow = await db.prepare("SELECT encrypted_payload FROM appointment_private_data WHERE appointment_id=?")
    .bind(offer.appointment_id).first();
  if (!privateRow?.encrypted_payload) throw new Error("OFFER_CONTACT_UNAVAILABLE");
  const privatePayload = await decryptPrivatePayload(env, privateRow.encrypted_payload);
  const channel = privatePayload?.contact?.channel;
  if (!["email", "telegram"].includes(channel)) throw new Error("OFFER_CONTACT_UNAVAILABLE");

  if (transition.status === "cancelled") {
    const batch = await db.batch([
      db.prepare(`
        UPDATE appointment_requests SET status='cancelled', updated_at=?
        WHERE id=? AND status='confirmed' AND appointment_date=?
          AND COALESCE(slot_start,reference_time)=COALESCE(?,reference_time)
          AND EXISTS (SELECT 1 FROM appointment_reschedule_offers WHERE id=? AND status='offered' AND expires_at>?)
      `).bind(now, offer.appointment_id, offer.previous_date, offer.previous_time, offer.id, now),
      db.prepare(`
        UPDATE appointment_reschedule_offers
        SET status='cancelled', accepted_at=NULL, decided_at=?, decision_source='family', updated_at=CURRENT_TIMESTAMP
        WHERE id=? AND status='offered'
          AND EXISTS (SELECT 1 FROM appointment_requests WHERE id=? AND status='cancelled' AND updated_at=?)
      `).bind(now, offer.id, offer.appointment_id, now),
      db.prepare(`
        INSERT OR IGNORE INTO operational_audit
          (id, action_id, actor_type, actor_ref, event_type, details_json)
        SELECT ?, ?, 'system', 'family_offer_token', 'family_reschedule_offer_cancelled', ?
        WHERE EXISTS (SELECT 1 FROM appointment_reschedule_offers WHERE id=? AND status='cancelled')
      `).bind("offer-" + offer.id + "-cancelled", offer.operation_id,
        JSON.stringify({ offer_id: offer.id, appointment_changed: true, decision: "cancelled" }), offer.id),
      db.prepare(`
        INSERT OR IGNORE INTO notification_outbox
          (id, appointment_id, notification_type, channel, status, scheduled_at, event_key,
           previous_appointment_date, previous_reference_time)
        SELECT ?, ?, 'cancelled', ?, 'queued', CURRENT_TIMESTAMP, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM appointment_reschedule_offers WHERE id=? AND status='cancelled')
      `).bind(crypto.randomUUID(), offer.appointment_id, channel, "reschedule-offer-cancelled:" + offer.id,
        offer.previous_date, offer.previous_time, offer.id),
      db.prepare("UPDATE notification_outbox SET status='cancelled' WHERE appointment_id=? AND notification_type='reminder' AND status IN ('queued','failed')")
        .bind(offer.appointment_id)
    ]);
    if (batch?.[0]?.meta?.changes !== 1 || batch?.[1]?.meta?.changes !== 1) {
      throw new Error("OFFER_APPOINTMENT_CHANGED");
    }
    return { id: offer.id, status: "cancelled", idempotent: false, appointment_changed: true, appointment: { status: "cancelled" } };
  }

  const auditId = "offer-" + offer.id + "-accepted";
  const eventKey = "reschedule-offer-accepted:" + offer.id;
  const batch = await db.batch([
    db.prepare(`
      UPDATE appointment_requests
      SET appointment_date=?, reference_time=CASE
            WHEN (SELECT schedule_mode FROM service_catalog WHERE id=appointment_requests.service_id)='fixed_slots'
            THEN ? ELSE reference_time END,
          slot_start=CASE
            WHEN (SELECT schedule_mode FROM service_catalog WHERE id=appointment_requests.service_id)='fixed_slots'
            THEN ? ELSE NULL END,
          updated_at=?
      WHERE id=? AND status='confirmed' AND appointment_date=?
        AND COALESCE(slot_start,reference_time)=COALESCE(?,reference_time)
        AND EXISTS (SELECT 1 FROM appointment_reschedule_offers o WHERE o.id=? AND o.status='offered' AND o.expires_at>?)
        AND (SELECT COUNT(*) FROM appointment_requests a2
             WHERE a2.service_id=appointment_requests.service_id AND a2.appointment_date=?
               AND a2.status='confirmed' AND a2.id<>appointment_requests.id) <
            COALESCE((
              SELECT r.capacity FROM service_schedule_rules r
              WHERE r.service_id=appointment_requests.service_id
                AND r.weekday=CASE CAST(strftime('%w',?) AS INTEGER) WHEN 0 THEN 7 ELSE CAST(strftime('%w',?) AS INTEGER) END
                AND r.enabled=1 AND r.starts_on<=? AND (r.ends_on IS NULL OR r.ends_on>=?)
              ORDER BY r.starts_on DESC LIMIT 1
            ), 0)
        AND NOT EXISTS (SELECT 1 FROM service_closures c WHERE c.service_id=appointment_requests.service_id AND c.closed_date=?)
        AND NOT EXISTS (SELECT 1 FROM institutional_calendar ic WHERE ic.calendar_date=? AND ic.active=1 AND ic.blocks_all_services=1)
        AND (? IS NULL OR NOT EXISTS (
          SELECT 1 FROM appointment_requests a3
          WHERE a3.service_id=appointment_requests.service_id AND a3.appointment_date=?
            AND a3.slot_start=? AND a3.status='confirmed' AND a3.id<>appointment_requests.id
        ))
    `).bind(
      offer.proposed_date, offer.proposed_time, offer.proposed_time, now,
      offer.appointment_id, offer.previous_date, offer.previous_time,
      offer.id, now, offer.proposed_date, offer.proposed_date, offer.proposed_date,
      offer.proposed_date, offer.proposed_date, offer.proposed_date, offer.proposed_date,
      offer.proposed_time, offer.proposed_date, offer.proposed_time
    ),
    db.prepare(`
      INSERT OR IGNORE INTO appointment_reschedule_history
        (id, operation_id, appointment_id, previous_date, previous_time, new_date, new_time, reason)
      SELECT ?, ?, ?, ?, ?, ?, ?, 'specialist_absence'
      WHERE EXISTS (
        SELECT 1 FROM appointment_requests
        WHERE id=? AND appointment_date=? AND updated_at=?
      )
      AND EXISTS (SELECT 1 FROM appointment_reschedule_offers WHERE id=? AND status='offered')
    `).bind(
      crypto.randomUUID(), offer.operation_id, offer.appointment_id,
      offer.previous_date, offer.previous_time, offer.proposed_date, offer.proposed_time,
      offer.appointment_id, offer.proposed_date, now, offer.id
    ),
    db.prepare(`
      UPDATE appointment_reschedule_offers
      SET status='accepted', accepted_at=?, decided_at=?, decision_source='family', updated_at=CURRENT_TIMESTAMP
      WHERE id=? AND status='offered'
        AND EXISTS (SELECT 1 FROM appointment_reschedule_history WHERE operation_id=? AND appointment_id=?)
    `).bind(now, now, offer.id, offer.operation_id, offer.appointment_id),
    db.prepare(`
      INSERT OR IGNORE INTO operational_audit
        (id, action_id, actor_type, actor_ref, event_type, details_json)
      SELECT ?, ?, 'system', 'family_offer_token', 'family_reschedule_offer_accepted', ?
      WHERE EXISTS (SELECT 1 FROM appointment_reschedule_offers WHERE id=? AND status='accepted')
    `).bind(auditId, offer.operation_id,
      JSON.stringify({ offer_id: offer.id, appointment_changed: true, new_date: offer.proposed_date, new_time: offer.proposed_time }),
      offer.id),
    db.prepare(`
      INSERT OR IGNORE INTO notification_outbox
        (id, appointment_id, notification_type, channel, status, scheduled_at, event_key,
         previous_appointment_date, previous_reference_time)
      SELECT ?, ?, 'rescheduled', ?, 'queued', CURRENT_TIMESTAMP, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM appointment_reschedule_offers WHERE id=? AND status='accepted')
    `).bind(crypto.randomUUID(), offer.appointment_id, channel, eventKey,
      offer.previous_date, offer.previous_time, offer.id),
    db.prepare("UPDATE notification_outbox SET status='cancelled' WHERE appointment_id=? AND notification_type='reminder' AND status IN ('queued','failed')")
      .bind(offer.appointment_id)
  ]);

  if (batch?.[0]?.meta?.changes !== 1 || batch?.[2]?.meta?.changes !== 1) {
    throw new Error("OFFER_CAPACITY_OR_APPOINTMENT_CHANGED");
  }
  return {
    id: offer.id, status: "accepted", idempotent: false, appointment_changed: true,
    appointment: { date: offer.proposed_date, time: offer.proposed_time || offer.current_reference_time }
  };
}

/** Finalizes expired offers and writes one audit event per offer. */
export async function expireRescheduleOffers(db, now = new Date().toISOString()) {
  if (!db) return 0;
  const batch = await db.batch([
    db.prepare(`
      UPDATE appointment_reschedule_offers
      SET status='expired', accepted_at=NULL, decided_at=?, decision_source='system',
          updated_at=CURRENT_TIMESTAMP
      WHERE status='offered' AND expires_at<=?
    `).bind(now, now),
    db.prepare(`
      INSERT OR IGNORE INTO operational_audit
        (id, action_id, actor_type, actor_ref, event_type, details_json)
      SELECT 'offer-' || id || '-expired', operation_id, 'system', 'expiry_worker',
             'family_reschedule_offer_expired',
             json_object('offer_id', id, 'appointment_changed', 0)
      FROM appointment_reschedule_offers
      WHERE status='expired' AND decision_source='system' AND decided_at=?
    `).bind(now)
  ]);
  return batch?.[0]?.meta?.changes || 0;
}
