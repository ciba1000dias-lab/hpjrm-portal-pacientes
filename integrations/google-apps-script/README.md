# Despliegue automatizado del puente Gmail

Este directorio contiene el código fuente que se publica en Google Apps Script mediante GitHub Actions. No se debe editar el código desde el teléfono.

## Lo que todavía exige autorización de la cuenta institucional

GitHub no puede crear ni autorizar por sí solo un proyecto de Apps Script. La cuenta `docenciahpjrm@gmail.com` debe autorizar una sesión OAuth de Google y crear un proyecto Apps Script vacío. Nunca compartas contraseñas, códigos de verificación ni tokens en el chat o en archivos del repositorio.

## Preparación única desde Android

No hace falta escribir ni pegar código en el editor de Apps Script.

1. Abre este enlace en Chrome: [Crear entorno de trabajo en GitHub Codespaces](https://github.com/ciba1000dias-lab/hpjrm-portal-pacientes/codespaces/new?ref=feat/solicitudes-notificaciones-seguras). Si GitHub pregunta por la rama, elige `feat/solicitudes-notificaciones-seguras`.
2. Espera a que cargue el entorno. Abre la terminal integrada.
3. Activa primero la API de Apps Script en [Configuración de usuario de Apps Script](https://script.google.com/home/usersettings), usando `docenciahpjrm@gmail.com`.
4. En la terminal del Codespace ejecuta:
   ```bash
   bash integrations/google-apps-script/bootstrap-mobile.sh
   ```
5. La terminal mostrará un enlace de Google. Ábrelo, inicia sesión con `docenciahpjrm@gmail.com`, concede los permisos solicitados y pega el código de autorización de Google de vuelta en la terminal. El proceso crea el proyecto vacío, solicita el permiso de Gmail y guarda automáticamente las credenciales como secretos de GitHub Actions.
6. Si GitHub Codespaces no está disponible o la cuenta no permite crear entornos, detente y avísame. No compartas tokens, contraseñas ni códigos de autorización por el chat.

## Ejecutar el despliegue

En GitHub abre Actions > **Deploy Gmail relay** > Run workflow. El flujo publica el código y crea una implementación web. El acceso está configurado como cualquiera, ejecutándose como el propietario que autorizó el proyecto. La política de Google Workspace puede impedir el acceso público.

El manifiesto configura acceso anónimo porque el Worker no inicia sesión en Google; el secreto compartido protege la operación. El flujo crea una implementación nueva en cada ejecución. Tras el primer despliegue, configura su URL terminada en `/exec` como `GMAIL_RELAY_URL` en el Worker de Cloudflare.

## Seguridad y límites

- El secreto compartido `HPJRM_RELAY_SECRET` se configura en las propiedades del proyecto Apps Script y como secreto `GMAIL_RELAY_SECRET` en Cloudflare. Nunca va en GitHub.
- `HPJRM_EXPECTED_SENDER` debe ser `docenciahpjrm@gmail.com`.
- El primer envío debe ser una prueba controlada a una dirección propia.
- No activar reservas públicas ni enviar datos reales hasta verificar la autorización, remitente, recepción, reintentos y protección de datos.
