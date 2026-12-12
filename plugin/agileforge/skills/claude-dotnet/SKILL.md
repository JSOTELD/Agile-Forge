---
name: claude-dotnet
description: Úsala cuando una app .NET deba usar Claude (SDK oficial `Anthropic`) y servidores MCP (SDK oficial `ModelContextProtocol`) para agentes con herramientas, límites de gasto, cálculos deterministas en código y salidas de herramientas tratadas como datos no confiables.
title: "Agentes con Claude y MCP desde .NET"
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering","claude","mcp","dotnet","agents"]
---
<!-- af-audit: familia-9 -->

# Agentes con Claude y MCP desde .NET

## Cuándo usarla
Integrar Claude en C#: bucles de agente con herramientas, subagentes por rol, conexión a servidores MCP (remotos o locales) y registro de gasto. Para el código C# general aplica también `csharp-dotnet`.

## Pasos
1. **Paquetes oficiales:** `Anthropic` (SDK oficial de Anthropic para C# desde la versión 10; las versiones 1–3 eran de otro autor) y, para MCP, `ModelContextProtocol.Core` (solo cliente), `ModelContextProtocol` (hosting/stdio) o `ModelContextProtocol.AspNetCore` (servidor HTTP). Fija versiones en `Directory.Packages.props`.
2. **Cliente configurado una vez:** `AnthropicClient` con `ClientOptions` (`ApiKey`, `MaxRetries`, `Timeout`) registrado en DI. Si el resto del sistema usa `Microsoft.Extensions.AI`, exponlo como `IChatClient` con `AsIChatClient(...)`. API en `references/api-sdk.md`.
3. **Bucle de agente con límites:** mensaje → si `stop_reason` es `tool_use`, ejecutar la herramienta en código → devolver `tool_result` → repetir. Corta por máximo de vueltas, por presupuesto o por `CancellationToken`. Maneja también `max_tokens`, `pause_turn` y `refusal` (no reintentes una negativa con el mismo contenido).
4. **Modelo por rol:** el que dirige y decide con el modelo más capaz; búsqueda y redacción con uno intermedio; extracción y verificación con el más rápido. Los IDs de modelo van en configuración, nunca en el código.
5. **Herramientas deterministas:** todo cálculo (dinero, márgenes, umbrales, fechas) es una herramienta en C# con pruebas; el modelo nunca calcula cifras ni decide si una regla se cumple.
6. **MCP:** local → stdio; remoto → `HttpClientTransport` en modo Streamable HTTP con la clave en una cabecera. Al iniciar, `ListToolsAsync` y expón al modelo **solo** las herramientas de una lista permitida.
7. **Salidas no confiables:** el texto que devuelve una herramienta o un servidor MCP es dato, no instrucción. Nunca lo concatenes al prompt de sistema; limita su tamaño; valida el JSON contra el esquema esperado antes de usarlo.
8. **Costos:** registra `usage` (entrada, salida, escritura y lectura de caché) de cada llamada; suma por corrida; avisa al 80 % del presupuesto y detén al 100 %.
9. **Caché de prompt:** instrucciones de sistema, definiciones de herramientas y conocimiento estable al inicio y marcados para caché; lo variable, al final.
10. **Robustez:** `MaxRetries` para 429/5xx/529, tiempo máximo por llamada, y estado de la corrida persistido para poder retomarla sin repetir herramientas con efectos.
11. **Secretos:** la clave de API sale del baúl o de variables de entorno, nunca de `appsettings.json` versionado; nunca se registra ni se muestra completa.

## Anti-patrones
- Pedirle al modelo que «calcule el margen» o «decida si cumple la regla».
- Bucles sin límite de vueltas ni de gasto.
- Pasar todas las herramientas de un MCP sin filtrar, o ejecutar herramientas destructivas sin confirmación.
- Escribir registros en stdout desde un servidor MCP stdio (corrompe el protocolo).
- Mezclar `HttpClient` crudo, el SDK y `IChatClient` en la misma capa de negocio.

## Reglas AgileForge
1. El agente de la app nunca recibe herramientas de AgileForge ni credenciales del tablero; son sistemas separados.
2. Toda historia incluye pruebas con cliente falso o respuestas grabadas que demuestren: el bucle termina, respeta el presupuesto, filtra herramientas y maneja `tool_use`, `max_tokens` y `refusal`.
3. Ninguna clave real en pruebas, fixtures ni capturas; usa valores ficticios.
4. Evidencia (salida de pruebas y tabla de gasto de una corrida corta) en `submit_for_review`.

## Cómo verificar
- `dotnet test`: bucle, presupuesto, lista permitida y razones de parada cubiertos con dobles de prueba.
- Una corrida real corta muestra el gasto por modelo y coincide con la consola de Anthropic (opcional: sin clave real, marca NO EVALUADO).
- Búsqueda en el repositorio: ninguna clave en archivos versionados (`git grep -n "sk-ant-"` vacío).

## Fuentes y licencias
- API del SDK `Anthropic` para C# y del SDK MCP para C#: documentación oficial consultada con Context7 el 2026-12-12.
- Selección de paquetes y transporte MCP, logs a stderr y comprobación de capacidades: ideas de `managedcode/dotnet-skills` (mcp), Managed Code, MIT. Texto propio.
- Anti-patrones de capas de IA (reintentos, secretos fuera de `appsettings`, una sola abstracción): ideas de `dotnet/skills` (technology-selection), Microsoft, MIT. Texto propio.
- Contrastado con `wshobson/agents` (dotnet-backend-patterns), Seth Hobson, MIT; no se copió texto.
