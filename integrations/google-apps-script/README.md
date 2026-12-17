# Despliegue automatizado del puente Gmail

Este directorio contiene el código fuente que se publica en Google Apps Script mediante GitHub Actions. No se debe editar el código desde el teléfono.

## Lo que todavía exige autorización de la cuenta institucional

GitHub no puede crear ni autorizar por sí solo un proyecto de Apps Script. La cuenta `hpjrmenlinea@gmail.com` debe autorizar una sesión OAuth de Google y crear un proyecto Apps Script vacío. Nunca compartas contraseñas, códigos de verificación ni tokens en el chat o en archivos del repositorio.

## Preparación única desde Android

No hace falta escribir ni pegar código en el editor de Apps Script.

1. Abre este enlace en Chrome: [Crear entorno de trabajo en GitHub Codespaces](https://github.com/ciba1000dias-lab/hpjrm-portal-pacientes/codespaces/new?ref=feat/solicitudes-notificaciones-seguras). Si GitHub pregunta por la rama, elige `feat/solicitudes-notificaciones-seguras`.
2. Espera a que cargue el entorno. Abre la terminal integrada.
3. Activa primero la API de Apps Script en [Configuración de usuario de Apps Script](https://script.google.com/home/usersettings), usando `hpjrmenlinea@gmail.com`.
4. En la terminal del Codespace ejecuta:
   ```bash
   bash integrations/google-apps-script/bootstrap-mobile.sh
   ```
5. La terminal mostrará un enlace de Google. Ábrelo, inicia sesión con `hpjrmenlinea@gmail.com`, concede los permisos solicitados y pega el código de autorización de Google de vuelta en la terminal. El proceso crea el proyecto vacío, solicita el permiso de Gmail y guarda automáticamente las credenciales como secretos de GitHub Actions.
6. Si GitHub Codespaces no está disponible o la cuenta no permite crear entornos, detente y avísame. No compartas tokens, contraseñas ni códigos de autorización por el chat.

## Ejecutar el despliegue

En GitHub abre Actions > **Deploy Gmail relay** > Run workflow. El flujo publica el código y crea una implementación web. El acceso está configurado como cualquiera, ejecutándose como el propietario que autorizó el proyecto. La política de Google Workspace puede impedir el acceso público.

El manifiesto configura acceso anónimo porque el Worker no inicia sesión en Google; el secreto compartido protege la operación. El flujo crea una implementación nueva en cada ejecución. Tras el primer despliegue, configura su URL terminada en `/exec` como `GMAIL_RELAY_URL` en el Worker de Cloudflare.

## Seguridad y límites

- El secreto compartido `HPJRM_RELAY_SECRET` se configura en las propiedades del proyecto Apps Script y como secreto `GMAIL_RELAY_SECRET` en Cloudflare. Nunca va en GitHub.
- `HPJRM_EXPECTED_SENDER` debe ser `hpjrmenlinea@gmail.com`.
- El primer envío debe ser una prueba controlada a una dirección propia.
- No activar reservas públicas ni enviar datos reales hasta verificar la autorización, remitente, recepción, reintentos y protección de datos.

## Receptor autónomo de instrucciones operativas (fase inicial)

El archivo `OperationalInbox.gs` incorpora un lector programado de Gmail. Después de la autorización inicial, Apps Script consulta la bandeja de entrada cada cinco minutos sin requerir un teléfono u ordenador encendido.

### Activación única pendiente de la cuenta institucional

1. Publicar la versión que contiene `GmailRelay.gs` y `OperationalInbox.gs` desde el flujo **Deploy Gmail relay**.
2. En las propiedades del proyecto Apps Script, configurar:
   - `HPJRM_OPERATIONAL_API_URL`: URL del Worker terminada en `/api/operational/inbox`.
   - `HPJRM_OPERATIONAL_SECRET`: secreto aleatorio independiente, idéntico al secreto `OPERATIONAL_INGEST_SECRET` configurado en Cloudflare.
3. Ejecutar manualmente `setupOperationalInbox()` una sola vez desde Apps Script, con la cuenta `hpjrmenlinea@gmail.com`, y conceder los permisos de Gmail de solo lectura y conexión externa.
4. Comprobar en Activadores que existe `pollOperationalInbox` cada cinco minutos.

La función registra como punto de inicio el momento de instalación; no procesa mensajes anteriores. Consulta la bandeja de entrada con paginación, no marca los correos como leídos ni busca en Spam o Papelera. La idempotencia del Worker evita registrar dos veces el mismo ID de mensaje.

### Alcance y seguridad de esta fase

- El Worker valida el secreto del puente, exige una cabecera superior `Authentication-Results` de Google y comprueba SPF, DKIM y DMARC con alineación exacta entre `header.from` y el dominio del remitente. Esta comprobación es una barrera técnica adicional, no sustituye la verificación independiente de titularidad de la cuenta.
- La cuenta maestra `rodneyjauregui@gmail.com` queda declarada en la migración `0014_operational_master_sender.sql`.
- El registro es idempotente por ID de mensaje.
- El cuerpo del correo se procesa en memoria; D1 conserva hash, metadatos e interpretación estructurada, no el texto completo. Las instrucciones reconocidas generan propuestas en estado `simulated` y eventos de auditoría. No modifican agendas, no reprograman ni notifican pacientes.
- La migración `0013` y `0014` debe aplicarse a D1 antes de que el receptor pueda aceptar mensajes.
- El receptor no se considera operativo hasta completar autorización OAuth, configuración de secretos, migraciones y una prueba controlada.

