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
SELECT 'confeccion-hc', day_number, 6, '2026-12-12', NULL, 1
FROM (
  SELECT 1 AS day_number UNION ALL SELECT 2 UNION ALL SELECT 3
  UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7
)
WHERE NOT EXISTS (
  SELECT 1 FROM service_schedule_rules r
  WHERE r.service_id='confeccion-hc' AND r.weekday=day_number
    AND r.starts_on='2026-12-12' AND r.ends_on IS NULL
);
