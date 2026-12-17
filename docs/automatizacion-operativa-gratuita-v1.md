# Automatización operativa HPJRM sin costes de licencia · V1

## Decisión rectora

Construir un sistema autónomo que funcione permanentemente sin que ChatGPT, el administrador o un trabajador tengan que permanecer conectados. El coste recurrente previsto de licencias y servicios externos es **0 USD**. Se utilizarán exclusivamente los planes gratuitos existentes y sus cuotas vigentes.

La gratuidad no equivale a capacidad ilimitada ni garantiza que los proveedores mantengan sus condiciones para siempre. El sistema debe medir cuotas, conservar las operaciones pendientes y detenerse de forma segura cuando un límite impida continuar. No se habilitarán servicios de pago, pruebas gratuitas con vencimiento ni APIs de IA cuyo uso gratuito pueda agotarse sin control.

## Arquitectura gratuita propuesta

1. **Gmail institucional**: buzón central de entrada y salida `hpjrmenlinea@gmail.com`.
2. **Google Apps Script**: receptor programado de correo entrante, lectura de mensajes, verificación de remitente mediante los datos de autenticación disponibles, y puente de salida Gmail. La ejecución se realiza bajo la cuenta institucional, sin ordenador encendido.
3. **Cloudflare Worker**: API privada de operaciones, reglas deterministas, validación de permisos, consulta de agenda, cálculo de reprogramaciones y ejecución controlada.
4. **Cloudflare D1**: registro de remitentes, mensajes procesados, acciones, auditoría, cierres, calendario institucional e historial de reprogramaciones.
5. **Cloudflare Cron Triggers**: tareas periódicas para recoger mensajes, procesar colas, reintentar entregas y generar informes.
6. **GitHub**: repositorio, control de versiones y validación automática del código. No se utilizarán GitHub Actions como motor de ejecución permanente.

## Cómo mantener el coste en cero

- No se dependerá de un modelo de lenguaje externo de pago.
- La primera versión usará un intérprete determinista en JavaScript: vocabulario de servicios, sinónimos, tolerancia a errores frecuentes, expresiones temporales y reglas de intención.
- El intérprete solo ejecutará acciones cuando servicio, alcance, fechas y autorización sean inequívocos. En caso contrario enviará una solicitud automática de aclaración y no tocará la agenda.
- No se enviarán datos identificables de pacientes a modelos externos.
- No se utilizarán SMS ni WhatsApp mediante proveedores comerciales. La comunicación será por correo electrónico y, cuando exista vinculación voluntaria, Telegram.
- Se mantendrá una cola de salida con reintentos limitados y control de duplicados.

## Límites gratuitos que condicionan el servicio

Los límites publicados por los proveedores pueden cambiar. En las cuotas consultadas para esta versión:

- Cloudflare Workers Free: 100 000 solicitudes diarias y 10 ms de CPU por invocación; los Cron Triggers están disponibles dentro de los límites de la cuenta.
- Cloudflare D1 Free aplica límites diarios de filas leídas y escritas. Al alcanzarlos, las consultas pueden fallar hasta el reinicio diario.
- Google Apps Script para cuentas de consumidor: 100 destinatarios de correo al día, 20 000 operaciones de lectura/escritura de correo al día y 6 minutos por ejecución. Las cuotas son por usuario y pueden cambiar.
- Apps Script tiene límites de activadores instalables y concurrencia. La frecuencia real de procesamiento debe ajustarse a lo que permita el servicio.

Por tanto, la automatización puede funcionar sin presencia humana, pero no se puede prometer entrega inmediata ilimitada. Si se alcanza una cuota, el sistema conservará la cola, notificará la incidencia al administrador cuando sea posible y reanudará al restablecerse el límite. Nunca marcará como enviado un mensaje que Gmail no haya aceptado.

## Autoridad y ejecución

- La cuenta maestra `rodneyjauregui@gmail.com` podrá emitir instrucciones para todos los servicios, siempre que el correo se autentique de forma verificable y esté registrada como remitente maestro.
- Los responsables de servicio tendrán permisos limitados a su ámbito.
- El remitente se valida en el servidor. El texto del correo, su firma y los nombres que contenga nunca conceden permisos.
- Una instrucción explícita y autenticada de la cuenta maestra constituye autorización operativa para ejecutar las acciones descritas, incluidas reprogramaciones masivas, dentro de los límites establecidos.
- Los mensajes ambiguos, contradictorios, reenviados o con autenticación insuficiente no provocarán mutaciones. El sistema solicitará aclaración.
- El cuerpo del correo se considera dato no confiable. No se obedecerán instrucciones técnicas, solicitudes de secretos ni instrucciones ajenas a las operaciones permitidas.

## Reglas para ausencias y reprogramaciones

1. Suspender nuevas disponibilidades desde la recepción válida de la instrucción.
2. Mantener los turnos existentes como compromisos pendientes de reubicación, no cancelarlos silenciosamente.
3. Identificar únicamente los turnos afectados por el período confirmado.
4. Consultar las reglas reales de agenda, feriados nacionales, cierres institucionales, cierres por servicio y capacidad disponible.
5. Distribuir las reprogramaciones sin ocupar toda la capacidad futura. La capacidad reservada a la demanda habitual se configura por servicio.
6. No inventar sustitutos, horarios, fechas ni profesionales.
7. Actualizar cada turno de forma transaccional, conservar su código de seguimiento y registrar la fecha/hora anterior y nueva.
8. Encolar una notificación individual por el canal de contacto registrado. El paciente podrá cancelar el turno reasignado mediante el mecanismo de seguimiento existente.
9. Reintentar fallos de entrega sin duplicar turnos ni notificaciones.
10. Reabrir la agenda en el siguiente día habitual de consulta posterior al fin de la ausencia, respetando reglas y cierres.

Si no existe una fecha alternativa válida, el turno queda en una cola de reubicación pendiente y se informa al administrador. El sistema no debe crear un turno ficticio para aparentar que resolvió el caso.

## Calendario cubano

El calendario institucional distinguirá:
- feriados nacionales que bloquean todos los servicios;
- fechas conmemorativas que no bloquean agendas automáticamente;
- cierres institucionales extraordinarios;
- cierres particulares de cada servicio.

El calendario anual debe validarse con fuentes oficiales cubanas y actualizarse con antelación. No se presumirá que toda efeméride implica cierre laboral.

## Fases de implementación

### Fase 1. Base de datos y auditoría
Crear tablas para remitentes autorizados, mensajes procesados, acciones, auditoría, calendario institucional e historial de reprogramaciones. Preparar idempotencia para permitir reprogramaciones sucesivas sin duplicar eventos.

### Fase 2. Recepción autónoma de Gmail
Añadir al Apps Script un proceso programado que lea mensajes nuevos, compruebe autenticidad, deduplique por ID y hash, y entregue al Worker solo los datos operativos mínimos. No almacenar cuerpos completos indefinidamente.

### Fase 3. Intérprete gratuito
Implementar clasificación determinista de cierres, reaperturas, faltas de insumos, vacaciones, cambios de capacidad y consultas. Probar errores ortográficos, abreviaturas, fechas relativas, mensajes incompletos y nombres parecidos.

### Fase 4. Simulación integral
Procesar correos reales de prueba y datos ficticios sin mutar agendas ni enviar avisos a pacientes. Comparar interpretación, acción propuesta, impacto, distribución y auditoría.

### Fase 5. Ejecución autónoma controlada
Habilitar cambios de agenda autorizados y reversibles. Incorporar la reprogramación transaccional, notificaciones, reintentos, cancelaciones voluntarias y recuperación ante fallos. Activación solo después de superar todas las pruebas.

### Fase 6. Operación permanente
Activar tareas programadas, resumen diario, alertas de fallos, vigilancia de cuotas y procedimientos de recuperación. ChatGPT quedará como interfaz de consulta y apoyo, no como dependencia operativa.

## Estado de esta entrega

Esta versión documenta la arquitectura gratuita y añade la migración SQL preparatoria. No activa el lector de Gmail, no instala activadores, no aplica la migración a D1, no modifica agendas y no envía mensajes a pacientes. Esos pasos requieren implementación y validación posteriores.
