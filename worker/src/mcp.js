const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const SERVER_INFO = {
  name: "hpjrm-agent-access",
  title: "Portal HPJRM en línea",
  version: "1.0.0",
};

const TOOLS = [
  {
    name: "hpjrm_list_services",
    title: "Consultar servicios del HPJRM",
    description: "Devuelve el catálogo público de servicios activos del Hospital Pediátrico Docente José Ramón Martínez Álvarez, con categoría, descripción e indicaciones disponibles. No incluye información de pacientes.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: {
      type: "object",
      properties: {
        services: { type: "array", items: { type: "object" } },
        count: { type: "integer" },
      },
      required: ["services", "count"],
      additionalProperties: false,
    },
  },
  {
    name: "hpjrm_get_service_instructions",
    title: "Consultar indicaciones de un servicio",
    description: "Devuelve la descripción e indicaciones públicas de un servicio activo. No ofrece recomendaciones clínicas individualizadas.",
    inputSchema: {
      type: "object",
      properties: { service_id: { type: "string", pattern: "^[a-z0-9-]{2,40}$" } },
      required: ["service_id"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: { service: { type: "object" } },
      required: ["service"],
      additionalProperties: false,
    },
  },
  {
    name: "hpjrm_check_availability",
    title: "Consultar disponibilidad de turnos",
    description: "Consulta las fechas y cupos publicados para un servicio. La disponibilidad es informativa y no reserva un turno. Nunca inventes fechas ni horarios: presenta solo los devueltos por esta herramienta.",
    inputSchema: {
      type: "object",
      properties: {
        service_id: { type: "string", pattern: "^[a-z0-9-]{2,40}$" },
        from: { type: "string", format: "date", description: "Fecha inicial YYYY-MM-DD. Opcional." },
        to: { type: "string", format: "date", description: "Fecha final YYYY-MM-DD. Opcional; máximo 184 días desde from." },
      },
      required: ["service_id"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        service_id: { type: "string" },
        dates: { type: "array", items: { type: "object" } },
      },
      required: ["service_id", "dates"],
      additionalProperties: false,
    },
  },
];

function response(payload, status = 200, protocolVersion = "2025-03-26") {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "mcp-protocol-version": protocolVersion,
    },
  });
}

function rpcError(id, code, message, data) {
  return { jsonrpc: "2.0", id, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

function toolResult(data) {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: data,
    isError: false,
  };
}

function toolFailure(message) {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T12:00:00.000Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function callTool(name, args, env, listServices, calendar, dateWindow) {
  if (!env.DB) return toolFailure("El catálogo institucional no está disponible temporalmente.");

  if (name === "hpjrm_list_services") {
    const result = await listServices(env.DB);
    const services = result.results || [];
    return toolResult({ services, count: services.length });
  }

  if (name === "hpjrm_get_service_instructions") {
    if (!args || typeof args.service_id !== "string" || !/^[a-z0-9-]{2,40}$/.test(args.service_id)) {
      return toolFailure("Indique un identificador de servicio válido.");
    }
    const result = await listServices(env.DB);
    const service = (result.results || []).find((item) => item.id === args.service_id);
    if (!service) return toolFailure("No se encontró un servicio activo con ese identificador.");
    return toolResult({ service });
  }

  if (name === "hpjrm_check_availability") {
    if (!args || typeof args.service_id !== "string" || !/^[a-z0-9-]{2,40}$/.test(args.service_id)) {
      return toolFailure("Indique un identificador de servicio válido.");
    }
    if ((args.from !== undefined && !validDate(args.from)) || (args.to !== undefined && !validDate(args.to))) {
      return toolFailure("Las fechas deben tener el formato YYYY-MM-DD y ser fechas reales.");
    }
    const url = new URL("https://hpjrm.invalid/api/calendar");
    url.searchParams.set("service", args.service_id);
    if (args.from) url.searchParams.set("from", args.from);
    if (args.to) url.searchParams.set("to", args.to);
    const window = dateWindow(url);
    if (!window) return toolFailure("El intervalo no es válido. Utilice un rango de hasta 184 días.");
    const result = await calendar(env.DB, args.service_id, window.start, window.end);
    return toolResult(result);
  }

  return null;
}

export async function handleMcpRequest(request, env, listServices, calendar, dateWindow) {
  const requestedProtocol = request.headers.get("mcp-protocol-version");
  if (requestedProtocol && !MCP_PROTOCOL_VERSIONS.includes(requestedProtocol)) {
    return reply({ error: "Versión de protocolo MCP no compatible." }, 400);
  }
  const reply = (payload, status = 200, version = requestedProtocol || "2025-03-26") =>
    response(payload, status, version);

  if (request.method !== "POST") {
    return reply({ error: "Este endpoint MCP acepta solicitudes POST. Las herramientas disponibles son de solo lectura." }, 405);
  }

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return reply({ error: "Content-Type debe ser application/json." }, 415);
  }

  const raw = await request.text();
  if (raw.length > 65536) return reply({ error: "Solicitud demasiado grande." }, 413);

  let message;
  try {
    message = JSON.parse(raw);
  } catch {
    return reply(rpcError(null, -32700, "Parse error"), 400);
  }

  if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0" ||
      typeof message.method !== "string" ||
      (message.id !== undefined && !(typeof message.id === "string" || (typeof message.id === "number" && Number.isFinite(message.id))))) {
    return reply(rpcError(message?.id ?? null, -32600, "Invalid Request"), 400);
  }

  const hasId = Object.prototype.hasOwnProperty.call(message, "id");
  if (message.method === "notifications/initialized" || message.method === "notifications/cancelled") {
    return hasId ? response(rpcError(message.id, -32600, "Notifications must not include an id")) : new Response(null, { status: 202 });
  }
  if (!hasId) return new Response(null, { status: 202 });

  if (message.method === "initialize") {
    const requested = message.params?.protocolVersion;
    const protocolVersion = MCP_PROTOCOL_VERSIONS.includes(requested) ? requested : "2025-03-26";
    return reply({
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: "Servidor público de solo lectura del Portal HPJRM. Permite consultar servicios, indicaciones y disponibilidad. No crea, modifica ni cancela turnos. No proporciona datos personales ni historias clínicas. La disponibilidad no constituye una reserva."
      },
    }, 200, protocolVersion);
  }

  if (message.method === "ping") return reply({ jsonrpc: "2.0", id: message.id, result: {} });

  if (message.method === "tools/list") {
    return reply({ jsonrpc: "2.0", id: message.id, result: { tools: TOOLS } });
  }

  if (message.method === "tools/call") {
    const name = message.params?.name;
    const args = message.params?.arguments || {};
    if (typeof name !== "string") return reply(rpcError(message.id, -32602, "Missing tool name"));
    try {
      const result = await callTool(name, args, env, listServices, calendar, dateWindow);
      if (result === null) return reply(rpcError(message.id, -32602, "Unknown tool"));
      return reply({ jsonrpc: "2.0", id: message.id, result });
    } catch {
      return reply({ jsonrpc: "2.0", id: message.id, result: toolFailure("No se pudo consultar el servicio. Inténtelo nuevamente.") });
    }
  }

  return reply(rpcError(message.id, -32601, "Method not found"));
}
