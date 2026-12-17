const validDate = value => {
  if (typeof value !== "string" || value.length !== 10 || value[4] !== "-" || value[7] !== "-") return false;
  const d = new Date(value + "T12:00:00.000Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};
const toDate = value => new Date(value + "T12:00:00.000Z");
const plusDays = (value, n) => {
  const d = toDate(value); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
};
const weekday = value => { const day = toDate(value).getUTCDay(); return day === 0 ? 7 : day; };
const clock = (base, offset) => {
  const [h, m] = String(base || "08:00").split(":").map(Number);
  const total = h * 60 + m + offset * 10;
  return String(Math.floor(total / 60)).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0");
};
function effectiveRule(rules, date) {
  return rules.filter(rule => Number(rule.weekday) === weekday(date) &&
    rule.enabled !== 0 && rule.starts_on <= date && (!rule.ends_on || rule.ends_on >= date))
    .sort((a, b) => String(b.starts_on).localeCompare(String(a.starts_on)))[0] || null;
}

/** Read-only planner: never writes to D1 or sends notifications. */
export function planAbsenceReschedule({
  affectedAppointments = [], existingAppointments = [], scheduleRules = [],
  serviceClosures = [], institutionalClosures = [], absenceEnd,
  referenceTime = "08:00", scheduleMode = "date_only", horizonDays = 184,
  ordinaryDemandReserve = 0.4
}) {
  if (!validDate(absenceEnd)) throw new Error("La fecha final de la ausencia no es válida.");
  if (!Number.isInteger(horizonDays) || horizonDays < 1 || horizonDays > 184) throw new Error("El horizonte de búsqueda debe estar entre 1 y 184 días.");
  if (!Number.isFinite(ordinaryDemandReserve) || ordinaryDemandReserve < 0.2 || ordinaryDemandReserve > 0.8) throw new Error("La reserva para demanda habitual debe estar entre 20 % y 80 %.");
  const firstCandidateDate = plusDays(absenceEnd, 1);
  const lastCandidateDate = plusDays(absenceEnd, horizonDays);
  const closed = new Set(serviceClosures.map(x => typeof x === "string" ? x : x.closed_date));
  const holidays = new Set(institutionalClosures.filter(x => x.blocks_all_services === 1 || x.blocks_all_services === true)
    .map(x => typeof x === "string" ? x : x.calendar_date));
  const occupiedByDate = new Map();
  const occupiedSlots = new Map();
  for (const appointment of existingAppointments) {
    const date = appointment.appointment_date;
    if (!validDate(date) || date < firstCandidateDate || date > lastCandidateDate) continue;
    occupiedByDate.set(date, (occupiedByDate.get(date) || 0) + 1);
    if (appointment.slot_start) {
      if (!occupiedSlots.has(date)) occupiedSlots.set(date, new Set());
      occupiedSlots.get(date).add(appointment.slot_start);
    }
  }
  const assignments = [], unresolved = [];
  const ordered = [...affectedAppointments].sort((a, b) =>
    String(a.appointment_date).localeCompare(String(b.appointment_date)) ||
    String(a.created_at || "").localeCompare(String(b.created_at || "")) ||
    String(a.id).localeCompare(String(b.id))
  );
  for (let index = 0; index < ordered.length; index++) {
    const appointment = ordered[index];
    let placement = null;
    for (let offset = 0; offset < horizonDays; offset++) {
      const date = plusDays(firstCandidateDate, offset);
      if (closed.has(date) || holidays.has(date)) continue;
      const rule = effectiveRule(scheduleRules, date);
      const capacity = Number(rule?.capacity || 0);
      if (!Number.isInteger(capacity) || capacity < 1) continue;
      if (scheduleMode === "fixed_slots") {
        const slotCount = Math.min(6, capacity);
        const reserveSlots = Math.ceil(slotCount * ordinaryDemandReserve);
        const booked = occupiedSlots.get(date) || new Set();
        let slot = null;
        for (let n = reserveSlots; n < slotCount; n++) {
          const candidate = clock(referenceTime, n);
          if (!booked.has(candidate)) { slot = candidate; break; }
        }
        if (!slot) continue;
        booked.add(slot); occupiedSlots.set(date, booked);
        occupiedByDate.set(date, (occupiedByDate.get(date) || 0) + 1);
        placement = { date, time: slot };
      } else {
        const reserve = Math.ceil(capacity * ordinaryDemandReserve);
        const rebookingLimit = Math.min(Math.floor(capacity * (1 - ordinaryDemandReserve)), capacity - reserve);
        const used = occupiedByDate.get(date) || 0;
        const rebooked = assignments.reduce((count, item) => count + (item.new_date === date ? 1 : 0), 0);
        const remainingAfterReserve = Math.max(0, capacity - used - reserve);
        if (rebooked >= rebookingLimit || remainingAfterReserve < 1) continue;
        occupiedByDate.set(date, used + 1);
        placement = { date, time: referenceTime };
      }
      if (placement) break;
    }
    const ref = "T-" + String(index + 1).padStart(3, "0");
    if (placement) assignments.push({
      appointment_ref: ref, previous_date: appointment.appointment_date,
      previous_time: appointment.slot_start || appointment.reference_time || referenceTime,
      new_date: placement.date, new_time: placement.time
    });
    else unresolved.push({
      appointment_ref: ref, previous_date: appointment.appointment_date,
      reason: "No se encontró capacidad de reprogramación dentro del horizonte sin consumir la reserva para demanda habitual."
    });
  }
  const byDate = new Map();
  for (const item of assignments) {
    const row = byDate.get(item.new_date) || { date: item.new_date, rescheduled: 0 };
    row.rescheduled++; byDate.set(item.new_date, row);
  }
  for (const row of byDate.values()) {
    const rule = effectiveRule(scheduleRules, row.date);
    row.capacity = Number(rule?.capacity || 0);
    row.reserve_for_regular_demand = Math.ceil(row.capacity * ordinaryDemandReserve);
    row.existing_confirmed = existingAppointments.filter(a => a.appointment_date === row.date).length;
    row.available_for_regular_demand_after_plan = Math.max(0, row.capacity - row.existing_confirmed - row.rescheduled);
  }
  return {
    mode: "simulation_only", executed: false, notifications_sent: false,
    policy: { ordinary_demand_reserve_percent: Math.round(ordinaryDemandReserve * 100),
      max_rebooking_share_percent: 100 - Math.round(ordinaryDemandReserve * 100), horizon_days: horizonDays },
    affected_count: ordered.length, assigned_count: assignments.length, unresolved_count: unresolved.length,
    assignments, unresolved, daily_load: [...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date)),
    message: "Simulación de reprogramación. No se modificaron turnos ni se enviaron notificaciones."
  };
}
