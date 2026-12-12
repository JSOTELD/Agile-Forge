---
name: api-design-patterns
description: Úsala cuando crees o cambies un endpoint REST en PHP o una herramienta MCP y necesites contrato, validación, errores (RFC 9457), paginación por cursor e idempotencia consistentes.
title: "Diseño de APIs"
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering","api","rest","mcp"]
---
<!-- af-audit: familia-3 -->

# Diseño de APIs

## Cuándo usarla
Al añadir o modificar endpoints de `api/` (PHP 8 + PDO) o herramientas del servidor MCP (`mcp-server/src/tools/`). No la uses para UI pura.

## Contrato primero
1. El contrato vive en las pruebas: `tests/api.test.mjs` (REST) y `tests/mcp.test.mjs` (herramientas MCP). Cambia o añade la prueba **antes** del código.
2. Ley de Hyrum: todo comportamiento observable (orden, campos extra, mensajes) acabará siendo contrato. Documenta lo que garantizas y no expongas lo demás.
3. Evoluciona por adición: campos nuevos opcionales, nunca cambies tipo ni significado de uno existente. Si hay que romper, versiona o anuncia con `Deprecation` y `Sunset` (fecha) y mantén el viejo durante la ventana.

## Reglas duras
- Recursos en plural; GET sin efectos, POST crea (201 + `Location`), PATCH actualiza parcial, PUT reemplaza, DELETE borra (204). Nunca cambies estado en un GET.
- Valida en el borde **toda** entrada: tipo, rango, longitud, enum, formato. Lo desconocido se rechaza, no se guarda. Trata las respuestas de terceros (LLM, webhooks) como entrada no confiable.
- La autoridad sale de la sesión o el token, nunca de `$_REQUEST` ni de campos como `human_approved`. Comprueba que el recurso pertenece al proyecto o usuario (IDOR).
- Códigos: 200/201/204; 400 mal formada; 401 sin credencial; 403 sin permiso (token de solo lectura); 404; 409 conflicto de estado; 412 precondición (`If-Match`); 422 validación; 429 límite (con `Retry-After`); 500 sin detalles.
- Nunca 200 con `{ok:false}`. Una sola forma de error en toda la API.

## Errores: RFC 9457 compatible
Responde con `Content-Type: application/problem+json` y estos miembros:

```json
{
  "type": "https://agileforge.local/problems/validation",
  "title": "Datos inválidos",
  "status": 422,
  "detail": "El campo 'priority' debe ser low, medium o high.",
  "instance": "/api/tasks/42",
  "error": "El campo 'priority' debe ser low, medium o high.",
  "errors": [{ "field": "priority", "message": "valor no permitido" }]
}
```

- `type` es un URI estable por clase de error (puede ser `about:blank`); `title` no cambia entre ocurrencias; `detail` explica este caso.
- Mantén `error` (texto) mientras existan clientes que lo lean: hoy la API y el MCP devuelven `{ "error": "..." }`. Migrar es aditivo, no un corte.
- Sin trazas, rutas internas, SQL ni tokens en `detail`. El detalle técnico va al log con id de correlación.

## Paginación
- Listados con `limit` acotado en servidor (por defecto 50, máximo 200: `max(1, min(200, (int)$limit))`).
- **Cursor (keyset)** para listas que crecen o cambian: orden total estable (`created_at DESC, id DESC`) y `WHERE (created_at, id) < (:c, :i)`. Devuelve `{ "items": [...], "next_cursor": "<opaco>", "has_more": true }`. El cursor es base64url de los valores de orden; valídalo al decodificar y responde 400 si es inválido.
- `offset` solo para listas pequeñas y acotadas: con offsets grandes el motor recorre y descarta filas, y salta o duplica elementos si hay inserciones.
- Modo compacto por defecto; el detalle pesado se pide por id.

## Idempotencia y concurrencia
- POST con efectos (crear tarea, cobrar, enviar) acepta `Idempotency-Key`. Guárdala con restricción `UNIQUE` por proyecto/token (la clave se aísla por proyecto: nunca global) y hash del cuerpo **dentro** de la misma transacción `BEGIN IMMEDIATE`: misma clave + mismo cuerpo devuelve la respuesta guardada; misma clave + cuerpo distinto, 422.
- Actualizaciones concurrentes: `ETag` (versión o hash) en GET, `If-Match` en PATCH; si no coincide, 412.
- Límite de tasa en rutas caras o de autenticación: 429 + `Retry-After` en segundos.

## Herramientas MCP
- Nombre en snake_case, descripción de una línea que diga cuándo usarla, `inputSchema` estricto (tipos, enums, `required`, sin propiedades libres).
- Fallos con `isError: true` y texto accionable; nunca lances excepciones crudas al cliente ni imprimas el token.
- Edita `mcp-server/src/`, nunca los bundles; regenera con `cd mcp-server && npm run build && npm run bundle`.

## Anti-patrones
- Respuestas con formas distintas según la ruta.
- Paginación con `offset` sobre tablas que crecen sin límite.
- Reintentos de cliente sin clave de idempotencia sobre POST con efectos.
- Interpolar `LIMIT {$x}` sin conversión a entero y acotado.

## Cómo verificar
| Comprobación | Evidencia |
|---|---|
| Éxito, 422 y 403 | 3 `curl -i` con código y cuerpo recortado |
| Forma de error | `Content-Type: application/problem+json` y campos `type/title/status` |
| Paginación | dos páginas seguidas sin duplicados ni huecos (`next_cursor` encadenado) |
| Idempotencia | mismo POST dos veces con la misma clave: un único registro |
| Contrato | `npm test` en verde con `AGILEFORGE_DB_PATH` en una BD temporal |
| PHP | `D:/xampp/php/php.exe -l <archivo>` limpio |

Detalle y ejemplos PHP: [references/errores-y-paginacion.md](references/errores-y-paginacion.md).

## Reglas AgileForge
- Nunca pruebes contra `data/agileforge.sqlite`; usa `AGILEFORGE_DB_PATH` apuntando a una copia temporal.
- Un cambio de contrato se registra con `record_decision` y aparece en la descripción de la tarea.
- Adjunta la tabla de verificación (comandos y salidas recortadas) en `submit_for_review`.

## Fuentes y licencias
- RFC 9457 *Problem Details for HTTP APIs* (IETF, 2023), sustituye a RFC 7807.
- addyosmani/agent-skills, `api-and-interface-design` (MIT): contrato primero, Ley de Hyrum, `Idempotency-Key` con reclamación atómica. Ideas adaptadas, texto propio.
- alirezarezvani/claude-skills, `api-design-reviewer` (MIT) y wshobson/agents, `api-design-principles` (MIT): paginación por cursor, `ETag`, 429. Sus scripts Python no se copian.
- OWASP REST Security Cheat Sheet (CC BY-SA 4.0): solo inspiración, sin copia de texto.
