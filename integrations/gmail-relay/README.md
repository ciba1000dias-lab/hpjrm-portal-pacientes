# Configuración controlada del relay Gmail

## Estado

El archivo `integrations/gmail-relay/Code.gs` contiene un primer relay acotado. Está versionado, pero no está instalado en Apps Script, no tiene credenciales configuradas y no posee triggers activos verificados.

## Preparación manual

1. Crear un proyecto independiente de Google Apps Script vinculado exclusivamente al buzón institucional autorizado.
2. Copiar el contenido de `Code.gs` al proyecto.
3. En **Servicios**, añadir el servicio avanzado **Gmail API**. En el proyecto de Google Cloud asociado, comprobar que Gmail API esté habilitada.
4. En **Configuración del proyecto → Propiedades del script**, definir:
   - `HPJRM_WORKER_URL`: URL completa del endpoint `/api/operational/inbox` del Worker de pruebas.
   - `HPJRM_INGEST_SECRET`: secreto aleatorio de al menos 32 caracteres, coincidente con `OPERATIONAL_INGEST_SECRET` del Worker de pruebas.
5. No compartir el proyecto ni sus propiedades con cuentas no autorizadas.
6. Ejecutar manualmente `pollOperationalInbox` con un correo técnico de prueba no sensible. Revisar el resultado y la etiqueta `HPJRM_PROCESSED`.
7. Revisar los registros de ejecución y los límites de Apps Script/Gmail antes de cualquier automatización.

## Activación del trigger

La función `installOperationalInboxTrigger` crea un trigger de cinco minutos. No se ejecuta automáticamente ni durante la instalación del proyecto. Solo debe invocarse después de:
- autorización institucional expresa;
- verificación de remitentes y permisos;
- pruebas del Worker y del relay;
- confirmación de que el endpoint es el entorno de pruebas;
- aprobación de la política de cuotas y parada segura.

Para detener el polling, ejecutar manualmente `removeOperationalInboxTrigger`.

## Comportamiento y límites

- Consulta únicamente mensajes de la bandeja de entrada no etiquetados como procesados, con antigüedad máxima de 14 días y un lote máximo de 10 mensajes por ejecución.
- Envía al Worker ID de Gmail, hilo, remitente, fecha, asunto limitado, texto plano limitado y la cabecera de autenticación de Google.
- No descarga adjuntos, no reenvía HTML y no borra mensajes.
- Solo etiqueta un mensaje cuando el Worker responde HTTP 202 y `accepted=true`. Los demás quedan disponibles para reintento.
- Utiliza bloqueo para evitar ejecuciones simultáneas.
- Ante rechazo de autenticación o indisponibilidad temporal del Worker, detiene el lote.
- Backoff exponencial persistente en Script Properties; cinco fallos consecutivos abren el circuito durante al menos 15 minutos.
- Presupuesto diario de 300 mensajes enviados al Worker y máximo de 10 por ejecución. Al agotarse, el relay se detiene hasta el siguiente día de La Habana.
- El Worker sigue siendo responsable de validar autenticación, autorización del remitente, permisos, alcance e idempotencia.

## Funciones incorporadas en la rama de etapa 2

- Desafío independiente de remitentes y aprobación administrativa separada.
- Acuses y aclaraciones con plantillas cerradas y outbox idempotente.
- Entrega de ofertas de reprogramación por correo o Telegram, recuperando el contacto desde el bloque cifrado y sin almacenar destinatarios en la cola.
- Resumen diario del Puesto de Mando a `OPERATIONAL_ALERT_EMAIL`, limitado a métricas operativas sin datos personales o clínicos.
- Alertas técnicas deduplicadas ante agotamiento de reintentos.

## Pendientes antes de autonomía real

- Revisar autenticación de Google con mensajes reales de prueba y múltiples formatos MIME.
- Configurar triggers solo tras autorización específica. No se ha habilitado ningún trigger desde este repositorio.


## Pruebas automatizadas del relay (sin cuenta Gmail real)

El archivo `integrations/gmail-relay/Code.test.mjs` ejecuta el relay en un entorno simulado de Google Apps Script, con Gmail API, propiedades, bloqueo y UrlFetchApp falsos. La prueba no accede a cuentas reales, no lee correos y no envía mensajes.

Cobertura validada en GitHub Actions run 407:
- Solo HTTP 202 con `accepted=true` aplica la etiqueta de procesado.
- HTTP 200 no se considera entrega aceptada.
- HTTP 503 abre el circuito y detiene el polling.
- El límite diario impide llamadas adicionales al alcanzar 300 mensajes.
- El bloqueo impide dos ejecuciones simultáneas.
- El contenido sin texto legible se difiere y no se transmite.
- La instalación del trigger es explícita y crea intervalo de cinco minutos.

Resultado: 7/7 pruebas aprobadas. Esto valida el contrato local del relay y su comportamiento defensivo, pero no sustituye la prueba OAuth/Gmail real. No se instaló Apps Script, no se configuraron propiedades ni se creó trigger.


## Prueba integral del Worker receptor

El workflow ejecuta también una prueba sintética de extremo a extremo contra el Worker local y D1/Miniflare. Se verifican secreto inválido (401), orden de un remitente autorizado (simulada, sin ejecución), detección idempotente de duplicados y rechazo de remitente desconocido sin acción. La prueba utiliza un servicio y un remitente ficticios, no se conecta a Gmail y no envía el correo generado en outbox. Run 417: success.
