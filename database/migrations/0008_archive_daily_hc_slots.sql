-- Archivo confirma seis turnos diarios para confección de historias clínicas.
-- Un turno cada diez minutos, desde las 10:00, los siete días de la semana.
UPDATE service_catalog
SET active=1,
    reference_time='10:00',
    schedule_mode='fixed_slots',
    capacity_per_day=6,
    family_instructions='Se ofrecen seis turnos diariamente, todos los días de la semana, desde las 10:00 a. m., con intervalos de diez minutos. La familia debe acudir en el horario confirmado.',
    updated_at=CURRENT_TIMESTAMP
WHERE id='confeccion-hc';

INSERT INTO service_schedule_rules (service_id,weekday,capacity,starts_on,ends_on,enabled)
SELECT 'confeccion-hc',1,6,'2026-12-12',NULL,1
WHERE NOT EXISTS (SELECT 1 FROM service_schedule_rules WHERE service_id='confeccion-hc' AND weekday=1 AND starts_on='2026-12-12' AND ends_on IS NULL);
INSERT INTO service_schedule_rules (service_id,weekday,capacity,starts_on,ends_on,enabled)
SELECT 'confeccion-hc',2,6,'2026-12-12',NULL,1
WHERE NOT EXISTS (SELECT 1 FROM service_schedule_rules WHERE service_id='confeccion-hc' AND weekday=2 AND starts_on='2026-12-12' AND ends_on IS NULL);
INSERT INTO service_schedule_rules (service_id,weekday,capacity,starts_on,ends_on,enabled)
SELECT 'confeccion-hc',3,6,'2026-12-12',NULL,1
WHERE NOT EXISTS (SELECT 1 FROM service_schedule_rules WHERE service_id='confeccion-hc' AND weekday=3 AND starts_on='2026-12-12' AND ends_on IS NULL);
INSERT INTO service_schedule_rules (service_id,weekday,capacity,starts_on,ends_on,enabled)
SELECT 'confeccion-hc',4,6,'2026-12-12',NULL,1
WHERE NOT EXISTS (SELECT 1 FROM service_schedule_rules WHERE service_id='confeccion-hc' AND weekday=4 AND starts_on='2026-12-12' AND ends_on IS NULL);
INSERT INTO service_schedule_rules (service_id,weekday,capacity,starts_on,ends_on,enabled)
SELECT 'confeccion-hc',5,6,'2026-12-12',NULL,1
WHERE NOT EXISTS (SELECT 1 FROM service_schedule_rules WHERE service_id='confeccion-hc' AND weekday=5 AND starts_on='2026-12-12' AND ends_on IS NULL);
INSERT INTO service_schedule_rules (service_id,weekday,capacity,starts_on,ends_on,enabled)
SELECT 'confeccion-hc',6,6,'2026-12-12',NULL,1
WHERE NOT EXISTS (SELECT 1 FROM service_schedule_rules WHERE service_id='confeccion-hc' AND weekday=6 AND starts_on='2026-12-12' AND ends_on IS NULL);
INSERT INTO service_schedule_rules (service_id,weekday,capacity,starts_on,ends_on,enabled)
SELECT 'confeccion-hc',7,6,'2026-12-12',NULL,1
WHERE NOT EXISTS (SELECT 1 FROM service_schedule_rules WHERE service_id='confeccion-hc' AND weekday=7 AND starts_on='2026-12-12' AND ends_on IS NULL);
