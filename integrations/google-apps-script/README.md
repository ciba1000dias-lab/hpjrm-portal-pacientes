# Puente institucional Gmail y receptor operacional

Este proyecto de Apps Script mantiene dos funciones separadas dentro del mismo proyecto:

- **Salida:** `GmailRelay.gs` recibe solicitudes de correo del Worker y envía desde `hpjrmenlinea@gmail.com`.
- **Entrada:** `OperationalInbox.gs` consulta Gmail y remite al Worker metadatos mínimos de mensajes operacionales autorizados.

El código fuente del receptor se mantiene y prueba en `integrations/gmail-relay/Code.gs`; la versión desplegable se copia a `integrations/google-apps-script/OperationalInbox.gs`. No reemplazar ni eliminar `GmailRelay.gs`.

## Preparación de la cuenta institucional

La cuenta `hpjrmenlinea@gmail.com` debe autorizar Apps Script. Nunca compartas contraseñas, códigos de autorización ni tokens en el chat o en archivos del repositorio.

1. Activar Apps Script API desde [Configuración de usuario de Apps Script](https://script.google.com/home/usersettings).
2. Usar el procedimiento de `bootstrap-mobile.sh` para crear el proyecto y registrar los secretos de GitHub Actions.
3. Activar también la **Gmail API** en el proyecto de Google Cloud asociado. El manifiesto ya declara el servicio avanzado `Gmail`.
4. Confirmar que `appsscript.json` conserva los permisos de Gmail, envío de correo, solicitudes externas y gestión de activadores.

## Despliegue manual del código

En GitHub abre Actions > **Deploy Gmail relay** > Run workflow. La rama predeterminada es `main`. El flujo publica el código de ambos archivos y crea una implementación web para el receptor de correo saliente.

La URL web terminada en `/exec` se configura como `GMAIL_RELAY_URL` en Cloudflare. El flujo no instala activadores de Gmail ni activa el procesamiento entrante.

## Propiedades de Apps Script

Configurar desde la cuenta institucional:

| Propiedad | Valor |
|---|---|
| `HPJRM_RELAY_SECRET` | Secreto compartido con `GMAIL_RELAY_SECRET` en Cloudflare |
| `HPJRM_EXPECTED_SENDER` | `hpjrmenlinea@gmail.com` |
| `HPJRM_WORKER_URL` | URL del Worker terminada en `/api/operational/inbox` |
| `HPJRM_INGEST_SECRET` | Secreto independiente, igual a `OPERATIONAL_INGEST_SECRET` en Cloudflare |

Los secretos son distintos entre el flujo de salida y el de entrada. Nunca se guardan en el repositorio.

## Receptor entrante: activación aún no autorizada

El código no instala activadores automáticamente.

1. Desplegar manualmente el proyecto Apps Script con el flujo anterior.
2. Configurar `HPJRM_WORKER_URL` y `HPJRM_INGEST_SECRET`.
3. Ejecutar manualmente `pollOperationalInbox()` para autorizar el acceso y comprobar la conexión.
4. Revisar el resultado y los registros técnicos, sin compartir cuerpos de correo ni datos personales.
5. Solo después de una autorización institucional específica, ejecutar `installOperationalInboxTrigger()`. Instala un activador cada cinco minutos.
6. Para detenerlo, ejecutar `removeOperationalInboxTrigger()`.

La función consulta un máximo de diez mensajes por ejecución, limita el cuerpo, aplica presupuesto diario, backoff y circuito de protección. Etiqueta un mensaje como procesado únicamente cuando el Worker responde HTTP 202 con `accepted=true`. No borra, archiva ni marca como leídos los mensajes. No procesa adjuntos ni el texto citado identificado por el filtro del relay.

## Seguridad y límites

- El Worker exige el secreto del receptor y valida autenticación SPF, DKIM y DMARC con alineación exacta del dominio.
- La autenticación del correo no concede permisos: cada remitente debe estar registrado, verificar el control de su buzón y recibir activación administrativa separada.
- El texto del correo es entrada no confiable. No se ejecutan enlaces ni adjuntos. Las instrucciones solo generan propuestas para revisión; no modifican agendas ni turnos.
- Las respuestas automáticas utilizan plantillas cerradas y una outbox idempotente.
- Los resultados de entrega inciertos permanecen en cuarentena. No se reenvían automáticamente.
- Mantener desactivados el activador entrante y el Cron productivo hasta completar pruebas, respaldo/restauración y autorización institucional.
- No activar reservas públicas ni utilizar datos reales durante la validación.
