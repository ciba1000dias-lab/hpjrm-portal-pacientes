# Agenda y confirmaciones · especificación funcional V1

## Objetivo

Convertir el calendario demostrativo en una agenda institucional real, sin mostrar cupos ficticios ni confirmar solicitudes antes de que el servidor reserve el cupo.

## Experiencia de la familia

1. Elegir consulta o examen.
2. Consultar un calendario de seis meses. Cada fecha tendrá un estado inequívoco: disponible, pocos cupos, completo, no laborable o agenda no publicada.
3. Elegir fecha. Cuando el servicio tenga agenda por fecha, mostrar solo la hora de referencia de las 08:00; no inventar intervalos.
4. Completar los datos mínimos que apruebe el hospital.
5. Revisar una ficha previa: servicio, objetivo, fecha, hora de referencia, lugar, preparación validada, documentos que debe llevar, aviso de posibles demoras y condiciones de cancelación.
6. Confirmar. El servidor comprueba de nuevo el cupo y responde con código único, comprobante imprimible y estado confirmado.
7. Si el cupo se agotó entre la consulta y la confirmación, no confirmar: informar que ya no está disponible y ofrecer volver al calendario.

## Estados del calendario

- **Disponible:** la agenda está publicada y quedan cupos.
- **Pocos cupos:** umbral configurable por el hospital; no fijar uno sin validación.
- **Completo:** capacidad alcanzada.
- **No laborable:** día fuera de las reglas o cerrado por decisión del servicio.
- **No publicado:** el servicio aún no ha liberado agenda para esa fecha.

No mostrar un día como disponible solo porque sea el día habitual semanal. Las reglas semanales determinan fechas elegibles; la disponibilidad depende además de cupos activos, cierres y reservas confirmadas.

## Reglas de agenda

- Ventana móvil de seis meses naturales.
- Reglas semanales configurables por servicio y vigencia; no generar agendas manuales día a día.
- Capacidad diaria configurable. Las cifras del catálogo son planificación inicial, no garantía de que se abra cada agenda.
- Modalidad por fecha: hora de referencia 08:00 a. m.; sin intervalos ficticios.
- Modalidad por hora: solo tras aprobación formal de duración, intervalo, hora inicial/final y pausas.
- Archivo, confección de HC: seis horarios de diez minutos desde las 10:00 a. m. (10:00–10:50), pero días de atención pendientes de confirmación. No activar todavía.
- Los servicios podrán suspender o cerrar fechas sin borrar el historial de reservas.

## Confirmación y concurrencia

La consulta de disponibilidad es orientativa; la reserva se decide en el servidor.

La operación de confirmación debe:
- exigir clave de idempotencia para evitar duplicados por reintentos de red;
- ejecutar una inserción condicional que solo tenga éxito si el número de reservas activas es menor que la capacidad vigente;
- usar una transacción/operación atómica de base de datos;
- devolver el mismo resultado ante el reenvío de la misma clave;
- crear el código de seguimiento con entropía criptográfica suficiente y guardar solo su hash;
- conservar instantánea del nombre e instrucciones del servicio para que el comprobante refleje lo que se informó al reservar;
- registrar cancelaciones y cambios sin eliminar el historial.

No emitir código de confirmación ni estado confirmado hasta que la escritura de la reserva haya concluido correctamente.

## Ficha informativa y comprobante

Cada servicio tendrá campos revisables por responsables institucionales:
- qué servicio se brinda y para qué se solicita;
- quién debe acudir;
- lugar exacto dentro del hospital (pendiente de completar por cada servicio);
- fecha y hora;
- documentos/indicaciones que debe llevar;
- preparación previa, solo si está validada por el servicio responsable;
- duración estimada, solo si está oficialmente definida;
- condiciones de cancelación/reprogramación;
- aviso institucional de posibles demoras.

### Preparaciones pendientes

- Eritrosedimentación: existe indicación de ayuno, pero duración y excepciones pendientes de validación por Laboratorio.
- Hemograma: preparación por confirmar con Laboratorio; no publicar ayuno no validado.
- Lámina periférica: preparación por confirmar.
- Ultrasonido abdominal: instrucciones según edad/protocolo, pendientes de validación.
- Ultrasonido transfontanelar: instrucciones pendientes de validación.

## Datos mínimos y privacidad

Propuesta inicial sujeta a aprobación institucional: nombre del niño, fecha de nacimiento y nombre del adulto responsable. No solicitar CI, diagnóstico, número de historia clínica ni resultados para reservar turnos de consulta/exámenes. No exigir teléfono o correo en V1. Los documentos clínicos no se entregarán mediante el código de seguimiento.

El código de seguimiento debe ser aleatorio, no derivado del nombre, fecha de nacimiento o CI. Para consultas públicas se devolverá información administrativa mínima y no se expondrán datos identificables en URLs o registros de analítica.

## Contrato de API propuesto

- `GET /api/services`: catálogo público de servicios activos.
- `GET /api/services/:id/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD`: estados diarios y cupos restantes; sin información de otros pacientes.
- `POST /api/appointments`: solicita/reserva fecha con clave de idempotencia. Solo responde confirmado si la operación atómica tuvo éxito.
- `GET /api/requests/:trackingCode`: consulta administrativa mínima, con verificación adicional si la evaluación de seguridad la exige.
- `POST /api/requests/:trackingCode/cancel`: solicita cancelación conforme a la política aprobada.
- `POST /api/support-requests`: crea una comunicación y devuelve su código de seguimiento.

Las rutas son una propuesta de contrato, no endpoints ya desplegados.

## Criterios de aceptación antes de producción

- Dos solicitudes simultáneas para el último cupo: exactamente una puede confirmarse.
- Reintento de la misma solicitud: no crea una segunda reserva.
- Servicio cerrado o fecha fuera de regla: no permite reservar.
- Fecha pasada: no permite reservar.
- Agenda no publicada: no permite reservar.
- Cancelación válida: libera capacidad sin borrar trazabilidad.
- Código aleatorio: no permite enumerar solicitudes.
- Preparación no validada: aparece como pendiente de confirmación, nunca como instrucción definitiva.
- Pruebas con datos ficticios; revisión institucional de privacidad, seguridad y accesibilidad.
