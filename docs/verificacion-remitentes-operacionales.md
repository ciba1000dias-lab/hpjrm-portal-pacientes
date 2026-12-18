# Verificación independiente de remitentes

## Objetivo y principio de seguridad

La verificación acredita el control efectivo del buzón mediante una respuesta recibida desde esa dirección y autenticada por Gmail. No concede permisos operativos automáticamente. Tras la confirmación, el remitente queda en estado `verified` pero `active=0`; un administrador debe activarlo por separado.

## Flujo implementado

1. El remitente debe existir previamente en `operational_authorized_senders`. No se crean remitentes espontáneamente desde correos entrantes.
2. Un administrador autenticado consulta `GET /api/admin/operational/senders`.
3. Solicita un desafío con `POST /api/admin/operational/senders/{email}/challenge`.
4. El Worker genera un código aleatorio de 24 caracteres hexadecimales, válido durante 24 horas. Guarda únicamente SHA-256, limita a cinco intentos y revoca desafíos pendientes anteriores.
5. El código se devuelve una sola vez al administrador para entrega manual por un canal institucional controlado. Esta versión no envía el código automáticamente.
6. El titular responde desde el buzón correspondiente con el texto exacto `VERIFICAR CODIGO` en el cuerpo del mensaje, sustituyendo CODIGO por el valor recibido.
7. El relay Gmail remite el mensaje al Worker. Se exige autenticación de Google, SPF, DKIM y DMARC pass, con alineación exacta del dominio From.
8. El remitente queda verificado, pero inactivo. Un administrador puede activarlo mediante `POST /api/admin/operational/senders/{email}/activate`.
9. La revocación se realiza mediante `POST /api/admin/operational/senders/{email}/revoke`, que desactiva el remitente e invalida desafíos pendientes.

## Endpoints protegidos

| Método | Ruta | Función |
|---|---|---|
| GET | `/api/admin/operational/senders` | Lista remitentes y estados |
| POST | `/api/admin/operational/senders/{email}/challenge` | Genera desafío de un uso |
| POST | `/api/admin/operational/senders/{email}/activate` | Activa remitente verificado |
| POST | `/api/admin/operational/senders/{email}/revoke` | Revoca autorización |

Todos requieren sesión administrativa válida y contraseña actualizada. La recepción del desafío utiliza el relay autenticado existente y no expone una ruta pública de verificación.

## Límites

- La migración `0016_operational_sender_verification.sql` aún no se aplica a D1.
- El código se entrega manualmente; no se envía automáticamente.
- El administrador conserva la responsabilidad de asignar previamente rol, permisos y alcance. La verificación no modifica permisos.
- La activación es una acción administrativa separada.
- El mensaje de verificación se consume como tal y no se interpreta como orden operativa.
- No se activa automáticamente la cuenta maestra.
- No se han configurado secretos, instalado Apps Script, creado triggers, enviado correos ni desplegado Worker.

## Consideración de autenticación de correo

El relay transmite el valor de la cabecera `Authentication-Results` devuelta por Gmail API. El Worker acepta tanto el valor aislado como la cabecera completa y exige resultados positivos de SPF, DKIM y DMARC, además de alineación exacta del dominio. Esta comprobación es una defensa contra suplantación, no sustituye la verificación de control del buzón ni la aprobación administrativa.

## Pruebas

La suite cubre el formato de cabecera entregado por Gmail API, la cabecera completa, el rechazo de un servidor no confiable y el rechazo de dominios no alineados. La CI incorpora validación sintáctica del nuevo módulo y ejecución de la migración sobre SQLite en memoria.
