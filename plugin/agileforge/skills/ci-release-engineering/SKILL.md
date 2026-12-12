---
name: ci-release-engineering
description: Úsala cuando crees o modifiques un workflow de GitHub Actions, cuando la CI falle, cuando haya que publicar una versión (tag, CHANGELOG, manifiestos) o cuando cambien los bundles MCP y deba comprobarse que siguen al día con mcp-server/src.
title: "CI y release engineering"
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering","devops"]
---
<!-- af-audit: familia-11 -->

# CI y release engineering

## Cuándo usarla
- Al tocar `.github/workflows/*.yml` o un script de `bin/` que la CI ejecuta.
- Cuando un job de la CI está en rojo y hay que diagnosticarlo.
- Al preparar una versión: subir versión, CHANGELOG, tag y notas de release.
- Cuando cambia `mcp-server/src/` y los bundles de los plugins deben regenerarse.

## Diagnóstico de una CI en rojo
1. Lee el log del paso que falla, no el resumen: `gh run view <id> --log-failed`.
2. Reprodúcelo en local con el mismo comando del workflow, siempre con BD temporal:
   `AGILEFORGE_DB_PATH="$(mktemp -d)/ci.sqlite" node tests/run.mjs`.
3. Si solo falla en una celda de la matriz (Windows, PHP 8.0), busca rutas con `\`, finales de línea o funciones de PHP posteriores a 8.0.
4. Corrige la causa. No relances el job esperando que pase ni marques el paso `continue-on-error`.

## Seguridad del workflow (obligatorio)
| Regla | Cómo |
|---|---|
| Mínimo privilegio | `permissions: contents: read` en la raíz; amplía solo en el job que lo necesite. |
| Acciones de terceros fijadas | Acciones fuera de `actions/*` fijadas a un SHA de 40 caracteres con la versión en un comentario. |
| Sin inyección de scripts | Nunca `${{ github.event.* }}` dentro de `run:`; pásalo por `env:` y usa `"$VAR"`. |
| Sin `pull_request_target` con checkout del PR | Ese evento corre con secretos sobre código ajeno. |
| Secretos | Solo `secrets.*`, nunca en el YAML ni en logs; `::add-mask::` para valores derivados. |
| Tiempo acotado | `timeout-minutes` en cada job y `concurrency` con `cancel-in-progress`. |

## Paridad de bundles MCP
- Los bundles `plugin/agileforge/server/agileforge-mcp.mjs` y `plugin/agileforge-vista/server/agileforge-vista-mcp.mjs` no se editan a mano.
- Regenera con `cd mcp-server && npm run build && npm run bundle` y commitea el resultado en el mismo commit que el cambio de `src/`.
- La CI lo verifica con `git diff --exit-code` sobre las carpetas `server/`. Si falla, el commit olvidó el bundle.

## Publicar una versión
1. `npm test` en verde (0 fallos) y CI en verde en la rama.
2. Sube la misma versión en `package.json`, `plugin/*/.claude-plugin/plugin.json` y `.claude-plugin/marketplace.json`. Comprueba con:
   `grep -rhoE '"version": *"[^"]+"' package.json plugin/*/.claude-plugin/plugin.json .claude-plugin/marketplace.json | sort | uniq -c`
   Debe salir una sola versión.
3. Añade la entrada en `CHANGELOG.md` (Keep a Changelog: Added / Changed / Fixed / Security) con fecha ISO.
4. Tag anotado `vX.Y.Z` (SemVer: rompe contrato MCP o API → mayor). Lo empuja un humano.

## Reglas AgileForge
- Nunca ejecutes pruebas ni scripts de la CI contra `data/agileforge.sqlite`: usa `AGILEFORGE_DB_PATH` con una ruta temporal.
- Un job nuevo debe pasar en Ubuntu y en Windows; la instalación en limpio (`npm run setup` dos veces y `git status` limpio) no se rompe.
- No desactives un paso ni bajes un umbral para poner la CI en verde; si un paso es informativo, déjalo explícito con un comentario y `continue-on-error`.
- Al cerrar la historia, adjunta en `submit_for_review` el enlace al run de la CI en verde y la salida de `npm test`.
- El push a `main`, los tags y los releases los aprueba un humano.

## Fuentes y licencias
- Redacción propia de AgileForge a partir de `.github/workflows/ci.yml` y `CLAUDE.md` del proyecto.
- GitHub Docs, "Security hardening for GitHub Actions" (mínimo privilegio, fijar acciones por SHA, inyección de scripts) — documentación pública, solo referenciada.
- Semantic Versioning 2.0.0 (CC BY 3.0) y Keep a Changelog 1.1.0 (MIT) — solo referenciados.
- No se copió código ni texto de repositorios de terceros.
