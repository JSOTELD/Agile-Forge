# Trimming y Native AOT en .NET 10

Guía de apoyo para `csharp-dotnet` y `app-portable`. Verificado con Context7 (dotnet/docs) el 2026-12-12.

## Activar el análisis
- Librerías: `<IsAotCompatible>true</IsAotCompatible>` (activa los analizadores de trimming, AOT y single-file). Si la librería tiene varios TFM, condiciona la propiedad:
  `Condition="$([MSBuild]::IsTargetFrameworkCompatible('$(TargetFramework)', 'net8.0'))"`.
- Aplicaciones: `<PublishTrimmed>true</PublishTrimmed>` o `<PublishAot>true</PublishAot>` **en el archivo de proyecto** (no solo en la línea de comandos), para que el análisis corra también en `dotnet build`.

## Advertencias frecuentes y su arreglo
| Código | Causa típica | Arreglo preferido |
|---|---|---|
| IL2026 | Llamada a API marcada `[RequiresUnreferencedCode]` (p. ej. `JsonSerializer` sin contexto) | Generador de código: `JsonSerializerContext` + `[JsonSerializable(typeof(T))]` |
| IL3050 | Código que necesita generar IL en tiempo de ejecución (`MakeGenericType`, JSON reflexivo) | Igual que arriba, o propagar `[RequiresDynamicCode]` al llamador |
| IL2067/IL2070/IL2072/IL2075 | Se pasa un `Type` sin anotar a algo que usa reflexión | Anotar con `[DynamicallyAccessedMembers(...)]` el parámetro, campo o retorno |
| IL2057 | `Type.GetType(string)` con cadena no constante | Usar `typeof(T)` o un mapa explícito nombre → tipo |
| IL2091 | Parámetro genérico sin la misma anotación que la restricción | Repetir `[DynamicallyAccessedMembers]` en el genérico |
| IL3000 | `Assembly.Location` vacío en single-file | `AppContext.BaseDirectory` |

## Reglas
1. Nunca `#pragma warning disable` ni `[UnconditionalSuppressMessage]` para advertencias IL salvo que puedas demostrar, con un comentario y una prueba, que el código es seguro.
2. Si una API no puede ser compatible, márcala con `[RequiresUnreferencedCode]`/`[RequiresDynamicCode]` y deja que la advertencia suba al llamador.
3. Para librerías: crea una app de prueba con `<TrimmerRootAssembly Include="MiLibreria" />` y `PublishTrimmed`/`PublishAot`; publícala y cuenta advertencias.
4. La verificación real es `dotnet publish -c Release -r <rid>`: el build normal no muestra todas las advertencias de AOT.
5. Prueba el binario publicado (no solo `dotnet run`): la reflexión recortada falla en tiempo de ejecución, no al compilar.
