# Publicación portátil: carpeta, single-file y extracción

Apoyo para `app-portable`. Verificado con Context7 (dotnet/docs, "single-file deployment") el 2026-12-12.

## Modos y cuándo usarlos
| Modo | Comando base | Escribe fuera del medio | Recomendado |
|---|---|---|---|
| Carpeta autocontenida | `dotnet publish -c Release -r <rid> --self-contained true -p:PublishReadyToRun=true` | No | **Sí (por defecto)** |
| Single-file sin nativas | `... -p:PublishSingleFile=true` | No (las nativas quedan junto al .exe) | Si no hay librerías nativas o se aceptan junto al .exe |
| Single-file con extracción | `... -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true` | **Sí**: extrae en `%TEMP%\.net` (Windows) o `$HOME/.net` | Solo con `DOTNET_BUNDLE_EXTRACT_BASE_DIR` apuntando al medio |
| Native AOT | `<PublishAot>true</PublishAot>` | No | Herramientas pequeñas sin reflexión; ver `csharp-dotnet/references/aot-trimming.md` |

- Single-file solo empaqueta ensamblados administrados; las librerías nativas (SQLite, Skia, HarfBuzz) quedan aparte salvo `IncludeNativeLibrariesForSelfExtract`.
- `IncludeAllContentForSelfExtract` no se recomienda: extrae todo y anula la ventaja.
- Con extracción, el lanzador debe fijar `DOTNET_BUNDLE_EXTRACT_BASE_DIR` a una carpeta del medio (`tmp/`). La documentación advierte que ese directorio no debe ser escribible por usuarios con otro nivel de privilegio: en una PC compartida, el medio debe estar bajo control del usuario.
- En single-file, `Assembly.Location` es cadena vacía (IL3000): usa `AppContext.BaseDirectory`.
- `PublishTrimmed` va en el `.csproj`, no solo en la línea de comandos, para ver las advertencias al compilar.

## Lanzadores
- Windows (`Iniciar.cmd`): `@echo off`, `cd /d "%~dp0"`, fijar variables (`DOTNET_BUNDLE_EXTRACT_BASE_DIR=%~dp0tmp` si aplica) y llamar `app\win-x64\MiApp.exe`.
- Linux/macOS (`iniciar.sh`): `cd "$(dirname "$0")"`, comprobar permiso de ejecución y lanzar `app/<rid>/MiApp`.
- Nunca guardar la letra de unidad: todo relativo al lanzador.

## publicar.ps1 (esqueleto de reglas)
1. `Set-StrictMode -Version Latest`, `$ErrorActionPreference = 'Stop'`, rutas desde `$PSScriptRoot`.
2. `[CmdletBinding(SupportsShouldProcess)]` y parámetros validados (`[ValidateScript({ Test-Path $_ })] $Destino`). Rechaza la unidad del sistema (`$env:SystemDrive`) y exige unidad extraíble (`(Get-Volume -DriveLetter $letra).DriveType -eq 'Removable'`) o una carpeta vacía; cada copia o borrado pasa por `$PSCmdlet.ShouldProcess` para que `-WhatIf` funcione.
3. Por cada RID: `dotnet publish` a una carpeta temporal del proyecto; si falla, se detiene.
4. Reemplaza solo `app/<rid>/` en el destino; nunca borres fuera de `$Destino\app` ni toques `datos/` ni `respaldos/`.
5. `Get-FileHash -Algorithm SHA256` de cada archivo a `SHA256SUMS.txt`; verificar la copia releyendo el destino.
