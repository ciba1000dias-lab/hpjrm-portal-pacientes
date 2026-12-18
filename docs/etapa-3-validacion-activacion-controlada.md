# Etapa 3. Validación y activación controlada

## Estado de esta entrega

Esta etapa queda preparada técnicamente, pero NO activada. No se aplicaron migraciones en D1, no se desplegó el Worker, no se configuraron secretos, no se instaló Apps Script, no se crearon activadores y no se enviaron correos reales.

Las reservas públicas deben permanecer desactivadas (`PUBLIC_BOOKING_ENABLED=false` en Worker y D1).

## Preflight administrativo de solo lectura

Endpoint incorporado:

`GET /api/admin/operational/readiness`

Requiere sesión administrativa válida y contraseña actualizada. Devuelve únicamente indicadores booleanos, componentes ausentes y bloqueos. No expone valores secretos, direcciones de remitentes ni datos de pacientes. No cambia estados, no activa servicios y no envía comunicaciones.

Comprueba:
- presencia de tablas para desafíos de remitentes, outbox de correo, ofertas de reprogramación y auditoría;
- configuración de secretos necesarios, sin revelar sus valores;
- identidad institucional de salida;
- reservas públicas desactivadas simultáneamente en variable y D1;
- cuenta maestra verificada pero todavía inactiva.

El endpoint no puede comprobar por sí solo la existencia de un backup válido, la configuración del Cron de Cloudflare, la instalación y el trigger de Apps Script ni la revisión exacta desplegada. Estos controles requieren comprobación externa y evidencia documentada.

## Pendientes heredados que bloquean el cierre completo de etapa 2

Funciones de etapa 2 ahora incorporadas en la rama:
- Entrega idempotente de ofertas familiares por correo o Telegram, recuperando contactos desde el bloque cifrado y sin guardar destinatarios en la cola.
- Resumen diario del Puesto de Mando y alertas técnicas deduplicadas, sin datos clínicos ni personales, dirigidas solo a `OPERATIONAL_ALERT_EMAIL` configurado.
- Backoff exponencial persistente, circuit breaker y presupuesto diario de 300 mensajes en el relay Gmail.
- Pruebas de regresión añadidas para estas funciones. La ejecución CI y las pruebas integrales con servicios externos siguen pendientes de evidencia.

La etapa 2 está funcionalmente ampliada en código, pero no se declara validada ni lista para producción hasta que CI y pruebas integrales aisladas estén aprobadas.

## Puertas obligatorias antes de activar

### Puerta 1. Revisión del código
- PR de etapa 1 y PR de etapa 2 revisadas y fusionadas en el orden correcto.
- CI completa en verde, incluyendo sintaxis, pruebas de lógica y ejecución de todas las migraciones sobre SQLite limpio.
- Revisión manual de cambios, dependencias, permisos, CORS, autenticación, límites de entrada y tratamiento de errores.
- Ninguna vulnerabilidad crítica o alta pendiente.

### Puerta 2. Protección de datos y recuperación
- Backup íntegro de D1 previo a migraciones, con fecha, tamaño y comprobación de integridad.
- Prueba documentada de restauración en una base separada.
- Confirmar que no se incorporan nombres de pacientes, diagnósticos, fechas de nacimiento, números de HC ni cuerpos completos de correos al registro operativo.
- Verificar retención y acceso mínimo a auditoría, inbox y outbox.
- Definir procedimiento de parada y rollback.

### Puerta 3. Configuración
- Aplicar migraciones solo tras autorización expresa, en orden y con backup confirmado.
- Configurar secretos desde el panel seguro de Cloudflare; nunca desde GitHub ni desde el código.
- Confirmar que los endpoints de Gmail relay corresponden al entorno previsto y utilizan HTTPS.
- Confirmar límites de cuota, máximo por lote, reintentos y comportamiento de parada.
- Revisar que el Cron de Cloudflare y el trigger de Apps Script estén ausentes hasta autorización específica.

### Puerta 4. Pruebas aisladas
- Utilizar buzones de prueba y remitentes ficticios, nunca familias ni agendas productivas.
- Verificar autenticación SPF/DKIM/DMARC, desafío de un solo uso, caducidad, límite de intentos, activación y revocación.
- Probar mensajes duplicados, remitentes no autorizados, permisos insuficientes, alcance de servicio y texto ambiguo.
- Confirmar acuses y aclaraciones idempotentes, sin reproducir el mensaje original.
- Probar caída del relay, cuota agotada, errores 4xx/5xx, reintentos y mensajes atascados.
- Confirmar que ningún correo genera ejecución automática de cambios de agenda.

### Puerta 5. Activación progresiva
- Activar primero solo la recepción en entorno de pruebas, con remitentes de prueba.
- Revisar auditoría y outbox antes de permitir notificaciones.
- Activar el envío solo después de comprobar destinatarios, plantillas y límites.
- Incorporar remitentes institucionales reales únicamente después de verificación independiente y aprobación explícita.
- La ejecución de cambios en agendas requiere una decisión futura independiente. La aprobación de una propuesta no autoriza su ejecución automática.
- Mantener las reservas públicas desactivadas hasta una autorización institucional distinta.

## Condiciones de parada inmediata

Detener el proceso ante:
- discrepancia en backup o restauración;
- migración parcial o estado incierto de D1;
- error de autenticación o secretos;
- mensajes duplicados o notificaciones no idempotentes;
- correo dirigido a destinatario inesperado;
- fuga de datos personales o clínicos;
- cuota agotada o reintentos fuera de control;
- cualquier cambio no autorizado de agenda o turno.

## Evidencia de cierre requerida

Cada puerta debe registrar fecha, responsable, resultado, evidencia y autorización. La activación no se considera completada por la mera existencia de un endpoint o un despliegue. Se exige prueba integral y aprobación humana documentada.

## Estado al preparar esta etapa

- Preflight de solo lectura incorporado al Worker.
- Respuestas institucionales cerradas y outbox idempotente incorporadas.
- Migraciones 0016, 0017 y 0018 preparadas, no aplicadas a D1.
- GitHub Actions run 271, commit `dfd44a0d4a75e7eeb8e5e5059a678756f182dd43`: validación de sintaxis, pruebas automatizadas, migraciones SQLite y scripts HTML aprobadas.
- No se ha desplegado ni activado ningún componente productivo.
- PR #26 y PR #27 permanecen abiertas; la PR #27 depende de la rama de etapa 1.


## Actualización de seguridad de entregas

Las migraciones preparadas en las ramas de desarrollo abarcan 0015-0018: 0015 crea las ofertas de reprogramación; 0016 incorpora verificación de remitentes; 0017 añade la outbox de correo institucional; 0018 añade las colas de entrega, resumen y alertas. Ninguna se considera aplicada a D1 productiva.

Las cuatro outboxes admiten el estado `uncertain`. Si un proveedor externo pudo aceptar un mensaje pero el Worker no pudo confirmar el resultado, o si una fila permanece en `sending` más de diez minutos, el sistema la pone en cuarentena y no la reenvía automáticamente. El preflight bloquea el cierre mientras existan filas inciertas o no pueda consultar esos estados. El resumen diario también informa el total de entregas inciertas.

**Estado actualizado:** la API administrativa de conciliación ya está desarrollada en la PR #28. Permite listar entregas inciertas y, con sesión maestra y autorización explícita, confirmar, mantener en cuarentena o autorizar un único reintento. La ruta permanece deshabilitada por defecto. No se deben cambiar estados ni reencolar filas mediante SQL manual.

## Evidencia técnica vigente

La validación técnica más reciente está documentada abajo: run 392, con 53/53 pruebas principales, 19/19 pruebas SQLite y D1 local/Worker real ejecutados satisfactoriamente.

La PR #26 continúa abierta y en borrador; la PR #27 continúa abierta y en borrador y depende de la #26. No se ha autorizado ni realizado despliegue, migración, instalación de activadores o comunicación real.


### Bloqueo adicional de conciliación
La migración 0019 y la conciliación administrativa ya fueron probadas en SQLite y en el runtime local D1/Miniflare (run 392). El siguiente bloqueo antes de un piloto es la configuración y validación externa en un entorno Cloudflare aislado, junto con respaldo/restauración y pruebas Gmail/Telegram. El preflight verifica la presencia de `admin_retry_count` en las cuatro colas. Ninguna fila incierta puede resolverse por SQL manual. La bandera de conciliación permanece apagada y no se han enviado comunicaciones reales.


## Validación D1 local y Worker (18 de diciembre de 2026)

Se añadió el script scripts/validate-d1-local.sh al workflow. Usa Wrangler 4.176.0 y Miniflare, crea un almacenamiento D1 efímero, carga database/schema.sql, ejecuta secuencialmente las migraciones disponibles 0003-0019 y arranca worker/src/index.js con la vinculación D1 local. No usa credenciales Cloudflare, no establece una vinculación remota y elimina la configuración y los datos temporales al terminar.

GitHub Actions run 392, ID 50251830120, HEAD 6083d21667ff32b1df2b740b7bb85db8a8c899df: **success**. Se ejecutaron correctamente:
- 53/53 pruebas de la suite principal.
- 19/19 pruebas SQLite de conciliación.
- Esquema base y 88 sentencias de migración mediante D1 local/Miniflare.
- Arranque del Worker y comprobación HTTP de /api/health y /api/services.
- Confirmación de public_booking_enabled=false.
- Confirmación de que la API de conciliación responde 404 mientras su bandera permanece deshabilitada.
- Validación de sintaxis, esquema y scripts inline.

Esta prueba ejecuta el Worker en el runtime local de Cloudflare y consulta D1 local. No equivale a una prueba contra la D1 remota productiva ni demuestra el envío con Gmail o Telegram. No aplica cambios a la cuenta Cloudflare institucional, no usa pacientes ni agendas reales y no despliega el Worker.

La API de conciliación ya está desarrollada en la rama dependiente #28. Su activación permanece bloqueada por defecto y requiere migraciones, configuración y autorización independiente en un entorno aislado.


### Contrato del relay Gmail probado sin proveedor real

En GitHub Actions run 407 se ejecutaron 7/7 pruebas del relay Apps Script con APIs simuladas. Se verificaron el criterio de aceptación HTTP 202, la no aceptación de HTTP 200, el circuit breaker, el límite diario, el bloqueo concurrente y que la instalación del trigger sea una acción explícita. No hubo acceso a Gmail real ni envío de mensajes. La validación externa OAuth/Gmail continúa pendiente de una cuenta institucional autorizada y un buzón de pruebas.


### Prueba integral de ingestión institucional (run 417)

Se probó el endpoint real del Worker contra D1 local/Miniflare con un remitente y servicio sintéticos. Run 417, commit `2b6ad873f6a512ad9b726536939f8e68fd75cdaa`: **success**. El secreto incorrecto recibió 401; una orden inequívoca de remitente autorizado quedó en estado `simulated` y registró una acción; la repetición del mismo mensaje se identificó como duplicado; un remitente desconocido quedó como `unauthorized` sin acción. El sistema mantuvo las reservas públicas apagadas y la conciliación deshabilitada.

El test no ejecuta operaciones ni notificaciones. La respuesta institucional queda en outbox, sin procesamiento programado en esta prueba. No se utilizó Gmail real, no hubo envío ni acceso a datos clínicos.
