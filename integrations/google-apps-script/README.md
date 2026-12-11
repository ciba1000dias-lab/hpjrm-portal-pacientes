# Despliegue automatizado del puente Gmail

Este directorio contiene el código fuente que se publica en Google Apps Script mediante GitHub Actions. No se debe editar el código desde el teléfono.

## Lo que todavía exige autorización de la cuenta institucional

GitHub no puede crear ni autorizar por sí solo un proyecto de Apps Script. La cuenta `docenciahpjrm@gmail.com` debe autorizar una sesión OAuth de Google y crear un proyecto Apps Script vacío. Nunca compartas contraseñas, códigos de verificación ni tokens en el chat o en archivos del repositorio.

## Preparación única

1. Entra en Google Apps Script con `docenciahpjrm@gmail.com` y crea un proyecto nuevo vacío. No hace falta escribir código.
2. Copia el **ID del script** desde la URL del proyecto. No es la URL de implementación.
3. Para obtener las credenciales OAuth de clasp se necesita ejecutar `clasp login` en un entorno con terminal y completar el consentimiento de Google. El archivo resultante `.clasprc.json` contiene credenciales privadas. No lo publiques.
4. En GitHub > Settings > Secrets and variables > Actions, crea:
   - `GAS_SCRIPT_ID`: ID del proyecto Apps Script.
   - `CLASP_CREDENTIALS`: contenido completo de `.clasprc.json`. Guardarlo como secreto, nunca como variable ni en el repositorio.
5. En Google Apps Script, activa el servicio de API de Apps Script si Google lo solicita.

## Ejecutar el despliegue

En GitHub abre Actions > **Deploy Gmail relay** > Run workflow. El flujo publica el código y crea una implementación web. El acceso está configurado como cualquiera, ejecutándose como el propietario que autorizó el proyecto. La política de Google Workspace puede impedir el acceso público.

El flujo puede crear una implementación nueva en cada ejecución. Tras el primer despliegue, configura su URL terminada en `/exec` como `GMAIL_RELAY_URL` en el Worker de Cloudflare.

## Seguridad y límites

- El secreto compartido `HPJRM_RELAY_SECRET` se configura en las propiedades del proyecto Apps Script y como secreto `GMAIL_RELAY_SECRET` en Cloudflare. Nunca va en GitHub.
- `HPJRM_EXPECTED_SENDER` debe ser `docenciahpjrm@gmail.com`.
- El primer envío debe ser una prueba controlada a una dirección propia.
- No activar reservas públicas ni enviar datos reales hasta verificar la autorización, remitente, recepción, reintentos y protección de datos.
