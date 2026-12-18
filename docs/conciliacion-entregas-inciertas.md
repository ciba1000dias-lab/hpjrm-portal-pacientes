# Conciliación de entregas con resultado incierto

## Propósito

Establecer una respuesta segura cuando un correo o una notificación pudo haber sido aceptado por el proveedor externo, pero el Worker no logró registrar la confirmación. El estado `uncertain` evita reenvíos automáticos que podrían duplicar comunicaciones.

## Regla de seguridad

Una entrega `uncertain` no se reintenta automáticamente. No modificar su estado mediante SQL manual ni borrar la fila para forzar un nuevo envío. El preflight debe seguir bloqueando la activación mientras existan resultados inciertos.

## Procedimiento operativo provisional

1. Detener cualquier activación o prueba que pueda generar nuevos envíos desde la misma cola.
2. Identificar la referencia técnica de la fila desde el panel administrativo y registrar el tipo de cola, identificador, clave de idempotencia, fecha y hora del intento. No copiar cuerpos de mensajes ni datos de pacientes a informes.
3. Consultar el registro del proveedor de correo o mensajería con la cuenta institucional autorizada y el intervalo horario correspondiente.
4. Clasificar el resultado como **confirmado entregado**, **confirmado no aceptado** o **no concluyente**. Conservar evidencia técnica mínima y quién realizó la revisión.
5. Si el resultado no es concluyente, mantener `uncertain`; no reenviar.
6. Si se confirma la entrega, mantener el registro en cuarentena hasta que exista un mecanismo administrativo auditado para registrar esa confirmación.
7. Si se confirma que el proveedor no aceptó el mensaje, no reencolar manualmente. Esperar a que exista un mecanismo administrativo auditado que permita autorizar un único reintento y conservar la trazabilidad.
8. Registrar responsable, fecha, evidencia consultada, decisión y autorización.

## Limitación actual

La rama incorpora el estado `uncertain` y el bloqueo del preflight, pero todavía no ofrece una pantalla ni endpoint administrativo para consultar y resolver estas filas. Por tanto, el procedimiento anterior es una guía de contención y verificación, no una autorización para modificar D1. Hasta que se implemente y pruebe la conciliación administrativa, las entregas inciertas requieren permanecer en cuarentena y el piloto con notificaciones queda bloqueado.

## Requisitos para la futura conciliación administrativa

- Acceso solo para administradores autenticados con permiso específico.
- Listado mínimo: tipo de cola, identificador técnico, fecha, número de intentos y código de error. No mostrar destinatarios, cuerpos ni información clínica.
- Resoluciones explícitas: confirmar entrega, autorizar reintento único o mantener en cuarentena.
- Justificación obligatoria y registro inmutable de usuario, fecha, decisión y evidencia.
- Reintento idempotente y protegido contra doble clic/concurrencia.
- Prohibición de cambiar estados de forma masiva.
- Preflight desbloqueado solo cuando no queden filas inciertas ni errores de consulta.
- Pruebas con proveedores simulados y base D1 aislada antes de cualquier integración externa.


## Conciliación administrativa implementada en rama de desarrollo

La rama `feat/phase-2-delivery-reconciliation` incorpora una primera implementación técnica, todavía no desplegada:

- Endpoint de consulta de entregas inciertas, con metadatos técnicos mínimos y sin destinatarios ni cuerpos.
- Acceso condicionado a sesión administrativa válida, contraseña actualizada y bandera `OPERATIONAL_RECONCILIATION_ENABLED=true`.
- Decisiones explícitas: confirmar entrega, mantener en cuarentena o autorizar un único reintento.
- Justificación obligatoria de 20 a 500 caracteres y registro en `operational_audit`.
- Transiciones condicionadas al estado actual `uncertain`, para evitar doble resolución concurrente.
- Migración 0019 añade `admin_retry_count` a las cuatro colas y limita el reintento administrativo a uno por registro.
- El reintento solo se permite si el contador de intentos permanece por debajo del máximo técnico de cuatro.

La bandera de activación permanece sin configurar; por tanto, la interfaz de API devuelve la ruta como no disponible hasta que se habilite expresamente en un entorno de pruebas. La migración 0019 no se ha aplicado a ninguna D1. La función no constituye autorización para usar proveedores reales ni para operar entregas de pacientes o familias.

### Validaciones pendientes

- Ejecutar CI sobre el HEAD de esta rama y revisar los logs.
- Probar las transiciones contra D1 aislada, incluidos doble envío de la misma decisión, concurrencia y reintento ya consumido.
- Confirmar que el esquema de auditoría de la base aislada acepta los eventos previstos.
- Mantener el preflight bloqueado ante cualquier fila incierta.

### Pruebas de comportamiento añadidas

Se incorporó `worker/tests/operational_reconciliation.behavior.test.mjs` al flujo CI. Usa un adaptador D1 simulado para comprobar autenticación, privilegio de cuenta maestra, privacidad del listado, confirmación, cuarentena, reintento único, límite de intentos, justificación obligatoria, identificadores inválidos y dos decisiones concurrentes sobre la misma fila. La auditoría identifica al actor como `master`, coherente con el esquema.

Estas pruebas son una simulación de comportamiento, no sustituyen las pruebas de integración contra una instancia D1 aislada ni la verificación de la atomicidad real de D1. Esa validación continúa pendiente.

El listado administrativo consulta hasta 500 registros por cada una de las cuatro colas y devuelve hasta 2 000 elementos, con indicador `truncated`. Esto evita el recorte anterior a 200 registros que podía ocultar entregas inciertas y dificultar su conciliación completa.


### Integración SQLite añadida

Se añadió `worker/tests/operational_reconciliation.sqlite.test.mjs`, que ejecuta las funciones reales de conciliación y autenticación sobre SQLite en memoria, aplicando las migraciones 0017-0019 y usando un adaptador compatible con las operaciones D1 utilizadas por el módulo. La batería cubre:
- Confirmación de entrega y auditoría dentro de una transacción real.
- Autorización de un único reintento y persistencia del contador.
- Dos decisiones concurrentes sobre la misma entrega, con un solo ganador.
- Rollback de la actualización cuando falla la inserción de auditoría.
- Límite máximo de intentos y conservación de la cuarentena.
- Privacidad del listado y presencia de la columna de control en las cuatro colas.

El workflow incorpora esta batería con Node 22 y `--experimental-sqlite`. GitHub Actions run 379, asociado al HEAD `1a83ab1ba8d8b4c3b845446469eccc2c39c4aa7d`, terminó en `success`: 53/53 pruebas de la suite principal y 7/7 pruebas SQLite aprobadas. También pasaron sintaxis, validación de esquema/migraciones y scripts inline. La prueba utiliza SQLite real, no un mock, pero no es todavía una instancia Cloudflare D1 ni prueba la infraestructura/proveedor externo.


### Cobertura ampliada a las cuatro colas (HEAD 4976bfd)

La batería SQLite se amplió para ejecutar las tres decisiones administrativas sobre cada una de las cuatro colas: correo institucional, ofertas de reprogramación, resumen diario y alertas técnicas. Se añadieron 12 casos de integración, verificando confirmación, reintento único y permanencia en cuarentena, con auditoría en cada caso.

GitHub Actions run 383, para el HEAD `4976bfd51af29e44e62e247448cca6552d6fcc68`, terminó en `success`. Resultados:
- Suite principal: 53/53 pruebas aprobadas.
- Integración SQLite: 19/19 pruebas aprobadas.
- Validación de sintaxis, esquema/migraciones y scripts inline: aprobada.

La cobertura de conciliación sobre SQLite queda ampliada a las cuatro colas. La validación posterior en D1 local/Miniflare y Worker real se documenta en la sección siguiente. Sigue pendiente la integración con proveedores externos. Ningún resultado autoriza aplicar migraciones remotas, desplegar el Worker, activar Gmail/Cron ni enviar notificaciones reales.


### Validación con D1 local y Worker real (run 392)

Se añadió scripts/validate-d1-local.sh al workflow. Utiliza Wrangler 4.176.0 y Miniflare para crear D1 local efímera, cargar el esquema base, ejecutar todas las migraciones disponibles 0003-0019 y arrancar el Worker real (worker/src/index.js) con el binding DB local.

GitHub Actions run 392 (ID 50251830120), HEAD 6083d21667ff32b1df2b740b7bb85db8a8c899df: **success**.
- Suite principal: 53/53.
- Integración SQLite de conciliación: 19/19.
- Esquema base y 88 sentencias de migración ejecutadas satisfactoriamente en D1 local.
- Worker responde correctamente a /api/health y /api/services.
- La respuesta de salud confirma public_booking_enabled=false.
- La API de conciliación devuelve 404 con OPERATIONAL_RECONCILIATION_ENABLED ausente, confirmando que permanece apagada por defecto.
- Validaciones de sintaxis, esquema y scripts inline aprobadas.

El primer intento de esta nueva prueba había esperado 401 en la ruta de conciliación y falló porque la protección correcta por bandera deshabilitada devuelve 404. Se corrigió la expectativa para verificar el comportamiento fail-closed y el run 392 pasó.

Alcance: prueba del runtime Worker local y de D1 local/Miniflare; no es D1 remota, no comprueba proveedores externos ni autoriza despliegue, migraciones productivas, activación de Gmail/Cron o envío de comunicaciones. La D1 local es efímera y se elimina al finalizar.
