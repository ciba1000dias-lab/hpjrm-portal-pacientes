# Interoperabilidad con asistentes virtuales · HPJRM Agent Access

## Objetivo

Permitir que una familia utilice un asistente virtual compatible para descubrir servicios, consultar requisitos y disponibilidad y, cuando el hospital habilite las operaciones transaccionales, solicitar o gestionar un turno a través de la misma API institucional que utiliza el portal web.

La API del HPJRM será la fuente única de verdad. No existirán agendas paralelas ni cupos reservados por separado para cada asistente.

## Principios

1. **Neutralidad frente al cliente:** una petición no se rechazará por proceder de ChatGPT, Gemini, otro agente o una automatización legítima. No se utilizará el encabezado `User-Agent` como mecanismo de autorización.
2. **Misma lógica de negocio:** web y asistentes consultarán el mismo catálogo, calendario, reglas, cierres y operaciones del Worker.
3. **Control en el servidor:** CORS no es autenticación. Las llamadas servidor-a-servidor no dependen de CORS; las operaciones de escritura requieren autorización propia.
4. **Consentimiento explícito:** el asistente debe presentar el servicio, fecha, hora, datos que enviará y canal de confirmación. Solo ejecutará la reserva después de que la persona confirme.
5. **Privacidad infantil:** recopilar únicamente los datos que exige el trámite. No entregar a los asistentes acceso a historias clínicas, diagnósticos, resultados ni índices internos.
6. **Idempotencia:** toda operación de escritura utilizará una clave única para evitar reservas duplicadas ante reintentos de red.
7. **Trazabilidad:** registrar el canal de origen (web, agente autorizado u otro), sin almacenar conversaciones completas ni prompts innecesarios.
8. **Accesibilidad y tolerancia a conexiones inestables:** respuestas compactas, errores comprensibles y posibilidad de reintentar sin duplicar operaciones.

## Estado actual comprobado en el código

- `GET /api/services`: catálogo público de servicios activos.
- `GET /api/calendar?service={id}&from={date}&to={date}`: disponibilidad de agenda, con ventana máxima de 184 días.
- `GET /api/health`: estado del Worker y valor efectivo de habilitación de reservas.
- `POST /api/appointments`: creación de turnos familiares, con validación, datos privados cifrados, clave de idempotencia y control de cupos. La operación respeta el interruptor global de reservas.
- `POST /api/archive/summary`: solicitud de resumen de historia clínica, también condicionada al interruptor global.
- Las rutas de seguimiento y soporte son independientes y no deben exponerse a un agente sin un mecanismo de verificación apropiado.

El interruptor de reservas públicas está actualmente desactivado. Por tanto, la API no debe confirmar nuevas reservas durante esta fase, ni desde la web ni desde un asistente. La compatibilidad con agentes no debe crear una vía alternativa para saltarse esa decisión.

## Arquitectura objetivo

### Capa 1. API HTTP y OpenAPI

Documentar los endpoints existentes y sus esquemas. Mantener las consultas públicas de catálogo y disponibilidad sin exigir una cuenta al asistente. Publicar documentación legible por máquinas y humanos.

### Capa 2. Adaptador MCP

Añadir un endpoint MCP remoto, compatible con transporte HTTP moderno, que exponga herramientas limitadas y tipadas:

- `hpjrm_list_services`: servicios activos, categoría, descripción e indicaciones públicas.
- `hpjrm_check_availability`: fechas y horarios disponibles para un servicio.
- `hpjrm_get_service_instructions`: requisitos e indicaciones públicas.
- `hpjrm_create_appointment`: futura operación de escritura, solo después de autorización delegada, consentimiento y confirmación explícita.
- `hpjrm_get_request_status`: futura consulta con verificación suficiente del solicitante.
- `hpjrm_cancel_appointment`: futura cancelación con verificación y confirmación explícita.

El adaptador MCP no implementará reglas de agenda propias. Llamará a las mismas funciones y validaciones del Worker.

### Capa 3. Autorización de operaciones

- Lecturas públicas: sin credenciales personales ni datos sensibles.
- Escrituras: autorización delegada de corta duración y alcance limitado, vinculada a la sesión/usuario cuando la plataforma cliente lo permita.
- No utilizar una clave maestra compartida incrustada en prompts, instrucciones de GPT, aplicaciones móviles o repositorios.
- No confiar en un campo enviado por el agente que diga que el usuario confirmó. La confirmación debe ser parte de un flujo verificable de autorización.
- Las credenciales de un asistente no concederán acceso administrativo.
- Aplicar límites de frecuencia por credencial/IP cuando corresponda, límites de tamaño, validación estricta, idempotencia y auditoría.
- No bloquear por ser un robot. Rechazar por falta de autorización, datos inválidos, cupo agotado, servicio no habilitado o abuso comprobable.

La solución OAuth/delegación concreta se seleccionará al implementar el adaptador, según los requisitos vigentes de los clientes que se integren. No se publicarán secretos ni se inventará una compatibilidad de autenticación que todavía no esté implementada.

## Flujo de reserva previsto

1. El asistente pregunta qué servicio necesita la familia.
2. Consulta el catálogo y explica las indicaciones publicadas.
3. Consulta la agenda actualizada.
4. Presenta alternativas reales devueltas por el servidor; nunca inventa horarios.
5. Recoge solo los datos exigidos por el formulario institucional.
6. Resume la operación y solicita confirmación explícita.
7. Obtiene autorización delegada para esa operación.
8. Envía la solicitud al endpoint institucional con una clave de idempotencia.
9. El Worker vuelve a comprobar el interruptor global, el servicio activo, la fecha, los cupos y las reglas.
10. Solo si la operación se confirma, devuelve el código de seguimiento y programa la notificación.
11. El asistente entrega a la familia el resultado exacto del servidor y recomienda conservar el código.

Si el interruptor está desactivado, el asistente explicará que la gestión está temporalmente cerrada. No intentará otra ruta, no repetirá indefinidamente la solicitud ni simulará una confirmación.

## Límites de privacidad y seguridad

- No exponer el catálogo interno de historias clínicas ni permitir búsquedas de pacientes.
- No enviar datos identificativos de menores a herramientas de consulta de disponibilidad.
- No incluir nombres, fecha de nacimiento, número de HC, teléfono o correo en parámetros URL, logs o trazas.
- La consulta de estado y cancelación requieren verificación adicional; un código de seguimiento aislado no debe habilitar operaciones sensibles.
- Las solicitudes de Archivo se mantendrán separadas de la reserva de consultas y exámenes.
- El asistente no ofrecerá diagnóstico ni sustituirá la valoración profesional.
- Las urgencias se derivarán a los servicios de emergencia, nunca a una cola automatizada de turnos.

## Fases de implementación

### Fase A. Contrato y descubrimiento (actual)
- Documentar las rutas públicas existentes.
- Definir las herramientas MCP, sus entradas y salidas.
- Identificar campos personales estrictamente necesarios.
- Mantener intactos los flujos actuales.

### Fase B. Consultas compatibles con agentes
- Implementar manifiesto de capacidades y especificación OpenAPI.
- Implementar MCP de solo lectura para catálogo, indicaciones y disponibilidad.
- Validar que un agente puede consultar sin depender de CORS del navegador.
- No permitir escrituras desde MCP en esta fase.

### Fase C. Escrituras delegadas
- Seleccionar e implementar OAuth/delegación o mecanismo equivalente seguro.
- Añadir autorización de alcance limitado, consentimiento verificable, idempotencia y trazabilidad del canal.
- Integrar la creación de turnos y solicitudes de Archivo solo después de pruebas en un entorno separado.
- Mantener el interruptor global como autoridad final.

### Fase D. Seguimiento y cancelación
- Diseñar verificación del solicitante.
- Exponer solo estados administrativos mínimos.
- Habilitar cancelación y, si se decide, reprogramación con confirmación explícita.

### Fase E. Integraciones
- Crear y probar una integración de ChatGPT mediante el mecanismo compatible vigente.
- Publicar documentación genérica para otros asistentes que consuman MCP u OpenAPI.
- No prometer compatibilidad con un producto hasta completar una prueba real de extremo a extremo.

## Criterios de aceptación

- Un asistente puede consultar catálogo, instrucciones y disponibilidad actualizados.
- El servidor no distingue ni rechaza a un cliente únicamente por ser automatizado.
- Un asistente no puede reservar si el interruptor global está desactivado.
- Un agente no puede consultar datos privados ni acceder al panel administrativo.
- Una reserva confirmada no se duplica ante reintentos.
- Los horarios y cupos provienen siempre del Worker/D1.
- No se filtran datos personales en URLs, logs o respuestas de lectura.
- La confirmación solo se comunica si el servidor devuelve éxito.
- La integración se prueba en un entorno independiente con datos ficticios antes de abrirla al público.

## Decisiones pendientes antes de las escrituras

1. Definir el método de autorización delegada compatible con los primeros clientes.
2. Definir qué datos personales serán obligatorios por tipo de servicio y cuáles puede introducir directamente la familia en una pantalla segura del portal.
3. Confirmar si el canal inicial será solo ChatGPT o si se priorizará un endpoint MCP genérico desde el comienzo.
4. Aprobar el tratamiento y conservación de registros técnicos del canal de origen.
