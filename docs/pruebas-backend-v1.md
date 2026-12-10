# Pruebas de aceptación del backend · V1

Estas pruebas deben ejecutarse con una base D1 de desarrollo vacía y datos ficticios. No utilizar nombres, CI, historias clínicas ni información de pacientes reales.

## Catálogo y agenda

- [ ] Servicios inactivos no aparecen en `GET /api/services`.
- [ ] Un servicio inactivo devuelve agenda no publicada.
- [ ] Una fecha fuera de las reglas semanales no se ofrece como disponible.
- [ ] Una fecha cerrada aparece no disponible aunque tenga regla semanal.
- [ ] Los cambios de reglas con distinta vigencia se resuelven según la fecha solicitada.
- [ ] El calendario nunca devuelve nombres, códigos ni información de otros solicitantes.

## Reservas

- [ ] Fecha pasada rechazada.
- [ ] Servicio no publicado rechazado.
- [ ] Fecha sin regla o cerrada rechazada.
- [ ] Capacidad agotada rechazada sin crear registro.
- [ ] Dos peticiones simultáneas para el último cupo: solo una reserva.
- [ ] Repetición con la misma clave de idempotencia devuelve la misma confirmación, sin duplicar.
- [ ] Clave diferente no puede sobrepasar la capacidad.
- [ ] La confirmación devuelve código de seguimiento una sola vez por respuesta y conserva el mismo código al reintentar idempotentemente.
- [ ] Código incorrecto no revela si existe una solicitud concreta.

## Privacidad y abuso

- [ ] No se guardan nombre del menor, fecha de nacimiento, CI, número de historia clínica, diagnóstico ni resultados.
- [ ] El código se genera con HMAC y secreto del servidor; nunca se deriva de datos personales.
- [ ] El secreto no aparece en Git ni en el frontend.
- [ ] Las respuestas incluyen `Cache-Control: no-store`.
- [ ] Antes de abrir reservas al público se añade protección antiabuso/rate limiting y revisión de CORS.
- [ ] El código de seguimiento muestra solo estado administrativo mínimo.

## Revisión antes de producción

No desplegar con datos reales hasta contar con autorización institucional, revisión de protección de datos de menores, definición del responsable de tratamiento, política de conservación/eliminación, reglas de cancelación, validación de instrucciones y prueba de recuperación/backup.
