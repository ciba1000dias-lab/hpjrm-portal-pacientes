# Etapa 4. Piloto controlado de preproducción

## Alcance

La etapa 4 es un piloto institucional aislado, no una puesta en marcha asistencial. Se probará el recorrido completo con mensajes sintéticos, buzones de prueba, remitentes ficticios y una copia desidentificada o vacía de D1. No se utilizarán pacientes, familias, agendas reales ni datos clínicos.

La etapa se ejecutará solo después de cerrar las puertas de la etapa 3 y obtener autorización específica para cada integración externa. Este documento no constituye esa autorización.

## Objetivos

1. Comprobar que Gmail, Apps Script, Worker y D1 de pruebas se comunican de forma fiable.
2. Verificar autenticación del correo, verificación de remitentes, permisos y alcance.
3. Confirmar que las instrucciones ambiguas solicitan aclaración y nunca producen propuestas.
4. Verificar acuses, ofertas, aceptación/cancelación simuladas, recordatorios y alertas.
5. Medir idempotencia, tiempos de procesamiento, reintentos, límites y recuperación.
6. Confirmar que el sistema se detiene de forma segura ante fallos o agotamiento de cuotas.

## Entorno obligatorio

- `EMAIL_TEST_RECIPIENT` debe apuntar a un buzón de ensayo controlado y distinto de `EMAIL_FROM`. La ruta de prueba de correo no debe utilizar el buzón institucional ni direcciones de familias.
- Worker separado de producción, con URL y credenciales identificadas como pruebas.
- Base D1 separada, creada desde cero o con datos sintéticos. Nunca copiar datos personales de producción.
- Buzón Gmail de prueba; no usar el buzón institucional productivo como destinatario de mensajes de prueba sin autorización.
- `APP_MODE=staging`.
- `PUBLIC_BOOKING_ENABLED=false` en Worker y D1.
- Remitentes ficticios controlados por el equipo de pruebas.
- `OPERATIONAL_ALERT_EMAIL` dirigido a un buzón de prueba.
- Secretos únicos del entorno de pruebas, nunca reutilizados en producción.
- Apps Script sin trigger permanente inicialmente; polling manual y supervisado.
- Cron de Cloudflare deshabilitado inicialmente; invocación manual de tareas en entorno de pruebas o trigger temporal autorizado.

## Casos de prueba de aceptación

| ID | Escenario | Resultado esperado |
|---|---|---|
| P01 | Correo desde remitente no verificado | Se registra como no autorizado; no se ejecuta ni se responde automáticamente |
| P02 | SPF/DKIM/DMARC fallido o dominio no alineado | Se rechaza la autenticación |
| P03 | Código de verificación correcto | Remitente pasa a verificado pero permanece inactivo |
| P04 | Código repetido, vencido o con intentos agotados | Se rechaza y queda auditado |
| P05 | Remitente verificado sin activación | No obtiene capacidad de emitir instrucciones |
| P06 | Remitente activo sin permiso de servicio | Se deniega la instrucción |
| P07 | Instrucción inequívoca permitida | Se crea propuesta para revisión; no se modifica agenda |
| P08 | Instrucción ambigua o incompleta | Se genera solicitud de aclaración; no se crea acción ejecutable |
| P09 | Reenvío del mismo mensaje | Idempotencia: no duplica propuesta ni respuesta |
| P10 | Propuesta de ausencia aprobada en datos ficticios | Se generan ofertas y se encolan notificaciones |
| P11 | Familia de prueba acepta oferta | Solo se modifica el turno sintético correspondiente |
| P12 | Familia de prueba cancela oferta | Solo se cancela el turno sintético correspondiente |
| P13 | Oferta vencida o capacidad ocupada | No cambia el turno original |
| P14 | Relay Gmail devuelve 429/5xx | Se detiene el lote, se abre circuito y se aplica backoff |
| P15 | Presupuesto diario agotado | El relay deja de consultar el Worker hasta el siguiente día local |
| P16 | Correo de salida falla cuatro veces | Se agota la cola y se genera una alerta deduplicada |
| P17 | Resumen diario | Llega una sola vez al buzón de prueba y no contiene datos personales |
| P18 | Reintento después de caída | Se recupera sin duplicar comunicaciones ni operaciones |

## Métricas y umbrales

- Cero modificaciones de agendas reales.
- Cero mensajes enviados a familias o destinatarios no incluidos en la lista de prueba.
- Cero exposición de nombres, diagnósticos, fecha de nacimiento, historia clínica o contacto en logs operativos.
- 100 % de duplicados de mensaje controlados por idempotencia.
- 100 % de instrucciones ambiguas detenidas.
- Cero activaciones automáticas de remitentes.
- Cero ejecución automática de cambios de agenda.
- Toda notificación de prueba con registro de outbox, intento, resultado y clave de idempotencia.
- Circuit breaker y presupuesto diario demostrados mediante fallos inducidos.
- Restauración desde backup de prueba demostrada.

## Secuencia del piloto

### Fase A. Pruebas manuales
Un administrador ejecuta cada caso de la matriz con datos sintéticos. Se conserva evidencia técnica sin datos personales.

### Fase B. Modo sombra
Se permite el polling supervisado de un buzón de pruebas. El Worker interpreta y registra propuestas, pero el equipo revisa cada resultado. No se instalan triggers permanentes.

### Fase C. Notificaciones de prueba
Se habilitan las colas de salida únicamente con destinatarios de prueba. Se verifican enlaces, expiración, aceptación, cancelación y deduplicación.

### Fase D. Resiliencia
Se simulan indisponibilidad del Worker, errores del relay, cuota agotada, fallos de Gmail y restauración de D1. El equipo verifica la parada segura y la recuperación.

### Fase E. Informe de cierre
Se documentan casos aprobados, fallidos, incidencias, evidencias, métricas, riesgos residuales y recomendación. Cualquier fallo crítico reinicia la validación tras corregirse.

## Criterios para salir del piloto

- Todos los casos críticos aprobados.
- CI en verde y revisión manual del código.
- Backup y restauración verificados.
- Sin defectos críticos/altos pendientes.
- Seguridad y protección de datos aprobadas por responsables institucionales.
- Responsable de operación y responsable de contingencia designados.
- Autorización institucional documentada para la siguiente fase.

## Fuera de alcance

La etapa 4 no autoriza aplicar migraciones a D1 productiva, desplegar cambios a producción, instalar o activar triggers productivos, activar remitentes reales, enviar correos a familias, modificar/cancelar/reprogramar turnos reales ni habilitar reservas públicas.

## Estado actual

Preparación documental y automatizaciones de prueba incorporadas en la rama de desarrollo. El piloto no se ha ejecutado. La validación automatizada de código y esquema está aprobada en GitHub Actions (run 271). La etapa 3 sigue pendiente de revisión manual, backup/restauración y pruebas externas. No hay autorización para activar servicios reales.

## Control adicional: resultados inciertos de entrega

Las pruebas P14, P16 y P18 deben cubrir explícitamente la cuarentena de entregas inciertas:

- Simular que el proveedor acepta un correo y que el Worker pierde la confirmación antes de registrar `sent`.
- Comprobar que la fila termina en `uncertain`, no vuelve a `queued` y no se reenvía en ciclos posteriores.
- Comprobar que el preflight bloquea la etapa mientras haya filas inciertas y que el resumen diario refleja su cantidad.
- Simular una fila `sending` con más de diez minutos y comprobar que pasa a `uncertain`.
- Documentar la conciliación con evidencia del proveedor. No se permite reintento automático ni modificación directa de D1.

La interfaz/API administrativa de conciliación está implementada en la PR #28 y probada con SQLite y D1 local. La ruta permanece deshabilitada por defecto. El piloto con notificaciones sigue bloqueado hasta validar la migración y la integración en un entorno remoto aislado autorizado.


### Bloqueo adicional de conciliación
La validación remota/piloto requiere aplicar la migración 0019 únicamente en una D1 aislada autorizada y verificar la conciliación allí. El preflight verifica la presencia de `admin_retry_count` en las cuatro colas. Ninguna fila incierta puede resolverse por SQL manual. La bandera de conciliación permanece apagada y no se han enviado comunicaciones reales.


### Actualización de preparación técnica (18-12-2026)

La interfaz/API administrativa de conciliación ya está desarrollada en la PR #28 y cuenta con pruebas de comportamiento, concurrencia, auditoría, SQLite y runtime local D1. Su bandera permanece apagada por defecto. No se ha aplicado la migración 0019 a una D1 remota ni se ha habilitado la ruta.

La prueba integral local del receptor institucional (run 417) confirmó autenticación del relay, simulación de una orden autorizada, idempotencia ante duplicados y rechazo de remitentes desconocidos sin generar acciones. Los datos fueron sintéticos y la respuesta quedó en outbox; no se ejecutaron notificaciones.

El piloto sigue bloqueado hasta disponer de un entorno remoto aislado de Cloudflare, validar OAuth/Gmail real con buzón de pruebas, probar Telegram si se habilita, verificar respaldo/restauración y completar la autorización institucional. No se deben usar las bases de datos actuales como entorno de prueba ni activar reservas públicas.
