# Solicitudes familiares, notificaciones y Telegram

## Decisiones funcionales aprobadas

- Cada reserva exige un canal de notificación confirmado: correo electrónico o Telegram vinculado.
- El correo es la vía preferente; Telegram permite atender a familias que no disponen de correo.
- El teléfono es opcional y no sustituye el vínculo Telegram.
- Consultas médicas y exámenes: reserva automática tras validar los datos, la remisión obligatoria para consultas y el cupo en una operación condicionada.
- Confirmación automática al reservar; recordatorio el día natural anterior, por el mismo canal.
- Cancelación y reprogramación: código de seguimiento más fecha de nacimiento como verificación adicional.
- Resumen de historia clínica: solicitud recibida y pendiente de revisión de Archivo. No se confirma como turno. Si procede, el plazo de 15 días hábiles comienza en la fecha de aprobación comunicada por Archivo.
- Confección de historia clínica: agenda de seis turnos de diez minutos, lunes a jueves desde las 10:00, solo cuando se publique la agenda y se confirme que no existe historia previa.

## Datos familiares

Nombre y apellidos, fecha de nacimiento, dirección particular, municipio, teléfono opcional y canal elegido se consideran datos personales. Para consultas se añaden motivo breve y declaración de remisión. Edad se calcula en la interfaz; no se almacena como dato fuente porque se deriva de la fecha de nacimiento.

Municipios: Bahía Honda, Mariel, Guanajay, Caimito, Bauta, Artemisa, San Antonio de los Baños, Güira de Melena, Alquízar, Candelaria, San Cristóbal y Otra provincia.

## Telegram

1. La familia solicita un vínculo temporal desde el portal.
2. El sistema crea un código aleatorio, guarda solo su hash y entrega un enlace profundo al bot.
3. La familia pulsa Iniciar en el bot.
4. El webhook valida el secreto configurado por Telegram y vincula el chat al código si no ha expirado.
5. La reserva recibe el código temporal; el servidor obtiene el chat_id vinculado. El navegador nunca puede declarar un chat_id arbitrario.
6. El vínculo expira si no se completa. Los códigos se consumen al usarse en una reserva.

El bot no puede iniciar conversaciones con usuarios que nunca lo han iniciado. El teléfono no habilita por sí solo el envío de mensajes.

## Seguridad obligatoria

- Cifrado de datos personales con AES-GCM antes de almacenarlos en D1; la clave vive exclusivamente como secreto del Worker.
- La API pública nunca devuelve el bloque personal cifrado ni lo incluye en listados/calendarios.
- CORS debe limitarse al origen público exacto del portal.
- Código de seguimiento de alta entropía, almacenado como hash; no sirve para consultar ni descargar documentos clínicos.
- Verificación adicional de fecha de nacimiento para cancelar o reprogramar.
- Auditoría sin nombres, teléfonos, correos, direcciones, motivos ni diagnósticos.
- Correos y mensajes Telegram con información administrativa mínima.
- Las notificaciones fallidas permanecen en cola para reintento y revisión; no se marcan como enviadas sin respuesta satisfactoria del proveedor.
- El recordatorio se cancela si el turno fue cancelado o reprogramado.
- No activar reservas reales ni recoger datos reales hasta completar la revisión de privacidad, autorización institucional, configuración de los secretos, pruebas y verificación del almacenamiento.

## Dependencias de infraestructura

Secretos del Worker: `PII_ENCRYPTION_KEY`, `TRACKING_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`. Variables no secretas: `TELEGRAM_BOT_USERNAME`, `EMAIL_FROM`, `PUBLIC_ORIGIN`. El envío de correo requiere dominio habilitado y binding de Cloudflare Email Sending (o proveedor transaccional autorizado). Los recordatorios requieren un Cron Trigger. No almacenar secretos en GitHub.

## Estado de implementación · staging

- Migraciones 0003_family_notifications.sql y 0004_archive_daily_limit.sql aplicadas a D1 de desarrollo.
- Worker de staging actualizado con módulos de solicitudes privadas, Telegram, seguimiento, cancelación/reprogramación y cola de notificaciones.
- Secreto de cifrado de datos personales creado en Cloudflare; la clave no se almacena en el repositorio.
- Cron horario configurado para procesar la cola y generar recordatorios del día anterior.
- PUBLIC_BOOKING_ENABLED=false: las solicitudes públicas siguen bloqueadas.
- El Worker aún no tiene configurado un bot institucional (faltan token y nombre de usuario de Telegram).
- El entorno Cloudflare consultado no tiene zonas DNS asociadas; por tanto, no se ha podido habilitar un dominio remitente de Email Sending. Cloudflare exige un dominio en su DNS y el plan Workers Free solo permite enviar a destinatarios previamente verificados; para enviar a familias se necesitará un plan compatible o un proveedor transaccional externo, además de un dominio remitente autorizado.
- Falta una interfaz de revisión interna protegida para que Archivo apruebe/rechace resúmenes. No se creará un endpoint administrativo público.
- La base D1 de desarrollo está ubicada en Europa occidental (WEUR). No introducir datos reales de pacientes hasta que la institución autorice el tratamiento y se revise la transferencia internacional y el marco de protección de datos.

Este estado no equivale a producción ni autoriza a recoger información real.
