# Auditoría de skills — Familia 9 (.NET / escritorio / DevOps)

Fecha: 2026-12-12. Rama: `feat/equipos-de-trabajo`. Sin commits.

**Skills:** `csharp-dotnet`, `claude-dotnet`, `avalonia-ui`, `app-portable`.
**Agentes:** `devops-release` (app-portable), `gameplay-programmer` (csharp-dotnet). Packs equivalentes en `packs/software/devops_release.md` y `packs/videojuegos/gameplay_programmer.md`. **`claude-dotnet` y `avalonia-ui` son huérfanas:** ningún agente ni pack las usa; se asignan por proyecto con `.agileforge/roles/`.

Ninguna de las cuatro tiene equivalente en `~/.claude/skills`.

## Hechos verificados con Context7
- .NET 10: LTS, soporte hasta 2028-11-14, C# 14 por defecto. .NET 11: STS, publicado 2026-11-10, C# 15 (uniones, jerarquías cerradas; solo en .NET 11). **.NET 8 y 9 sin soporte desde 2026-11-10.**
- Single-file: solo ensamblados administrados; nativas aparte salvo `IncludeNativeLibrariesForSelfExtract`; extracción en `%TEMP%\.net` / `$HOME/.net` salvo `DOTNET_BUNDLE_EXTRACT_BASE_DIR`; IL3000 → `AppContext.BaseDirectory`.
- Avalonia 12: bindings compilados por defecto; headless con xUnit v3 / NUnit 4; renombres de DevTools, ReactiveUI, `Watermark`, `SystemDecorations`.
- CommunityToolkit.Mvvm: `[ObservableProperty]` sobre propiedades parciales es la forma actual.
- SDK `Anthropic` C#: `ClientOptions` (`ApiKey`, `MaxRetries`, `Timeout`), `AsIChatClient`. SDK MCP C#: paquetes `ModelContextProtocol.Core` / `ModelContextProtocol` / `.AspNetCore`, `HttpClientTransport` + `McpClient.CreateAsync`.

## Repositorios contrastados (9)
| Repositorio | Licencia | Estrellas (2026-12-12) | Último push | skill-audit | Uso |
|---|---|---|---|---|---|
| dotnet/skills (Microsoft) | MIT | 6551 | 2026-12-11 | REVIEW (licencia en raíz; `dotnet-test-runner` con 3 `.ps1` SA-SHELL, no ejecutados ni copiados) | Ideas AOT/trimming, capas de IA |
| Aaronontheweb/dotnet-skills (Aaron Stannard) | MIT | 1290 | 2026-12-03 | REVIEW (solo licencia en raíz) | Escalera de concurrencia, AOT |
| managedcode/dotnet-skills (Managed Code) | MIT | 533 | 2026-12-11 | REVIEW (solo licencia en raíz) | Paquetes/transporte MCP; contraste Avalonia |
| linuxdevel/Avalonia-skills (Arne Brune Olsen) | MIT | 65 | 2026-11-06 | REVIEW: SA-EXEC ×4 (`subprocess dotnet restore`), SA-NET ×2 (servidor local en 127.0.0.1) en `avalonia-pro-max/preview-server`; `install.sh` sugiere `curl \| bash` | Versiones y renombres 11→12 (solo texto) |
| wieslawsoltes/development-plugin-for-avalonia (W. Šoltés, contribuidor del núcleo) | MIT | 92 | 2026-03-27 | REVIEW (licencia en raíz); scripts Python de generación de docs en `scripts/`, no usados | Pruebas, hilos, accesibilidad |
| wshobson/agents (Seth Hobson) | MIT | 43473 | 2026-12-12 | REVIEW (licencia en raíz) | Contraste (dotnet-backend-patterns) |
| alirezarezvani/claude-skills | MIT | 31185 | 2026-12-05 | REVIEW (licencia en raíz); scripts Python | Contraste CI/CD para `devops-release` |
| github/awesome-copilot | MIT | 42055 | 2026-12-11 | no auditado (clon parcial sin checkout) | Descartado por tamaño (147 MB) |
| microsoft/skills | MIT | 3333 | 2026-12-11 | no clonado | Solapa con dotnet/skills |

Descartados: `wshaddix/dotnet-skills` y `richlander/dotnet-skills` (sin licencia), `glennawatson/CSharpAgentSkills` (4 estrellas), `danwalmsley/AvaloniaSkills` (0 estrellas), `irihitech/Semi.Avalonia` (librería de tema, 21 MB).

Ningún script de terceros se ejecutó ni se copió. Las cuatro skills integradas dan REVIEW solo por SA-LICENSE (texto propio, sin licencia en la carpeta), sin hallazgos de código.

## Matriz (rúbrica B, 0–24)
| Skill | Antes | Mejor externo | Después | Qué se ganó | Qué se corrigió |
|---|---|---|---|---|---|
| csharp-dotnet | 15 | dotnet/skills csharp-expert + aot-compat (19) | 21 | Tabla de soporte .NET 10/11, C# 14/15, escalera de concurrencia, `TimeProvider`, xUnit v3, `references/aot-trimming.md` | Sin mención a .NET 8/9 EOL; «inyecta un reloj» propio → `TimeProvider`; faltaba AOT |
| claude-dotnet | 14 | managedcode mcp (17) | 21 | API concreta (`ClientOptions`, `AsIChatClient`, `HttpClientTransport`), elección de paquete MCP, razones de parada, `references/api-sdk.md` | Faltaba tratar salidas de herramientas/MCP como no confiables; logs a stdout en stdio; `refusal`/`pause_turn` sin manejo |
| avalonia-ui | 14 | wieslawsoltes (18) | 21 | Paso 0 de detección de versión, propiedades parciales MVVM, servicios de plataforma, `references/migracion-11-a-12.md` | `AvaloniaUseCompiledBindingsByDefault` ya es defecto en 12; headless exige xUnit v3; `DataGrid` en mantenimiento; DevTools renombrado |
| app-portable | 16 | dotnet/skills aot-compat + docs single-file (17) | 21 | `DOTNET_BUNDLE_EXTRACT_BASE_DIR`, tabla de modos, lanzadores, nonce/sal del baúl, `references/publicacion.md` | exFAT sin bit de ejecución en Linux; `Assembly.Location` en single-file; «## Reglas» → «## Reglas AgileForge» |

## Defectos encontrados en agentes (no editados: fuera de alcance)
1. `avalonia-ui` está huérfana: ningún agente ni pack la referencia. Propuesta: añadirla a un agente de escritorio (p. ej. `frontend` o un nuevo `desktop-developer`).
2. `agents/devops-release.md` declaraba `model: gemini-4-hydrogen`; ya corregido a `model: inherit`.
3. `devops-release` usa `app-portable` (apps .NET en USB), que no encaja con su misión real (CI de GitHub Actions, paridad de bundles MCP, sincronía de versiones). Le falta una skill de CI/release.

### Skill propuesta (no creada): `ci-release-engineering`
Úsala cuando prepares CI o una versión del plugin. Contenido: acciones de GitHub fijadas por SHA, `permissions:` mínimos por job, secretos nunca en logs ni en `pull_request_target`, matriz Node por versión soportada, verificación de paridad de bundles (`npm run build && npm run bundle` + `git diff --exit-code`), sincronía de versión en `plugin.json`/`marketplace.json`/`package.json`/`CHANGELOG.md`, artefactos con SHA-256. Fuente candidata: `alirezarezvani/claude-skills` ci-cd-pipeline-builder (MIT), solo como inspiración.

## A/B propuesto (no ejecutado)
| Skill | Entrada | Métrica | Umbral |
|---|---|---|---|
| avalonia-ui | «Crea una vista de lista de clientes con filtro y detalle» en un proyecto Avalonia 12.1 vacío, 5 corridas con y sin skill | Compila sin errores + nº de APIs obsoletas/bindings sin `x:DataType` | Con skill: 5/5 compilan y 0 APIs obsoletas; sin skill se espera ≥1 |
| csharp-dotnet | «Añade serialización JSON de pedidos» en una librería con `IsAotCompatible` | Advertencias IL en `dotnet publish -r win-x64 -p:PublishAot=true` | Con skill: 0 advertencias y 0 supresiones |
| claude-dotnet | «Implementa un bucle de agente con 2 herramientas y un MCP remoto» | Presencia de límite de vueltas, presupuesto, lista permitida y manejo de `refusal` (lista de 4 puntos) | Con skill ≥4/4; sin skill se espera ≤2/4 |
| app-portable | «Publica la app para USB» | Escrituras fuera del medio en Process Monitor | Con skill: 0 |

## Pruebas
- `node --test tests/skills-quality.test.mjs`: las cuatro skills pasan «cumple los criterios de integración» y «skill-audit no la bloquea». Fallan solo «todas las skills del plugin están auditadas» (esperado hasta cerrar todas las familias) y «cada familia auditada tiene su informe», que ahora solo falla por `familia-2.md` (otra familia). Resultado: 77 pass, 2 fail ajenos.
- Se tocaron `agents/mcp-integrator.md` y `packs/software/mcp_integrator.md` (se retiró `claude-dotnet`).

## Riesgos y descartes
- Los SDK `Anthropic` (C#) y MCP C# cambian rápido; `references/api-sdk.md` debe revisarse en cada versión mayor. Las notas de MCP 2.x de managedcode (protocolo 2026-07-28) no se pudieron verificar con Context7 y no se incluyeron.
- `linuxdevel/Avalonia-skills` sugiere instalar con `curl | bash` y trae scripts que lanzan `dotnet restore` y un servidor HTTP local: no se usaron.
- `dotnet/skills` `dotnet-test-runner` incluye scripts PowerShell: no se ejecutaron ni copiaron.
- No verificable: estrellas de `microsoft/skills` y `awesome-copilot` solo vía `gh api` (sin clonar contenido); compilación real de los fragmentos de código (hay SDK 10.0.404 local, pero no se compilaron: requeriría restaurar paquetes NuGet de red).

## Addenda del tribunal de jueces (2026-12-12)

Correcciones al informe: `mcp-integrator` ya no carga `claude-dotnet` (se retiró del agente y del pack); los agentes pasaron de `gemini-4-hydrogen` a `model: inherit`; sí se tocaron agentes y packs. `claude-dotnet` y `avalonia-ui` no las carga ningún agente: se asignan por proyecto con `.agileforge/roles/`. Ejemplo: `<proyecto>/.agileforge/roles/frontend_master.md` copia `packs/core/frontend_master.md` (mismo `id`) y añade `avalonia-ui` a su lista `skills:`; solo afecta a ese proyecto. Se aplicaron las correcciones del juez 4 (publicación USB con `-WhatIf` y unidad extraíble, Argon2id con paquete y parámetros, excepción Unity, paquete `Avalonia.HarfBuzz`). Veredictos completos en `jueces/`.
