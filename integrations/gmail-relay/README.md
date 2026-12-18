# Receptor Gmail operacional

Este directorio contiene la fuente del receptor entrante y sus pruebas automatizadas. No representa un segundo proyecto de Apps Script ni debe desplegarse como proyecto independiente.

## Integración de despliegue

El proyecto Apps Script institucional ya contiene el relay de salida `GmailRelay.gs`. Para preservar ese servicio, la versión desplegable del receptor se mantiene sincronizada en:

`integrations/google-apps-script/OperationalInbox.gs`

El manifiesto del proyecto principal habilita el servicio avanzado Gmail API y los permisos requeridos. El workflow **Deploy Gmail relay** publica ambos archivos desde `integrations/google-apps-script`. No cambiar su directorio raíz ni sustituir `GmailRelay.gs`.

## Configuración

Propiedades de Apps Script:

- `HPJRM_WORKER_URL`: URL de pruebas terminada en `/api/operational/inbox`.
- `HPJRM_INGEST_SECRET`: secreto independiente coincidente con `OPERATIONAL_INGEST_SECRET` del Worker de pruebas.

El código no instala activadores automáticamente. Ejecutar `pollOperationalInbox` manualmente para autorizar y probar. Solo tras autorización institucional específica se puede ejecutar `installOperationalInboxTrigger`. Para detenerlo, `removeOperationalInboxTrigger`.

## Controles

- Máximo de 10 mensajes por ejecución y 300 por día.
- Backoff exponencial y circuito de protección.
- Etiquetado solo tras HTTP 202 y `accepted=true`.
- Sin descarga de adjuntos, sin HTML entrante, sin borrado ni archivado.
- Se excluyen líneas citadas reconocibles antes de enviar el texto al Worker.
- El Worker valida el secreto, la autenticación del dominio, el registro del remitente, la verificación independiente y sus permisos.
- Las instrucciones generan propuestas para revisión; no ejecutan cambios de agenda.

No activar triggers ni procesar mensajes reales hasta que el entorno de pruebas, la cuenta institucional y los controles de seguridad hayan sido autorizados.
