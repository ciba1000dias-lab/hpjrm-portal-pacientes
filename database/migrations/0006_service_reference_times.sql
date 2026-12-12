-- Horarios de referencia definidos para servicios que no requieren ayuno.
UPDATE service_catalog SET reference_time='10:00'
WHERE id IN (
  'oftalmologia','psiquiatria','psicologia','otorrinolaringologia',
  'dermatologia','gastroenterologia','neurologia','inmunologia','fisiatria',
  'lamina-periferica','hemograma-diferencial','ultrasonido-transfontanelar'
);
-- Eritrosedimentación y ultrasonido abdominal mantienen 08:00 por preparación con ayuno.
