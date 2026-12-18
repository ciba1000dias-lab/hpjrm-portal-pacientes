# Reprogramación de turnos por ausencia de especialista · v1

## Alcance de esta implementación

La etapa 1.3 incorpora el ciclo central de oferta y respuesta familiar, todavía en modo de desarrollo:

1. El administrador revisa una simulación de ausencia previamente aprobada.
2. Desde el panel operativo genera ofertas individuales para los turnos con capacidad de reubicación.
3. Cada oferta conserva fecha/hora original, fecha/hora propuesta, vencimiento y un token de respuesta.
4. La familia abre `reprogramacion.html?token=...` y puede aceptar o rechazar.
5. La aceptación mueve el turno existente, registra el historial, finaliza la oferta, crea auditoría y encola la notificación de turno reprogramado dentro de un lote D1.
6. La cancelación cambia el estado del turno a cancelado y encola su aviso; el vencimiento deja intacto el turno original.

## Rutas

- `POST /api/admin/operational/actions/:id/create-reschedule-offers`: requiere sesión administrativa. Recalcula el plan y crea las ofertas asignables.
- `GET /api/family/reschedule-offers/:token`: consulta el estado y los datos mínimos de la propuesta.
- `POST /api/family/reschedule-offers/:token`: recibe `{"decision":"accepted"}` o `{"decision":"cancelled"}`.

## Seguridad

- `RESCHEDULE_OFFER_SECRET`: secreto aleatorio de alta entropía, mínimo 32 caracteres. Se utiliza HMAC-SHA-256 para generar tokens no predecibles y estables ante reintentos.
- D1 conserva únicamente el hash SHA-256 del token.
- Los enlaces son bearer links, personales y de un solo uso lógico: una vez decidida la oferta, no admiten decisiones contradictorias.
- La aceptación comprueba que la cita siga confirmada, que no haya cambiado su fecha/hora de origen, que exista una regla de agenda vigente, que el servicio no esté cerrado y que permanezca capacidad.
- La actualización del turno, el historial, el estado final de la oferta, la auditoría y la cola de notificación se ejecutan en un lote D1.
- La página elimina el token de la barra de direcciones después de leerlo y solicita la API sin caché ni referente.
- No se incluyen nombres, diagnósticos ni datos clínicos en las respuestas públicas.

## Configuración pendiente para la etapa 2

- Crear y guardar `RESCHEDULE_OFFER_SECRET` como secreto del Worker de desarrollo.
- Automatizar el envío de los enlaces mediante el canal de contacto cifrado de cada familia (correo/Telegram).
- Configurar el trigger Cron de Cloudflare para ejecutar el handler programado que vence ofertas caducadas y procesa la cola de notificaciones.
- Añadir resumen diario, reintentos y alertas de fallos de notificación.
- Verificar el flujo de punta a punta en entorno de pruebas.

## Límites operativos

- Esta implementación no se ha desplegado ni activado en producción.
- La migración `0015_appointment_reschedule_offers.sql` no se ha aplicado a D1.
- La generación de enlaces no envía correos ni mensajes. El panel deja los enlaces disponibles para la fase de integración institucional.
- Las reservas públicas permanecen deshabilitadas.
- No se han modificado turnos reales ni se han enviado comunicaciones a familias.
