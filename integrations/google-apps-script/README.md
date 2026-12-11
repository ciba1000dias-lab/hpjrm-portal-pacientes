# Despliegue automatizado del puente Gmail

Este directorio contiene el código fuente que se publica en Google Apps Script mediante GitHub Actions. No se debe editar el código desde el teléfono.

## Lo que todavía exige autorización de la cuenta institucional

GitHub no puede crear ni autorizar por sí solo un proyecto de Apps Script. La cuenta `docenciahpjrm@gmail.com` debe autorizar una sesión OAuth de Google y crear un proyecto Apps Script vacío. Nunca compartas contraseñas, códigos de verificación ni tokens en el chat o en archivos del repositorio.

## Preparación única

1. Entra en Google Apps Script con `docenciahpjrm@gmail.com` y crea un proyecto nuevo vacío. No hace falta escribir código.
2. Copia el **ID del script** desde la URL del proyecto. No es la URL de implementación.
3. Abre un GitHub Codespace desde el repositorio (si la cuenta dispone de Codespaces) y usa su terminal. Ejecuta `npm install --global @google/clasp` y después `clasp login --no-localhost --use-project-scopes --include-clasp-scopes`. Abre en el teléfono el enlace de autorización que muestre la terminal, inicia sesión con `docenciahpjrm@gmail.com` y acepta los permisos solicitados. Al terminar, el archivo `~/.clasprc.json` contendrá credenciales privadas. No lo publiques ni lo envíes por chat. Si Codespaces no está disponible, este paso no se puede completar con el editor móvil de Apps Script: necesitaremos otra terminal autorizada.
4. En GitHub Codespaces abre `~/.clasprc.json`, copia su contenido localmente dentro del propio navegador/terminal y guárdalo directamente como secreto de Actions; no lo pegues en chats, comentarios ni archivos. En GitHub > Settings > Secrets and variables > Actions, crea:
   - `GAS_SCRIPT_ID`: ID del proyecto Apps Script.
   - `CLASP_CREDENTIALS`: contenido completo de `.clasprc.json`. Guardarlo como secreto, nunca como variable ni en el repositorio.
5. En Google Apps Script, activa el servicio de API de Apps Script si Google lo solicita.

## Ejecutar el despliegue

En GitHub abre Actions > **Deploy Gmail relay** > Run workflow. El flujo publica el código y crea una implementación web. El acceso está configurado como cualquiera, ejecutándose como el propietario que autorizó el proyecto. La política de Google Workspace puede impedir el acceso público.

El manifiesto configura acceso anónimo porque el Worker no inicia sesión en Google; el secreto compartido protege la operación. El flujo crea una implementación nueva en cada ejecución. Tras el primer despliegue, configura su URL terminada en `/exec` como `GMAIL_RELAY_URL` en el Worker de Cloudflare.

## Seguridad y límites

- El secreto compartido `HPJRM_RELAY_SECRET` se configura en las propiedades del proyecto Apps Script y como secreto `GMAIL_RELAY_SECRET` en Cloudflare. Nunca va en GitHub.
- `HPJRM_EXPECTED_SENDER` debe ser `docenciahpjrm@gmail.com`.
- El primer envío debe ser una prueba controlada a una dirección propia.
- No activar reservas públicas ni enviar datos reales hasta verificar la autorización, remitente, recepción, reintentos y protección de datos.
