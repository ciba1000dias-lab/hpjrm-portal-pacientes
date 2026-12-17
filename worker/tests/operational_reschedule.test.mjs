import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile(new URL("../src/operational_reschedule.js", import.meta.url), "utf8");
const { planAbsenceReschedule } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const weekdayRules = [1,2,3,4,5].map(weekday => ({weekday,capacity:5,starts_on:"2027-01-01",ends_on:null,enabled:1}));
const affected = count => Array.from({length:count},(_,i)=>({id:"affected-"+i,appointment_date:"2027-01-12",reference_time:"10:00",created_at:"2026-12-01T10:00:00Z"}));

test("Fisiatría: asigna 3 de 5 plazas y conserva 2 para demanda habitual",()=>{
 const result=planAbsenceReschedule({affectedAppointments:affected(5),scheduleRules:weekdayRules,absenceEnd:"2027-01-31",referenceTime:"10:00"});
 assert.equal(result.mode,"simulation_only"); assert.equal(result.executed,false); assert.equal(result.notifications_sent,false);
 assert.equal(result.assigned_count,5); assert.equal(result.daily_load[0].date,"2027-02-01");
 assert.equal(result.daily_load[0].rescheduled,3); assert.equal(result.daily_load[0].reserve_for_regular_demand,2);
 assert.equal(result.daily_load[1].date,"2027-02-02"); assert.equal(result.daily_load[1].rescheduled,2);
});
test("la demanda confirmada no se desplaza ni consume la reserva habitual",()=>{
 const existing=[1,2,3].map(i=>({id:"regular-"+i,appointment_date:"2027-02-01"}));
 const result=planAbsenceReschedule({affectedAppointments:affected(2),existingAppointments:existing,scheduleRules:weekdayRules,absenceEnd:"2027-01-31"});
 assert.equal(result.daily_load[0].date,"2027-02-02"); assert.equal(result.daily_load[0].rescheduled,2);
});
test("respeta cierres de servicio y feriados que bloquean agendas",()=>{
 const result=planAbsenceReschedule({affectedAppointments:affected(1),scheduleRules:weekdayRules,
 serviceClosures:["2027-02-01"],institutionalClosures:[{calendar_date:"2027-02-02",blocks_all_services:1}],absenceEnd:"2027-01-31"});
 assert.equal(result.assignments[0].new_date,"2027-02-03");
});
test("en horarios fijos reserva los dos primeros horarios de cinco",()=>{
 const result=planAbsenceReschedule({affectedAppointments:affected(4),scheduleRules:weekdayRules,
 absenceEnd:"2027-01-31",referenceTime:"10:00",scheduleMode:"fixed_slots"});
 assert.equal(result.assigned_count,4);
 assert.deepEqual(result.assignments.slice(0,3).map(x=>x.new_time),["10:20","10:30","10:40"]);
 assert.equal(result.assignments[3].new_date,"2027-02-02"); assert.equal(result.assignments[3].new_time,"10:20");
});
test("rechaza ausencia sin fecha final y horizontes inválidos",()=>{
 assert.throws(()=>planAbsenceReschedule({absenceEnd:null}));
 assert.throws(()=>planAbsenceReschedule({absenceEnd:"2027-01-31",horizonDays:365}));
});
