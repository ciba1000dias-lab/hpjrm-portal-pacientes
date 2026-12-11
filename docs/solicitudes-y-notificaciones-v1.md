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

Secretos del Worker: `PII_ENCRYPTION_KEY`, `TRACKING_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `GMAIL_RELAY_SECRET`. Variables no secretas: `TELEGRAM_BOT_USERNAME`, `EMAIL_FROM=docenciahpjrm@gmail.com`, `GMAIL_RELAY_URL`, `PUBLIC_ORIGIN`. El correo se enviará mediante el puente de Google Apps Script ubicado en `integrations/google-apps-script/GmailRelay.gs`. El puente debe desplegarse como aplicación web ejecutada por la cuenta institucional y validar un secreto compartido. Para evitar editar código en el móvil, el repositorio incorpora un flujo manual de GitHub Actions basado en `clasp`; requiere un proyecto Apps Script vacío, OAuth autorizado por la cuenta institucional y los secretos `GAS_SCRIPT_ID` y `CLASP_CREDENTIALS` en GitHub Actions. Nunca guardar el secreto en GitHub.

### Configuración del puente Gmail

1. Abrir Google Apps Script con la cuenta `docenciahpjrm@gmail.com`.
2. Crear un proyecto nuevo y copiar el contenido de `integrations/google-apps-script/GmailRelay.gs` en el archivo `Code.gs`.
3. En Configuración del proyecto > Propiedades de secuencia, crear:
   - `HPJRM_RELAY_SECRET`: secreto aleatorio de al menos 32 bytes, idéntico al secreto del Worker.
   - `HPJRM_EXPECTED_SENDER`: `docenciahpjrm@gmail.com`.
4. No ejecutar `doPost` manualmente: solo responde a solicitudes HTTP POST. La autorización OAuth debe incluir el permiso de envío de correo y la lectura de identidad de la cuenta.
5. Implementar > Nueva implementación > Aplicación web:
   - Ejecutar como: yo (`docenciahpjrm@gmail.com`).
   - Quién tiene acceso: cualquiera, si la política de Google lo permite. El secreto compartido es obligatorio porque el Worker debe poder invocarla sin iniciar sesión.
6. Copiar la URL terminada en `/exec` y configurarla como `GMAIL_RELAY_URL` en el Worker.
7. Guardar el mismo secreto como secreto `GMAIL_RELAY_SECRET` en Cloudflare y establecer `EMAIL_FROM=docenciahpjrm@gmail.com`.
8. Probar primero con un correo de prueba controlado. No activar reservas públicas hasta comprobar recepción, remitente, filtros y reintentos.

El puente no acepta direcciones de remitente arbitrarias: comprueba que la implementación se ejecute bajo la cuenta institucional y que el remitente solicitado coincida con ella. No registra cuerpos, destinatarios ni datos personales. El alias `docenciahpjrm+informatizacion_institucional@gmail.com` se reserva como destino de avisos institucionales (por ejemplo, solicitudes de Soporte), no como cuenta independiente. La recepción de solicitudes de Soporte aún requiere implementar el formulario y su endpoint; esta integración solo deja preparado el canal de correo.

## Estado de implementación · staging

- Migraciones 0003_family_notifications.sql y 0004_archive_daily_limit.sql aplicadas a D1 de desarrollo.
- Worker de staging actualizado con módulos de solicitudes privadas, Telegram, seguimiento, cancelación/reprogramación y cola de notificaciones.
- Secreto de cifrado de datos personales creado en Cloudflare; la clave no se almacena en el repositorio.
- Cron horario configurado para procesar la cola y generar recordatorios del día anterior.
- PUBLIC_BOOKING_ENABLED=false: las solicitudes públicas siguen bloqueadas.
- El Worker aún no tiene configurado un bot institucional (faltan token y nombre de usuario de Telegram).
- Se añadió al código del Worker el adaptador para enviar correos mediante Google Apps Script. El puente debe copiarse, desplegarse y autorizarse desde la cuenta institucional; aún faltan su URL y el secreto compartido en Cloudflare. El correo no está operativo hasta completar esa configuración y una prueba real controlada.
- Falta una interfaz de revisión interna protegida para que Archivo apruebe/rechace resúmenes. No se creará un endpoint administrativo público.
- La base D1 de desarrollo está ubicada en Europa occidental (WEUR). No introducir datos reales de pacientes hasta que la institución autorice el tratamiento y se revise la transferencia internacional y el marco de protección de datos.

Este estado no equivale a producción ni autoriza a recoger información real.
