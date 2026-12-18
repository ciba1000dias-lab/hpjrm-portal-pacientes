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
