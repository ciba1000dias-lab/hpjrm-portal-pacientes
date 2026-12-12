-- Catálogo inicial planificado. Todo permanece inactivo hasta autorización y validación institucional.
INSERT OR IGNORE INTO service_catalog
(id,name,category,active,reference_time,schedule_mode,capacity_per_day,public_description,family_instructions,preparation_status,sort_order)
VALUES
('oftalmologia','Oftalmología','consulta',0,'10:00','date_only',5,'Consulta especializada de Oftalmología pediátrica.','Lleve la indicación y los documentos médicos previos disponibles. Requisitos definitivos pendientes de validación institucional.','pending',10),
('psiquiatria','Psiquiatría','consulta',0,'10:00','date_only',5,'Consulta especializada de Psiquiatría infantil.','Indicaciones específicas pendientes de validación por el servicio.','pending',20),
('psicologia','Psicología','consulta',0,'10:00','date_only',3,'Atención por el servicio de Psicología.','Indicaciones específicas pendientes de validación por el servicio.','pending',30),
('otorrinolaringologia','Otorrinolaringología','consulta',0,'10:00','date_only',5,'Consulta especializada de Otorrinolaringología.','Indicaciones específicas pendientes de validación por el servicio.','pending',40),
('dermatologia','Dermatología','consulta',0,'10:00','date_only',5,'Consulta especializada de Dermatología pediátrica.','Indicaciones específicas pendientes de validación por el servicio.','pending',50),
('gastroenterologia','Gastroenterología','consulta',0,'10:00','date_only',5,'Consulta especializada de Gastroenterología.','Indicaciones específicas pendientes de validación por el servicio.','pending',60),
('neurologia','Neurología','consulta',0,'10:00','date_only',5,'Consulta especializada de Neurología pediátrica.','Indicaciones específicas pendientes de validación por el servicio.','pending',70),
('inmunologia','Inmunología','consulta',0,'10:00','date_only',5,'Consulta especializada de Inmunología.','Indicaciones específicas pendientes de validación por el servicio.','pending',80),
('fisiatria','Fisiatría','consulta',0,'10:00','date_only',5,'Valoración por el servicio de Fisiatría.','Indicaciones específicas pendientes de validación por el servicio.','pending',90),
('lamina-periferica','Lámina periférica','examen',0,'10:00','date_only',5,'Examen complementario de laboratorio: lámina periférica.','Preparación y requisitos de toma de muestra pendientes de validación por Laboratorio.','pending',110),
('hemograma-diferencial','Hemograma con diferencial','examen',0,'10:00','date_only',5,'Examen de laboratorio: hemograma con diferencial.','Preparación pendiente de validación por Laboratorio.','pending',120),
('eritrosedimentacion','Eritrosedimentación','examen',0,'08:00','date_only',5,'Examen de laboratorio: eritrosedimentación.','Se ha indicado ayuno; duración y excepciones pendientes de validación por Laboratorio.','pending',130),
('ultrasonido-abdominal','Ultrasonido abdominal','examen',0,'08:00','date_only',5,'Estudio de ultrasonido abdominal.','Preparación según edad y protocolo pendiente de validación por el servicio.','pending',140),
('ultrasonido-transfontanelar','Ultrasonido transfontanelar','examen',0,'10:00','date_only',5,'Estudio de ultrasonido transfontanelar.','Indicaciones específicas pendientes de validación por el servicio.','pending',150),
('confeccion-hc','Confección de historia clínica','archivo',1,'10:00','fixed_slots',6,'Solicitud presencial de confección de historia clínica para pacientes que no tienen historia clínica previa.','Se ofrecen seis turnos diariamente, todos los días de la semana, desde las 10:00 a. m., con intervalos de diez minutos.','pending',200),
('resumen-hc','Resumen de historia clínica','archivo',0,'08:00','date_only',NULL,'Solicitud administrativa de resumen de historia clínica. Plazo de referencia: 15 días hábiles.','Entrega presencial en Archivo. Requisitos y procedimiento pendientes de validación.','pending',210);

INSERT INTO service_schedule_rules (service_id,weekday,capacity,starts_on,enabled)
VALUES
('oftalmologia',1,5,'2026-12-09',1),('oftalmologia',2,5,'2026-12-09',1),('oftalmologia',3,5,'2026-12-09',1),('oftalmologia',4,5,'2026-12-09',1),('oftalmologia',5,5,'2026-12-09',1),
('psiquiatria',4,5,'2026-12-09',1),
('psicologia',2,3,'2026-12-09',1),
('otorrinolaringologia',3,5,'2026-12-09',1),
('dermatologia',3,5,'2026-12-09',1),
('gastroenterologia',4,5,'2026-12-09',1),
('neurologia',5,5,'2026-12-09',1),
('inmunologia',5,5,'2026-12-09',1),
('fisiatria',5,5,'2026-12-09',1),
('lamina-periferica',3,5,'2026-12-09',1),
('hemograma-diferencial',1,5,'2026-12-09',1),('hemograma-diferencial',3,5,'2026-12-09',1),('hemograma-diferencial',5,5,'2026-12-09',1),
('eritrosedimentacion',3,5,'2026-12-09',1),
('ultrasonido-abdominal',1,5,'2026-12-09',1),('ultrasonido-abdominal',2,5,'2026-12-09',1),('ultrasonido-abdominal',3,5,'2026-12-09',1),('ultrasonido-abdominal',4,5,'2026-12-09',1),('ultrasonido-abdominal',5,5,'2026-12-09',1),
('ultrasonido-transfontanelar',2,5,'2026-12-09',1),('ultrasonido-transfontanelar',3,5,'2026-12-09',1),('ultrasonido-transfontanelar',4,5,'2026-12-09',1);
