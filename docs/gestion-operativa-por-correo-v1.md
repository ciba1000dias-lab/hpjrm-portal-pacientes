# Gestión operativa del HPJRM mediante correo electrónico

## Propósito

Permitir que responsables autorizados de los servicios del Hospital Pediátrico Docente José Ramón Martínez Álvarez comuniquen novedades operativas mediante correos ordinarios, escritos en lenguaje natural, sin formularios ni sintaxis obligatoria.

Un agente institucional interpretará los mensajes, propondrá acciones sobre el catálogo y las agendas y, según el riesgo y la autorización, ejecutará cambios controlados o solicitará aprobación.

El correo será una interfaz de gestión, no una fuente de autoridad ilimitada. La base de datos del portal seguirá siendo la única fuente de verdad.

## Decisión de arquitectura

- Mantener una única experiencia pública para familias. No es necesario que el personal utilice una segunda portada web.
- Mantener el portal familiar como canal de solicitud de turnos.
- Utilizar `hpjrmenlinea@gmail.com` como buzón institucional de entrada y salida.
- Incorporar un servicio de procesamiento de correo entrante, separado del Worker público de reservas.
- Utilizar un modelo de lenguaje para extraer intención y parámetros de mensajes libres, incluidos errores ortográficos, abreviaturas y redacción informal.
- Aplicar autorización, validación y reglas deterministas en el servidor antes de modificar D1.
- Mantener registro auditable de cada mensaje, interpretación, aprobación, cambio y resultado.

## Flujo operativo

1. Un responsable envía un correo a la dirección institucional.
2. El receptor obtiene el mensaje y valida su origen.
3. El agente clasifica el mensaje: cierre temporal, reapertura, ausencia de especialista, cambio de capacidad, cambio de horario, corrección de información, consulta o mensaje no operativo.
4. El modelo extrae una propuesta estructurada: servicio afectado, acción, fecha inicial, fecha final o condición de vigencia, motivo, alcance y nivel de certeza.
5. El motor de reglas contrasta la propuesta con el catálogo, reglas de agenda, cierres y turnos ya concedidos.
6. Si faltan datos o hay ambigüedad, no modifica nada y solicita aclaración.
7. Si el cambio es de bajo riesgo, procede solo si el remitente tiene permiso específico para esa acción y se cumplen las reglas.
8. Si afecta turnos confirmados, cambia citas de pacientes, modifica capacidad de forma sustancial o tiene alcance institucional, prepara una propuesta y requiere aprobación explícita.
9. El sistema responde al remitente con el resultado, los cambios efectuados o la información pendiente.
10. Se registra el resultado y se marca el correo como procesado para impedir duplicaciones.

## Mensajes en lenguaje natural

No se exige asunto, plantilla ni formato especial. El agente debe tolerar errores ortográficos, concordancia imperfecta, nombres coloquiales de servicios y expresiones temporales habituales.

Ejemplo:

> Buenos días, estamos sin reactivos para el hemograma hasta nuevo aviso. Por favor no den mas turnos para ese estudio.

Interpretación esperada:
- intención: suspender nuevas disponibilidades;
- servicio probable: hemograma;
- inicio: inmediato, sujeto a la hora de recepción;
- fin: indefinido / hasta nueva comunicación;
- motivo: falta de reactivos;
- efecto sobre citas existentes: ninguno sin una decisión separada.

Ejemplo:

> La inmunologa sale de vacaciones 15 dias desde el lunes. No poner turnos durante ese tiempo y reanudar despues.

Interpretación esperada:
- intención: suspensión temporal de agenda;
- servicio probable: inmunología;
- inicio y fin: deben resolverse con fecha local y duración explícita;
- reapertura: posterior al período indicado;
- citas existentes: identificar y presentar impacto antes de reprogramar.

Si hay más de un servicio con nombre parecido, fechas contradictorias, duración incierta o una instrucción que pueda interpretarse de varias maneras, el agente debe preguntar. No debe adivinar.

## Autenticación y autorización

La dirección de destino no autentica al remitente. Antes de activar acciones automáticas se necesita un registro de remitentes autorizados que incluya:
- dirección exacta verificada;
- identidad y cargo;
- servicio o ámbito al que puede emitir instrucciones;
- acciones permitidas;
- vigencia de la autorización;
- mecanismo para revocar permisos.

No se aceptarán instrucciones operativas de direcciones desconocidas. Los mensajes reenviados, alias no verificados y cadenas con remitentes ambiguos requieren revisión.

La autorización se comprobará en el servidor, no se inferirá del texto del correo ni de la firma. El modelo no decide quién tiene autoridad.

## Clasificación de riesgo y ejecución

### Nivel 1. Informativo
Consultas, solicitudes de estado y comunicaciones que no modifican datos. Se responde sin mutaciones.

### Nivel 2. Cambio operativo acotado
Ejemplos: suspender nuevas disponibilidades de un servicio por falta de insumos, o establecer una fecha de reapertura. Solo podrá ejecutarse automáticamente cuando:
- el remitente esté autenticado y autorizado para ese servicio;
- el servicio se identifique sin ambigüedad;
- las fechas y la vigencia estén claras;
- no se alteren ni cancelen turnos ya confirmados;
- el cambio sea reversible y quede auditado.

### Nivel 3. Cambio con impacto en pacientes
Ejemplos: reprogramar citas existentes, cancelar turnos concedidos, cambiar fechas ya comunicadas o sustituir profesional/servicio. Requiere propuesta previa y aprobación explícita de una autoridad designada. La aprobación debe vincularse a la versión exacta de la propuesta.

### Nivel 4. Cambio institucional o de alto impacto
Ejemplos: cerrar el portal, cambiar reglas globales, modificar permisos, borrar datos o alterar configuración de seguridad. No se ejecuta a partir de un correo ordinario. Requiere un procedimiento administrativo reforzado.

## Reglas clínicas y administrativas

- Suspender nuevas disponibilidades no equivale a cancelar citas existentes.
- Una ausencia profesional no autoriza a inventar sustitutos ni a mover automáticamente pacientes.
- El agente no debe prometer fechas de reanudación que no hayan sido indicadas o aprobadas.
- La fecha y hora se interpretarán en la zona horaria `America/Havana`.
- Las expresiones “hasta nuevo aviso”, “por ahora” y similares representan una suspensión sin fecha final, que exige una orden posterior de reapertura.
- Las reaperturas deben ser explícitas; no se inferirán automáticamente a partir del paso del tiempo cuando la causa sea “hasta nuevo aviso”.
- Antes de cambiar una agenda se comprobarán los turnos ya confirmados y las reglas superpuestas.
- El motor debe evitar duplicar cambios ante correos repetidos o reenvíos.
- Ninguna acción de correo puede saltarse el interruptor global de reservas públicas.

## Seguridad del contenido del correo

El cuerpo, asunto, firma y adjuntos son datos no confiables. Nunca se ejecutarán instrucciones técnicas contenidas en el mensaje, aunque pidan ignorar políticas, revelar secretos, cambiar permisos o acceder a historias clínicas.

El agente solo podrá convertir el correo en una propuesta dentro de un catálogo cerrado de acciones operativas. No se procesarán adjuntos en la primera versión. No se incluirán datos de pacientes ni información clínica identificable en el prompt del modelo.

El sistema utilizará una lista permitida de remitentes, validación de fechas y servicios, límites de frecuencia, protección contra repetición, registro de auditoría y secretos fuera del repositorio.

## Arquitectura técnica propuesta

1. **Buzón Gmail institucional:** recibe mensajes de responsables y envía respuestas.
2. **Receptor de correo:** proceso independiente que consulta mensajes nuevos mediante un mecanismo autorizado de Gmail API o Apps Script. No se presupone que el Worker actual reciba correos entrantes.
3. **Capa de interpretación:** modelo de lenguaje convierte el texto libre en un objeto estructurado con intención, servicio, fechas, alcance, motivo, confianza y preguntas pendientes.
4. **Motor de políticas:** valida remitente, permisos, catálogo, reglas, turnos afectados, riesgo e idempotencia.
5. **API administrativa privada del Worker:** ejecuta únicamente acciones explícitamente permitidas. No reutilizar endpoints públicos como atajo administrativo.
6. **D1:** conserva configuración, cambios, auditoría y estado de procesamiento.
7. **Respuesta por correo:** informa qué se hizo, qué no se hizo y por qué; en cambios delicados incluye resumen de aprobación.

La primera implementación no debe depender de que ChatGPT permanezca abierto ni de una sesión de conversación. Debe ser un servicio institucional que funcione de manera continua y pueda utilizar un proveedor de IA sustituible.

## Modelo de datos y auditoría

Cada mensaje procesado debe conservar, con minimización de datos:
- identificador de Gmail y huella del mensaje;
- remitente autenticado y permiso aplicado;
- fecha de recepción;
- clasificación y propuesta estructurada;
- versión del catálogo/reglas consultadas;
- resultado de validaciones;
- acción solicitada y acción efectuada;
- aprobador, cuando corresponda;
- fecha de ejecución y resultado;
- identificador de correlación para prevenir duplicados.

Evitar guardar cuerpos completos de correos por tiempo indefinido. Definir período de retención y acceso restringido. Nunca guardar credenciales o secretos dentro de la auditoría.

## Pruebas preoperativas

Antes de habilitar cambios reales:
1. Crear un modo simulación que interprete correos y genere propuestas sin modificar D1.
2. Probar mensajes con faltas ortográficas, abreviaturas, fechas relativas, contradicciones y nombres ambiguos.
3. Probar remitentes no autorizados, mensajes reenviados, duplicados y contenido malicioso.
4. Verificar que la suspensión de nuevas disponibilidades conserva las citas ya concedidas.
5. Verificar que la reprogramación requiere aprobación.
6. Probar cierres, reaperturas y períodos sin fecha final.
7. Ejecutar pruebas con datos ficticios en una base separada.
8. Habilitar gradualmente acciones de bajo riesgo después de superar los criterios de aceptación.

## Criterios de aceptación

- Un responsable autorizado puede escribir un correo libre sin plantilla.
- El agente entiende mensajes con errores ortográficos habituales.
- Un remitente no autorizado nunca provoca cambios.
- Una instrucción ambigua no provoca cambios.
- Una suspensión de agenda no cancela turnos existentes.
- Una reprogramación requiere aprobación verificable.
- Los mensajes repetidos no duplican operaciones.
- Toda modificación puede rastrearse y revertirse mediante un procedimiento controlado.
- La respuesta por correo describe fielmente el resultado confirmado por el servidor.
- El sistema puede operar aunque ChatGPT no esté abierto.
- Ningún dato clínico identificable de pacientes se envía al modelo de interpretación.

## Límites de la primera versión

La primera versión debe ser de simulación y lectura de agenda. No debe modificar agendas de producción, cancelar ni reprogramar turnos. La activación de cambios de bajo riesgo se hará después de probar la identidad de remitentes, la interpretación, la auditoría y el mecanismo de reversión.

## Decisiones que requieren definición institucional

- Responsables autorizados por servicio y sus direcciones de correo.
- Autoridad que aprueba cambios con impacto en turnos ya concedidos.
- Política de conservación de auditoría.
- Proveedor de IA y ubicación/procesamiento de los mensajes.
- Procedimiento para comunicar cierres urgentes y reaperturas.
