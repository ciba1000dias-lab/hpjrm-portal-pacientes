# HPJRM en línea – Portal de Pacientes y Familias

Portal digital del Hospital Pediátrico Docente José Ramón Martínez Álvarez (HPJRM), Guanajay, Artemisa, Cuba.

**Identidad institucional:** Guardianes de la Salud de los niños Artemiseños.

## Propósito

Facilitar que madres, padres y familiares puedan gestionar servicios administrativos y solicitar turnos desde sus teléfonos, reduciendo desplazamientos innecesarios al hospital.

## Alcance de la versión inicial

El portal está dirigido exclusivamente a pacientes y familias. No es un sistema interno para trabajadores ni sustituye la atención presencial o los servicios de urgencias.

### 1. Turnos para consultas médicas

| Especialidad | Día de atención | Cupos diarios |
| --- | --- | ---: |
| Oftalmología | Lunes a viernes | 5 |
| Psiquiatría | Jueves | 5 |
| Psicología | Martes | 3 |
| Otorrinolaringología | Miércoles | 5 |
| Dermatología | Miércoles | 5 |
| Gastroenterología | Jueves | 5 |
| Neurología | Viernes | 5 |
| Inmunología | Viernes | 5 |
| Fisiatría | Viernes | 5 |

### 2. Turnos para exámenes complementarios

| Examen | Día de atención | Cupos |
| --- | --- | ---: |
| Lámina periférica | Miércoles | 5 |
| Hemograma con diferencial | Lunes, miércoles y viernes | 5 por día |
| Eritrosedimentación | Miércoles | 5 |
| Ultrasonido abdominal | Lunes a viernes | 5 por día |
| Ultrasonido transfontanelar | Martes, miércoles y jueves | 5 por día |

Los cupos son parámetros de planificación y no constituyen una garantía de disponibilidad. Las instrucciones de preparación se publicarán únicamente después de ser validadas por el servicio responsable.

### 3. Archivo

- **Solicitud de confección de historia clínica:** destinada únicamente a familias que declaren expresamente que el niño no tiene historia clínica. Se planifican seis turnos diarios de diez minutos, desde las 10:00 a. m. Los días de atención deben confirmarse institucionalmente.
- **Solicitud de resumen de historia clínica:** plazo de referencia de 15 días hábiles y entrega presencial en el Departamento de Archivo. El procedimiento de solicitud y sus requisitos deberán validarse antes de habilitar el servicio.

Si el niño ha estado ingresado en el hospital, se considera que ya tiene historia clínica. La referencia de fecha de nacimiento derivada de los primeros seis dígitos del carné de identidad no es un identificador único y nunca se utilizará como clave de autenticación.

### 4. Consultar mis solicitudes

El acceso será público y sin creación de cuentas. Cada trámite completado generará un código único de seguimiento y un comprobante para conservar. La consulta mostrará únicamente información administrativa mínima. El código no dará acceso a documentos clínicos.

### 5. Soporte y retroalimentación

- Consultas administrativas sobre trámites.
- Quejas y reclamaciones.
- Sugerencias.
- Reconocimientos y agradecimientos.
- Reporte de dificultades durante la atención o la gestión de turnos.
- Solicitud de contacto institucional.
- Encuesta voluntaria de satisfacción.
- Consulta de reclamaciones anteriores mediante código de seguimiento.

Cada comunicación tendrá un código de seguimiento y trazabilidad institucional. Este canal no es para urgencias médicas.

## Reglas generales de turnos

- El horizonte de planificación será de seis meses naturales.
- La disponibilidad se calculará a partir de reglas configurables por servicio.
- Cuando no exista un horario específico aprobado, las 8:00 a. m. serán la hora de referencia; no se inferirán intervalos ni horarios de cierre.
- Solo se asignarán horas individuales cuando exista una agenda horaria aprobada.
- La confección de historias clínicas tendrá los seis horarios de diez minutos descritos anteriormente, una vez confirmados sus días de atención.
- Una reserva solo se considerará confirmada después de que el servidor acepte la operación y reserve el cupo de forma segura.
- Se deberán prevenir reservas duplicadas y conservar el historial de cancelaciones y cambios.

**Aviso obligatorio para los turnos:**

> IMPORTANTE: La hora indicada corresponde al horario de referencia programado para su atención. Debido a las dificultades técnicas, materiales y organizativas que pueden presentarse como consecuencia de la situación actual del país, podrían producirse demoras en la prestación del servicio. Agradecemos su comprensión.

## Privacidad y seguridad

- El acceso público no exigirá cuenta, contraseña, teléfono ni correo electrónico.
- No se almacenarán historias clínicas completas ni resultados clínicos en el portal público.
- El repositorio público no contendrá datos personales, datos de pacientes, credenciales, claves, tokens ni documentos clínicos.
- Cualquier índice administrativo interno de pacientes deberá mantenerse separado del portal público, contar con autorización institucional y aplicar controles de acceso, auditoría y revisión humana.
- Los posibles duplicados se marcarán para revisión; nunca se fusionarán automáticamente registros dudosos.
- La ausencia de un registro en un índice digital no significa que no exista una historia clínica física.
- La entrega de documentos requerirá verificación presencial de identidad y representación conforme al procedimiento institucional.

## Límites del servicio

El portal no sustituye la evaluación médica, no ofrece interpretación automatizada de resultados ni permite acceder públicamente a historias clínicas. Ante una emergencia, la familia debe acudir al servicio de urgencias o solicitar asistencia de emergencia; no debe esperar respuesta del portal.

## Principios de desarrollo

- Diseño móvil primero, adaptable y de bajo consumo de datos.
- Interfaz clara, accesible y de identidad institucional sobria.
- Funcionamiento tolerante a conexiones inestables.
- Coste nulo o muy bajo y tecnologías mantenibles.
- Protección de datos desde el diseño.
- Separación entre la experiencia pública y cualquier futura herramienta administrativa interna.
- No habilitar operaciones reales con datos de pacientes hasta contar con autorización institucional y revisión de seguridad y privacidad.

## Estado del proyecto

Repositorio creado desde cero. Este documento define el alcance funcional inicial. La arquitectura, el stack tecnológico y la estructura de carpetas se decidirán y documentarán antes de implementar el backend y las reservas reales.


## Prototipo visual inicial

El archivo `index.html` contiene la interfaz móvil del portal. El catálogo de 16 servicios se carga directamente desde `GET /api/services`, incluyendo consultas, exámenes y las dos gestiones de Archivo. Al seleccionar un servicio, la interfaz consulta `GET /api/calendar` para el horizonte de seis meses y solo habilita fechas que el servidor devuelva expresamente como disponibles. La ficha utiliza las descripciones, instrucciones, modalidad y hora de referencia devueltas por la API.

**Modo actual: staging.** La interfaz está conectada al backend de pruebas. Los servicios siguen inactivos, por lo que las agendas aparecen como no publicadas. El resumen previo solo se muestra si el servidor informa una fecha disponible; no crea reservas. No se envían datos personales de pacientes y no existe todavía un flujo público de confirmación.



## Siguiente etapa técnica

- `docs/agenda-y-confirmaciones-v1.md`: especificación del calendario de seis meses, estados de disponibilidad, confirmación transaccional, códigos de seguimiento, información previa y criterios de aceptación.
- `database/schema.sql`: esquema relacional inicial de referencia, sin datos reales.

El esquema SQL es una base de diseño compatible con SQLite; todavía no está conectado a una base de datos ni desplegado. La selección definitiva del proveedor de backend se hará después de comprobar acceso, disponibilidad, coste y condiciones de operación desde Cuba.


## Backend inicial (entorno de pruebas desplegado)

- `worker/src/index.js`: API inicial para salud del servicio, catálogo, calendario y creación de reservas.
- `database/migrations/0001_initial.sql`: esquema relacional inicial.
- La API no almacena nombres de menores, fechas de nacimiento, CI, historias clínicas ni diagnósticos.
- Los 16 servicios permanecen inactivos hasta su habilitación institucional. Se cargaron 26 reglas semanales de referencia, pero no publican disponibilidad mientras el servicio siga inactivo.
- El código de seguimiento se genera con aleatoriedad criptográfica y solo se conserva su hash; se devuelve una vez al confirmar.
- La reserva se intenta con una única sentencia SQL condicional y claves de idempotencia.

Se creó una base D1 independiente llamada `hpjrm-portal-pacientes-dev` en la región de Europa occidental y se desplegó el Worker `hpjrm-portal-pacientes-api-dev` como entorno de pruebas. La base contiene 16 servicios y 26 reglas semanales; los 16 servicios están inactivos y hay cero reservas. El secreto de seguimiento está almacenado como secreto del Worker, no en el repositorio. La reserva pública permanece bloqueada mediante `PUBLIC_BOOKING_ENABLED=false`. No se han introducido datos reales de pacientes. La ejecución pública del endpoint todavía requiere prueba externa desde un navegador y revisión de seguridad antes de considerarse validada.


### Endpoint de pruebas

- API: https://hpjrm-portal-pacientes-api-dev.ciba-1000dias-125.workers.dev
- Comprobación: `GET /api/health`
- Catálogo: `GET /api/services`
- Calendario: `GET /api/calendar?service=ID&from=AAAA-MM-DD&to=AAAA-MM-DD`
- Las reservas responden con error 503 mientras el interruptor de publicación permanezca desactivado.

## Reservas familiares y notificaciones (PR #2)

- assets/solicitudes.js conecta la agenda con formularios de reserva y solicitudes de Archivo.
- Los formularios recogen datos del paciente, persona responsable, correo de notificación, consentimiento y, para consultas médicas, motivo y remisión.
- Los datos identificativos se cifran antes de guardarse. El código de seguimiento se entrega a la familia y se conserva como hash.
- El número de historia clínica, cuando la familia lo conoce, se cifra y se incorpora a un catálogo deduplicado mediante HMAC; no se almacena en texto claro.
- Confirmaciones, cancelaciones, reprogramaciones y recordatorios utilizan el relay institucional de Gmail y la plantilla HTML común con logotipo y lema.
- La solicitud de resumen de historia clínica queda pendiente de revisión por Archivo. La confección de HC solo se ofrece cuando la familia confirma que no existe una historia previa.
- La confección de HC utiliza seis horarios de diez minutos desde las 10:00 a. m. Los días de atención deben configurarse en service_schedule_rules antes de publicar su agenda.
- Los servicios sin ayuno usan 10:00 a. m. como hora de referencia. Eritrosedimentación y ultrasonido abdominal conservan 08:00 a. m. por su preparación con ayuno.
- Las migraciones 0005_fixed_slot_uniqueness.sql, 0006_service_reference_times.sql y 0007_family_hc_catalog.sql protegen los cupos fijos, alinean horarios y crean el catálogo cifrado de HC.
- La publicación de reservas continúa bloqueada con PUBLIC_BOOKING_ENABLED=false. El Worker de staging está actualizado; la interfaz y las reservas no se consideran listas para producción hasta completar las pruebas de correo y reserva.
