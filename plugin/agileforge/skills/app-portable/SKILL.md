---
name: app-portable
description: Úsala cuando una app de escritorio .NET deba funcionar desde un USB o disco externo en cualquier PC sin instalar nada, con sus datos, secretos, lanzadores y scripts de publicación (PowerShell) dentro del mismo medio y sin escribir fuera de él.
title: "Apps portátiles (USB o disco externo)"
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering","portable","dotnet","powershell","sqlite"]
---
<!-- af-audit: familia-9 -->

# Apps portátiles (USB o disco externo)

## Cuándo usarla
Diseño, implementación, publicación y pruebas de una app que viaja en un medio extraíble y corre en PCs ajenas. El código sigue `csharp-dotnet`; la interfaz, `avalonia-ui`.

## Reglas técnicas
1. **Nada se instala ni se escribe fuera del medio:** sin registro de Windows, sin `%APPDATA%`, sin `ProgramData`, sin `%TEMP%` del sistema. Todas las rutas desde `AppContext.BaseDirectory` (en single-file, `Assembly.Location` viene vacío); nunca rutas absolutas ni letras de unidad guardadas.
2. **Estructura fija en el medio:** `app/<rid>/` (ejecutables por sistema), `datos/` (base y configuración), `respaldos/`, `registros/`, `tmp/` (se vacía al cerrar) y lanzadores en la raíz.
3. **Runtime:** `net10.0` (LTS hasta 2028-11-14), publicación autocontenida: la PC destino no necesita .NET instalado.
4. **Publicación en carpeta por defecto:** `dotnet publish -c Release -r <rid> --self-contained true -p:PublishReadyToRun=true`. RIDs habituales: `win-x64`, `win-arm64`, `osx-arm64`, `linux-x64`.
5. **Single-file con cuidado:** solo empaqueta ensamblados administrados. Con `IncludeNativeLibrariesForSelfExtract` las nativas se extraen en `%TEMP%\.net` (o `$HOME/.net`): escribe fuera del medio. Si lo necesitas, el lanzador fija `DOTNET_BUNDLE_EXTRACT_BASE_DIR` a `tmp/` del medio. Detalle en `references/publicacion.md`.
6. **Trimming/AOT:** solo si la app no depende de reflexión; cero advertencias IL (ver `csharp-dotnet`).
7. **SQLite en medio extraíble:** `journal_mode=DELETE` y `synchronous=FULL` (más seguro que WAL si se desconecta), conexiones cerradas al salir, respaldo al cerrar con `VACUUM INTO` a una ruta absoluta construida con `Path.Combine(AppContext.BaseDirectory, "respaldos", …)`; recordar «Expulsar con seguridad».
8. **Secretos portátiles:** baúl cifrado en el medio (AES-256-GCM con clave derivada de una contraseña maestra con Argon2id —no está en la biblioteca estándar de .NET: usa un paquete auditado como `Konscious.Security.Cryptography.Argon2` con parámetros mínimos OWASP m=19 MiB, t=2, p=1—, sal aleatoria por baúl y nonce único por cifrado). No DPAPI ni llavero del sistema: atan los secretos a una PC. Bloqueo por inactividad; las claves nunca van a registros.
9. **Navegador para automatizar:** Edge o Chrome instalados si existen; si no, uno portátil dentro del medio.
10. **Formato del medio:** exFAT (archivos de más de 4 GB y lectura en Windows, macOS y Linux).
11. **macOS y Linux:** la app sin firmar queda en cuarentena en macOS (clic derecho → Abrir o firma y notarización); en Linux, exFAT no guarda el bit de ejecución: el lanzador debe invocar el binario de forma explícita y avisar si falla.

## Scripts de publicación (PowerShell)
- `Set-StrictMode -Version Latest` y `$ErrorActionPreference = 'Stop'`; rutas desde `$PSScriptRoot`; parámetros validados.
- `publicar.ps1 -Destino E:\` compila cada RID, arma la estructura, copia lo necesario, crea los lanzadores y escribe `SHA256SUMS.txt` con `Get-FileHash`.
- El script nunca borra fuera de `$Destino` ni descarga nada de internet.

## Anti-patrones
- Guardar configuración en `%APPDATA%` «porque es lo normal».
- Single-file con extracción sin fijar `DOTNET_BUNDLE_EXTRACT_BASE_DIR`.
- WAL en un USB que se puede desconectar en cualquier momento.
- Secretos en texto plano en `datos/` o atados a la PC con DPAPI.

## Reglas AgileForge
1. Toda entrega portátil incluye el informe de Process Monitor (o equivalente) filtrado por el proceso, mostrando cero escrituras fuera del medio.
2. `SHA256SUMS.txt` generado y verificado en el destino; pega el resultado de la verificación.
3. Las pruebas de la app usan una base temporal, nunca la del medio del usuario.
4. Evidencia (registro de publicación, hashes, captura en PC limpia) en `submit_for_review`.

## Cómo verificar
- Correr la app desde el medio en una PC limpia sin .NET (Windows Sandbox o máquina virtual).
- Process Monitor: ninguna escritura fuera del medio (incluido `%TEMP%`).
- Cambiar la letra de la unidad y volver a abrir; desconectar a mitad de una escritura y comprobar que la base abre y hay respaldo.
- Verificar `SHA256SUMS.txt` en el destino.

## Fuentes y licencias
- Single-file, extracción y `DOTNET_BUNDLE_EXTRACT_BASE_DIR`: documentación oficial de .NET (dotnet/docs) consultada con Context7 el 2026-12-12.
- Reglas de trimming/AOT: ideas de `dotnet/skills` (dotnet-aot-compat), Microsoft, MIT, y `Aaronontheweb/dotnet-skills` (aot-trimming), Aaron Stannard, MIT. Texto propio.
- Publicación por RID de apps Avalonia: contrastado con `linuxdevel/Avalonia-skills` (avalonia-deployment), Arne Brune Olsen, MIT; no se copió texto.
