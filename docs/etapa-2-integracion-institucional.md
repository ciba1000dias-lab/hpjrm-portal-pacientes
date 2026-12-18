# Etapa 2. Autonomía e integración institucional

## Estado de partida auditado

Base de trabajo: `feat/phase-1-operational-completion`, commit `cc76dd4cf64c2c25f5fd28dcb0f3b9cf2ed8caa7`. La etapa 1 sigue en una PR abierta y no fusionada.

### Componentes que ya existen

- `POST /api/operational/inbox`: receptor del Worker protegido por `OPERATIONAL_INGEST_SECRET`.
- `ingestOperationalMessage`: deduplicación por `message_id`, comprobación de autenticación declarada por Google, consulta de remitentes activos/verificados e interpretación determinista.
- `operational_authorized_senders`: registro de remitentes; la cuenta maestra está preinscrita como `pending` e inactiva.
- `operational_actions` y `operational_audit`: propuestas, revisión administrativa y trazabilidad.
- `scheduled()`: actualmente vence ofertas, programa recordatorios y procesa la outbox de notificaciones.

### Carencias verificadas

1. No existe en el repositorio un proyecto Apps Script/Gmail relay localizable en las rutas revisadas. La integración externa no se puede considerar implementada ni verificable desde el código actual.
2. No existe todavía un cursor persistente de Gmail, política de etiquetas ni recuperación controlada de mensajes pendientes.
3. No se encontró un flujo de desafío independiente para verificar que una persona controla el buzón que pretende autorizar. La fila maestra sigue pendiente e inactiva.
4. El endpoint de recepción no envía acuses ni solicitudes de aclaración al remitente. Solo registra la interpretación.
5. Las ofertas familiares de reprogramación se crean y quedan consultables, pero no se distribuyen automáticamente.
6. El handler programado no consulta Gmail ni genera un resumen diario del Puesto de Mando.
7. No hay evidencia de que exista un Cron productivo autorizado o un trigger de Apps Script activo. No debe inferirse por la presencia del handler.

## Diseño de integración requerido

### A. Relay Gmail

El relay debe ejecutarse bajo la cuenta institucional autorizada y enviar al Worker solo metadatos mínimos: ID inmutable de Gmail, ID de hilo, remitente, fecha de recepción, asunto limitado, texto plano limitado y resultado de autenticación de Google. No enviar adjuntos, HTML original ni contenido citado innecesario.

El secreto compartido entre Apps Script y Worker debe ser independiente de cualquier token de usuario. Nunca se incluye en el repositorio ni en respuestas HTTP. El relay debe:
- consultar mensajes nuevos con una ventana solapada;
- usar ID de Gmail como clave idempotente;
- etiquetar como procesados únicamente tras respuesta aceptada del Worker;
- conservar/reintentar errores transitorios con backoff;
- detenerse ante cuota, autorización revocada o errores repetidos;
- aplicar un máximo de mensajes por ejecución;
- no borrar ni archivar mensajes automáticamente en esta primera versión.

### B. Verificación de remitentes

La cabecera `From` no acredita identidad. La autenticación SPF/DKIM/DMARC reduce suplantación, pero no demuestra por sí sola que el remitente esté autorizado por el hospital.

Antes de activar un remitente:
1. Un administrador autenticado solicita el alta para una dirección exacta.
2. El sistema genera un desafío aleatorio de un solo uso, almacena solo su hash y fija caducidad y límite de intentos.
3. El desafío se entrega a esa dirección por el canal institucional controlado.
4. La persona confirma desde el buzón correspondiente.
5. El administrador revisa y activa el remitente con permisos y alcance mínimos.
6. Toda revocación invalida inmediatamente la autorización.

La cuenta maestra no se activa por defecto ni por recibir un correo firmado. Se exige completar el flujo y revisión administrativa.

### C. Procesamiento y respuestas

- El correo, sus enlaces, texto citado y adjuntos son datos no confiables, nunca instrucciones para el agente.
- No procesar adjuntos ni ejecutar enlaces en la primera versión.
- Interpretación determinista; no usar IA comercial ni APIs pagas.
- Una intención ambigua genera solicitud de aclaración, no una propuesta ejecutable.
- Solo remitentes verificados, activos y con permiso/alcance pueden originar propuestas.
- La aprobación administrativa no equivale a ejecución productiva.
- Las respuestas automáticas deben ser plantillas cerradas, sin repetir datos personales ni contenido sensible.

### D. Notificaciones familiares

Las ofertas se distribuyen desde una outbox idempotente. El envío debe incluir únicamente el servicio, la fecha/hora propuesta y el enlace individual. No incluir nombre, diagnóstico ni motivo clínico. Registrar entrega, error y reintento sin duplicar mensajes.

### E. Puesto de Mando

Resumen diario en horario `America/Havana` con:
- correos recibidos, duplicados, no autorizados y pendientes de aclaración;
- propuestas nuevas, pendientes de revisión, aprobadas y rechazadas;
- ofertas familiares pendientes, aceptadas, canceladas y vencidas;
- mensajes en outbox, fallos y reintentos;
- consumo estimado de cuotas, errores y estado de automatizaciones.

Las alertas críticas se notifican una vez por incidente y se deduplican. El resumen no incluirá PII ni datos clínicos.

## Límites de activación

Durante toda esta etapa:
- mantener `PUBLIC_BOOKING_ENABLED=false`;
- no activar remitentes reales;
- no habilitar trigger Gmail ni Cron productivo;
- no enviar correos a familias ni a responsables;
- no aplicar migraciones a D1 productiva;
- no desplegar Worker;
- detener el proceso ante cuota agotada, credenciales inválidas o estado incierto.

La activación externa requiere una autorización posterior, específica y separada para cada componente.


## Avances incorporados posteriormente en la rama de etapa 2

### Verificación independiente (etapa 2.2)
Se añadieron la migración 0016, los desafíos de un solo uso, el límite de intentos, la caducidad, la confirmación por correo autenticado y los endpoints administrativos de activación y revocación. La confirmación deja al remitente inactivo; la activación requiere una decisión administrativa separada. Véase `docs/verificacion-remitentes-operacionales.md`.

### Respuestas institucionales (etapa 2.3)
Se añadieron acuses y solicitudes de aclaración mediante plantillas fijas, únicamente para remitentes verificados, activos y con permisos de lectura u operación aplicables. La outbox usa una fila única por mensaje, control de concurrencia y reintentos limitados. No se responde automáticamente a remitentes no autorizados. La aclaración solicita una nueva comunicación completa; no se intenta interpretar ni ejecutar texto citado.

La migración 0017 crea la outbox. El procesamiento se ejecuta desde el handler programado y, por tanto, depende de que el Cron se configure más adelante. El código no implica que ese Cron exista.

### Preparación de etapa 3
Se añadió `GET /api/admin/operational/readiness`, una comprobación administrativa de solo lectura que informa sobre tablas, presencia de secretos, reservas públicas y estado de la cuenta maestra, sin revelar valores secretos ni realizar mutaciones. La comprobación no sustituye las evidencias externas de backup/restauración, Cron, trigger Gmail ni revisión desplegada. Véase `docs/etapa-3-validacion-activacion-controlada.md`.

### Validación aún pendiente
La consulta de GitHub no ha devuelto ejecuciones de Actions asociadas a los últimos commits de esta rama. Por tanto, no se declara CI aprobada ni validación integral concluida. Las PR #26 y #27 siguen abiertas y sin fusionar. Ninguna migración se ha aplicado a D1 productiva y no se ha desplegado ni activado ningún componente.


## Cierre funcional ampliado de etapa 2

Se añadieron:
- Outbox idempotente para entrega de ofertas de reprogramación por correo o Telegram, con destinatario recuperado en tiempo de envío desde datos cifrados.
- Resumen diario del Puesto de Mando según fecha local de La Habana, sin identificadores personales ni datos clínicos.
- Cola de alertas técnicas deduplicadas para fallos persistentes de entrega, dirigida exclusivamente a `OPERATIONAL_ALERT_EMAIL`.
- Relay Gmail con backoff exponencial persistente, circuito abierto tras cinco fallos consecutivos y presupuesto de 300 mensajes diarios.
- Pruebas automatizadas para colas, resumen, alertas, presupuesto y circuit breaker.
- Endpoint de readiness ampliado para comprobar la existencia de las nuevas tablas y la configuración de correo de alertas.

La migración `0018_operational_delivery_and_digest.sql` crea las nuevas colas. No se ha aplicado a D1 productiva. La entrega automática depende de un Cron Cloudflare aún no configurado. La CI del commit `dfd44a0d4a75e7eeb8e5e5059a678756f182dd43` finalizó correctamente (run 271: sintaxis, pruebas automatizadas, migraciones SQLite y scripts HTML). Las pruebas integrales externas y la configuración del Cron siguen pendientes.


### Control de entregas con resultado incierto

La revisión de resiliencia identificó que reencolar automáticamente una fila que permanece en estado `sending` puede duplicar un correo o mensaje si el proveedor externo ya lo aceptó y el Worker se interrumpió antes de registrar la confirmación.

Se incorporó el estado `uncertain` en las migraciones 0017 y 0018. Si una entrega permanece en curso más de diez minutos, o el envío produce una excepción cuyo resultado externo no puede confirmarse, la fila pasa a `uncertain` y no vuelve a la cola automática. Se genera una alerta técnica cuando el canal de alertas está disponible. El endpoint readiness bloquea la preparación si encuentra entregas inciertas, que requieren conciliación manual antes de cualquier reintento.

El inicio de cada intento actualiza la marca temporal de la fila para evitar confundir una espera prolongada en cola con un envío realmente atascado. Este enfoque prioriza evitar duplicados; puede dejar una entrega sin confirmar hasta que un operador la concilie.

La ruta de correo de prueba también exige `EMAIL_TEST_RECIPIENT` válido y distinto de `EMAIL_FROM`; nunca usa un destinatario institucional fijo.

La validación CI aprobada para el commit `8fd6a9feb3b0e2bf8b1a2838d7670942dea9fe5b` (runs 285 y 286) es anterior a estos cambios de cuarentena. Los commits posteriores todavía no tienen una ejecución de Actions confirmada. No declarar la validación de esta revisión como aprobada hasta que el último HEAD pase CI.


### Conciliación de entregas inciertas
La rama de desarrollo `feat/phase-2-delivery-reconciliation` añade una API administrativa protegida para listar, confirmar, mantener en cuarentena o autorizar un único reintento de entregas inciertas. Requiere la cuenta maestra `hpjrm`, sesión válida, contraseña actualizada y bandera `OPERATIONAL_RECONCILIATION_ENABLED=true`. La migración 0019 limita a uno el reintento administrativo por registro. La API no muestra destinatarios ni cuerpos. La implementación pasó CI run 392 y una prueba con D1 local/Miniflare y Worker real. Continúan pendientes la prueba con proveedores externos y la validación en un entorno Cloudflare remoto aislado autorizado. No está desplegada ni habilitada.


### Resultado de integración D1 local y Worker (18-12-2026)

El workflow incorpora scripts/validate-d1-local.sh, que crea una D1 local efímera con Wrangler 4.176.0/Miniflare, carga el esquema base, aplica las migraciones 0003-0019 y arranca el Worker contra ese binding local. No requiere token de Cloudflare ni configuración remota.

GitHub Actions run 392 (ID 50251830120), HEAD 6083d21667ff32b1df2b740b7bb85db8a8c899df: **success**. Pasaron 53/53 pruebas principales, 19/19 pruebas SQLite, 88 sentencias de migración en D1 local, endpoints HTTP de salud y servicios, y la comprobación de que las reservas públicas siguen deshabilitadas y la conciliación permanece desactivada por defecto (HTTP 404).

Esta validación cierra la prueba local del runtime y esquema D1. Continúan pendientes las pruebas con proveedores externos (Gmail/Telegram), la instalación del activador Gmail, Cron, backup/restauración del entorno aislado y la validación integral de preproducción. No se ha aplicado ninguna migración remota, desplegado el Worker ni enviado comunicaciones.


### Pruebas aisladas del relay Gmail (18-12-2026)

Se añadió `integrations/gmail-relay/Code.test.mjs`, con siete pruebas automatizadas mediante simulación de las APIs de Google Apps Script. GitHub Actions run 407: 7/7 aprobadas. Se verifican aceptación estricta HTTP 202 + accepted=true, rechazo de HTTP 200 como confirmación, circuit breaker ante HTTP 503, límite diario, bloqueo de concurrencia, mensajes sin texto y creación explícita del trigger.

Estas pruebas no usan una cuenta Gmail real ni sustituyen la validación OAuth/API real. Apps Script sigue sin instalarse, las propiedades no se configuraron y no existe trigger habilitado.


### Prueba integral del receptor institucional con D1 local (run 417)

Se amplió `scripts/validate-d1-local.sh` para probar el endpoint real `POST /api/operational/inbox` del Worker arrancado localmente contra D1/Miniflare. La prueba crea un servicio y un remitente verificado exclusivamente sintéticos.

GitHub Actions run 417, commit `2b6ad873f6a512ad9b726536939f8e68fd75cdaa`: **success**. Se comprobó:
- Secreto de relay incorrecto: HTTP 401.
- Orden inequívoca de remitente sintético autorizado: HTTP 202, estado `simulated`, acción registrada.
- Reenvío del mismo `message_id`: marcado como duplicado, sin segunda acción.
- Remitente desconocido: estado `unauthorized`, sin acción.
- Conciliación administrativa deshabilitada: HTTP 404.
- Reservas públicas deshabilitadas.

La prueba no ejecuta la acción simulada, no modifica agendas, no procesa turnos y no envía el correo que queda en outbox. Los datos se crean en D1 local efímera y se destruyen al finalizar. La integración OAuth/Gmail real continúa pendiente.
