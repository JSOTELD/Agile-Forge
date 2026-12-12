---
name: csharp-dotnet
description: Úsala cuando escribas o revises código C# en .NET 10 LTS (C# 14) o .NET 11: dominio, servicios, datos, concurrencia o pruebas, y necesites código tipado, asíncrono correcto, apto para trimming/AOT y probado con xUnit.
title: "C# y .NET 10 LTS"
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering","csharp","dotnet"]
---
<!-- af-audit: familia-9 -->

# C# y .NET 10 LTS

## Cuándo usarla
Cualquier historia con código C#: núcleo de dominio, servicios, acceso a datos, integraciones, concurrencia o pruebas. Para publicar ejecutables portátiles combínala con `app-portable`; para interfaces de escritorio, con `avalonia-ui`. No aplica tal cual a Unity (C# 9 sobre .NET Standard 2.1): allí omite `net10.0`, `TimeProvider`, `required` y xUnit v3 y sigue las convenciones del motor; en Godot 4 .NET sí aplica.

## Versiones vigentes (diciembre 2026)
| Runtime | Tipo | Soporte hasta | C# por defecto |
|---|---|---|---|
| .NET 10 | LTS (recomendado para producción) | 2028-11-14 | C# 14 |
| .NET 11 | STS (salió 2026-11-10) | 2028-11-14 | C# 15 |
| .NET 8 y 9 | **sin soporte desde 2026-11-10** | — | — |

- Proyecto nuevo: `net10.0`. Si encuentras `net8.0`/`net9.0`, abre una tarea de migración; no la mezcles con la historia actual.
- No subas `<LangVersion>` por encima del que trae el TFM: C# 15 (uniones, jerarquías cerradas) solo está soportado en .NET 11.

## Pasos
1. **Proyecto:** en `Directory.Build.props`: `<Nullable>enable</Nullable>`, `<TreatWarningsAsErrors>true</TreatWarningsAsErrors>`, `<AnalysisLevel>latest-recommended</AnalysisLevel>`. Versiones de paquetes en `Directory.Packages.props` (gestión central) y SDK fijado en `global.json`.
2. **Capas:** el dominio en un proyecto propio sin E/S (sin archivos, red ni base de datos). Los demás dependen del dominio, nunca al revés.
3. **Tipos:** `record` para datos inmutables, `sealed` por defecto, `required` en propiedades obligatorias. Dinero y porcentajes en `decimal`, nunca `double`.
4. **Tiempo:** inyecta `TimeProvider` (o `FakeTimeProvider` en pruebas); nunca `DateTime.Now` en el dominio. Guarda instantes en UTC (`DateTimeOffset`).
5. **Asíncrono:** `async`/`await` de punta a punta con `CancellationToken`. Prohibido `.Result`, `.Wait()` y `async void` (salvo manejadores de eventos de UI).
6. **Concurrencia, de menos a más:** `async/await` → `Parallel.ForEachAsync` con `MaxDegreeOfParallelism` (CPU) → `System.Threading.Channels` acotados (productor/consumidor). Nada de `new Thread`, `lock` para lógica de negocio ni estado mutable compartido sin protección.
7. **Inyección de dependencias:** `Microsoft.Extensions.Hosting` + DI + `IOptions<T>` validadas al arrancar (`ValidateOnStart`); `ILogger<T>` con plantillas estructuradas, sin `Console.WriteLine` ni secretos en los mensajes.
8. **Errores:** excepciones con mensaje accionable; resultados esperados (validaciones) como valores, no excepciones. Nunca `catch (Exception)` vacío.
9. **Trimming/AOT (si la app se publica recortada o nativa):** `IsAotCompatible`/`IsTrimmable` en el `.csproj`, JSON con `JsonSerializerContext` (generador de código), sin reflexión dinámica. Las advertencias IL se corrigen, no se silencian. Detalle en `references/aot-trimming.md`.
10. **Pruebas:** xUnit v3 (`xunit.v3`), un proyecto de pruebas por capa, `[Theory]` + `[InlineData]` con datos conocidos. Dominio cubierto al 100 % de ramas.
11. **Estilo:** espacios de nombres por archivo, nombres que dicen la intención, métodos cortos; ver `clean-code`.

## Anti-patrones
- `double` para montos; `DateTime.Now` en el dominio.
- `#pragma warning disable IL2026` o `[UnconditionalSuppressMessage]` para «arreglar» trimming.
- Clases estáticas con estado; servicios que crean sus dependencias con `new`.
- `Task.Run` para envolver E/S que ya es asíncrona.
- Atrapar `Exception` y seguir como si nada.

## Reglas AgileForge
1. Toda historia C# cierra con `dotnet build -warnaserror`, `dotnet test` y `dotnet format --verify-no-changes` en verde; pega la salida resumida (conteos) como evidencia.
2. Si la historia publica con trimming o AOT, añade la salida de `dotnet publish` con **cero** advertencias IL.
3. No cambies el TFM ni el SDK de `global.json` dentro de una historia de funcionalidad: eso es una tarea aparte con su propia revisión.
4. Evidencia (comandos, conteos de pruebas, advertencias) en `submit_for_review`; sin evidencia la tarea no pasa a revisión.

## Cómo verificar
- `dotnet build -warnaserror` sin advertencias.
- `dotnet test` en verde (xUnit v3 / Microsoft.Testing.Platform).
- `dotnet format --verify-no-changes` sin cambios pendientes.
- Con AOT/trimming: `dotnet publish -c Release -r <rid>` sin advertencias IL2xxx/IL3xxx.

## Fuentes y licencias
- Ciclo de vida de .NET y versiones de C#: documentación oficial de Microsoft (dotnet/docs), verificada con Context7 el 2026-12-12.
- Escalera de concurrencia y anti-patrones: ideas adaptadas de `Aaronontheweb/dotnet-skills` (csharp-concurrency-patterns, aot-trimming), Aaron Stannard, MIT. Texto propio.
- Reglas de compatibilidad AOT (no suprimir advertencias, `DynamicallyAccessedMembers`, condición de TFM): adaptadas de `dotnet/skills` (dotnet-aot-compat, csharp-expert), Microsoft, MIT. Texto propio.
- Contrastado con `wshobson/agents` (dotnet-backend-patterns), Seth Hobson, MIT; no se copió texto.
