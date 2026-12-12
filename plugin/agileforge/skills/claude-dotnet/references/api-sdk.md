# SDK de Claude y de MCP en C#: API de referencia

Apoyo para `claude-dotnet`. Verificado con Context7 el 2026-12-12 (SDK `Anthropic` para C#, documentación de `modelcontextprotocol/csharp-sdk`). Revisa la versión instalada antes de copiar: ambos SDK cambian rápido.

## Cliente de Claude (`Anthropic`)
```csharp
var client = new AnthropicClient(new ClientOptions
{
    ApiKey = secretos.Obtener("ANTHROPIC_API_KEY"), // del baúl o variable de entorno, nunca en appsettings
    MaxRetries = 3,                                  // reintenta 429/5xx con espera creciente
    Timeout = TimeSpan.FromMinutes(5),
});
```
- Integración con `Microsoft.Extensions.AI`: `IChatClient chat = client.AsIChatClient(defaultModelId: config.Modelo, defaultMaxOutputTokens: 4096);` y registrarlo en DI con `AddChatClient`.
- Razones de parada a manejar: `end_turn` (fin), `tool_use` (ejecutar herramientas y devolver `tool_result`), `max_tokens` (respuesta cortada: pedir continuación o subir límite), `pause_turn` (devolver la conversación tal cual para que continúe), `refusal` (no reintentar con el mismo contenido; registrar y escalar).
- Registrar `usage` de cada respuesta: tokens de entrada, salida, `cache_creation_input_tokens` y `cache_read_input_tokens`.

## MCP (`ModelContextProtocol`)
| Paquete | Úsalo para |
|---|---|
| `ModelContextProtocol.Core` | Solo cliente o API de bajo nivel, mínimas dependencias |
| `ModelContextProtocol` | Hosting + DI, servidores stdio (la mayoría de proyectos) |
| `ModelContextProtocol.AspNetCore` | Servidores MCP por HTTP |

Cliente remoto (Streamable HTTP):
```csharp
var transporte = new HttpClientTransport(new HttpClientTransportOptions
{
    Endpoint = new Uri(config.McpUrl),
    TransportMode = HttpTransportMode.StreamableHttp,
    ConnectionTimeout = TimeSpan.FromSeconds(30),
    AdditionalHeaders = new Dictionary<string, string> { ["X-Api-Key"] = secretos.Obtener("MCP_KEY") },
});
await using var mcp = await McpClient.CreateAsync(transporte);
var herramientas = (await mcp.ListToolsAsync()).Where(h => permitidas.Contains(h.Name)).ToList();
var resultado = await mcp.CallToolAsync("nombre", argumentos, cancellationToken: ct);
```
- Prefiere Streamable HTTP; SSE solo por compatibilidad con servidores viejos.
- En servidores stdio, los registros van a stderr: escribir en stdout corrompe el protocolo.
- Al lanzar servidores stdio de terceros, no les pases todo el entorno del proceso padre (contiene secretos); define solo las variables necesarias.
- Comprueba las capacidades negociadas del servidor antes de usar prompts, recursos o completions.
