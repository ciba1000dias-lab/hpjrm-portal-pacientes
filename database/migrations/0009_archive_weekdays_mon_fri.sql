-- Archivo confirma atención de lunes a viernes para confección de HC.
-- Mantener seis turnos diarios de diez minutos desde las 10:00.
UPDATE service_schedule_rules
SET enabled=0
WHERE service_id='confeccion-hc' AND weekday IN (6,7);

UPDATE service_schedule_rules
SET enabled=1, capacity=6
WHERE service_id='confeccion-hc' AND weekday BETWEEN 1 AND 5;
