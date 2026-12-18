import test from "node:test";
import assert from "node:assert/strict";
import { transitionRescheduleOffer, canConfirmOfferedAppointment } from "../src/operational_offers.js";

const offer = (overrides = {}) => ({
  id: "offer-001", status: "offered", proposed_date: "2027-02-01",
  proposed_time: "10:00", expires_at: "2027-01-20T23:59:59.000Z", ...overrides
});

test("la aceptación es la única decisión que habilita confirmar la cita propuesta", () => {
  const result = transitionRescheduleOffer({offer:offer(),decision:"accepted",now:"2027-01-18T12:00:00.000Z"});
  assert.equal(result.status,"accepted");
  assert.equal(result.appointment_may_be_confirmed,true);
  assert.equal(canConfirmOfferedAppointment({offer:{...offer(),status:"accepted",accepted_at:"2027-01-18T12:00:00.000Z"},appointment:{status:"confirmed",appointment_date:"2027-02-01",slot_start:"10:00"},now:"2027-01-18T12:00:00.000Z"}),true);
});

test("rechazar, cancelar o vencer nunca confirma una cita", () => {
  for (const decision of ["rejected","cancelled","expired"]) {
    const now = decision === "expired" ? "2027-01-21T00:00:00.000Z" : "2027-01-18T12:00:00.000Z";
    const result = transitionRescheduleOffer({offer:offer(),decision,now});
    assert.equal(result.appointment_may_be_confirmed,false);
  }
});

test("una aceptación posterior al vencimiento convierte la oferta en vencida", () => {
  const result = transitionRescheduleOffer({offer:offer(),decision:"accepted",now:"2027-01-21T00:00:00.000Z"});
  assert.equal(result.status,"expired");
  assert.equal(result.appointment_may_be_confirmed,false);
});

test("repetir la misma decisión es idempotente y no genera una segunda confirmación", () => {
  const result = transitionRescheduleOffer({offer:offer({status:"accepted"}),decision:"accepted"});
  assert.equal(result.changed,false);
  assert.equal(result.idempotent,true);
  assert.equal(result.appointment_may_be_confirmed,false);
});

test("impide decisiones contradictorias después de una decisión terminal", () => {
  assert.throws(()=>transitionRescheduleOffer({offer:offer({status:"rejected"}),decision:"accepted"}),/OFFER_ALREADY_FINAL/);
});

test("no confirma si la cita no coincide exactamente con la oferta", () => {
  const accepted = offer({status:"accepted"});
  assert.equal(canConfirmOfferedAppointment({offer:accepted,appointment:{status:"confirmed",appointment_date:"2027-02-02",slot_start:"10:00"}}),false);
  assert.equal(canConfirmOfferedAppointment({offer:accepted,appointment:{status:"confirmed",appointment_date:"2027-02-01",slot_start:"10:10"}}),false);
});

test("una aceptación válida no caduca retroactivamente después del vencimiento", () => {
  const accepted = {...offer({status:"accepted"}),accepted_at:"2027-01-18T12:00:00.000Z"};
  const appointment = {status:"confirmed",appointment_date:"2027-02-01",slot_start:"10:00"};
  assert.equal(canConfirmOfferedAppointment({offer:accepted,appointment,now:"2027-01-22T00:00:00.000Z"}),true);
});

test("rechaza una aceptación registrada después del vencimiento", () => {
  const accepted = {...offer({status:"accepted"}),accepted_at:"2027-01-21T00:00:00.000Z"};
  const appointment = {status:"confirmed",appointment_date:"2027-02-01",slot_start:"10:00"};
  assert.equal(canConfirmOfferedAppointment({offer:accepted,appointment,now:"2027-01-22T00:00:00.000Z"}),false);
});

test("rechaza fechas de calendario imposibles", () => {
  assert.throws(() => transitionRescheduleOffer({
    offer: offer({proposed_date:"2027-02-30"}),
    decision:"accepted",
    now:"2027-01-18T12:00:00.000Z"
  }), /OFFER_DATES_INVALID/);
});
