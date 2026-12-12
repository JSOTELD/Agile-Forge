---
name: database-optimization
description: Úsala cuando diseñes tablas, escribas consultas o veas lentitud o "database is locked" en SQLite (PDO, WAL) o MySQL; guía para leer EXPLAIN QUERY PLAN y crear índices.
title: "Optimización de bases de datos"
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering","sqlite","sql","performance"]
---
<!-- af-audit: familia-3 -->

# Optimización de bases de datos

## Cuándo usarla
Al crear o migrar tablas, escribir consultas nuevas, revisar un listado lento o diagnosticar `database is locked`. Para SQL que también debe correr en MySQL, combínala con `sqlite-mysql-bridge`.

## Conexión y transacciones (SQLite)
1. Usa la conexión de `api/Database.php`; no abras otra. Ya fija `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=15000`, `foreign_keys=ON`, `ERRMODE_EXCEPTION` y `EMULATE_PREPARES=false`. No dupliques ni cambies esos valores en otro sitio.
2. Escrituras con `BEGIN IMMEDIATE ... COMMIT` dentro de `try/catch` con `ROLLBACK`: el bloqueo se toma al inicio y no falla a mitad.
3. Transacciones cortas: nada de HTTP, IA ni `sleep` dentro. Cierra cursores (`closeCursor()`) antes de una llamada larga: un SELECT abierto retiene el lector y frena el checkpoint WAL.
4. Siempre sentencias preparadas con parámetros. `LIMIT` interpolado solo tras `(int)` y acotado.

## Leer EXPLAIN QUERY PLAN
Ejecuta `EXPLAIN QUERY PLAN <consulta>` con los mismos parámetros que en producción.

| Salida | Significa | Acción |
|---|---|---|
| `SCAN t` | Recorre toda la tabla | Índice si la tabla crece y el filtro es frecuente |
| `SCAN t USING COVERING INDEX i` | Recorre el índice entero | El filtro no usa la columna izquierda del índice |
| `SEARCH t USING INDEX i (a=?)` | Busca por índice y lee la tabla | Correcto; covering si es una ruta caliente |
| `SEARCH t USING COVERING INDEX i (a=? AND b>?)` | Todo sale del índice | Óptimo |
| `USE TEMP B-TREE FOR ORDER BY` | Ordena en memoria | Añade la columna de orden al índice |
| `CORRELATED SCALAR SUBQUERY` | Subconsulta por fila | Reescribe con `JOIN` o `EXISTS` |

## Índices
- Regla del prefijo izquierdo: `(a, b, c)` sirve para `a`, `a,b` y `a,b,c`; no para `b` solo.
- Orden de columnas: igualdad, luego rango, luego orden. Ejemplo: `WHERE project_id=? AND status=? ORDER BY created_at` pide `(project_id, status, created_at)`.
- **Covering**: si la consulta caliente lee pocas columnas, inclúyelas para evitar la lectura de la tabla.
- **Parcial**: `CREATE INDEX ... WHERE deleted_at IS NULL` cuando solo consultas un subconjunto.
- Cada índice encarece escrituras y espacio: crea solo los que justifique un plan.
- Tras crear índices o cargar muchos datos: `PRAGMA optimize;` (o `ANALYZE`) para que el planificador tenga estadísticas.

## Consultas
- Condiciones *sargables*: nada de funciones sobre la columna indexada (`date(created_at) = ?` impide el índice; usa rango `created_at >= ? AND created_at < ?`).
- `LIKE 'abc%'` solo usa un índice normal con `PRAGMA case_sensitive_like=ON` o si el índice es `COLLATE NOCASE` (LIKE no distingue mayúsculas ASCII por defecto). `LIKE '%abc%'` nunca: usa FTS5 para búsqueda de texto.
- `NOT EXISTS` en lugar de `NOT IN (subconsulta)`: con un `NULL` en la subconsulta, `NOT IN` no devuelve nada.
- `EXISTS` en lugar de `COUNT(*) > 0`; `UNION ALL` si no necesitas quitar duplicados.
- N+1: una consulta con `JOIN` o `IN (...)` en vez de un bucle. Selecciona solo columnas necesarias.
- Listados: `LIMIT` acotado y paginación por cursor si la tabla crece (ver `api-design-patterns`).

## Esquema y migraciones
- Integridad en el esquema: `NOT NULL`, `CHECK`, `UNIQUE`, claves foráneas. Tablas nuevas pueden ser `STRICT` (SQLite 3.37+) para rechazar tipos incorrectos.
- `INTEGER PRIMARY KEY` ya autoincrementa; `AUTOINCREMENT` solo si no se pueden reutilizar ids borrados.
- Migraciones idempotentes (`CREATE TABLE IF NOT EXISTS`, comprobar la columna antes de `ALTER`). Cambios destructivos en dos fases: expandir (añadir, copiar, leer de ambos) y luego contraer.

## Anti-patrones
- Transacción abierta durante una llamada de red.
- `SELECT *` en listados; índice por columna "por si acaso".
- Reintentos infinitos ante `SQLITE_BUSY` en vez de transacciones cortas.
- `OFFSET` grande en tablas que crecen.

## Cómo verificar
Siempre contra una BD temporal: `AGILEFORGE_DB_PATH=<tmp>/af-test.sqlite`. Nunca `data/agileforge.sqlite`.

| Comprobación | Evidencia |
|---|---|
| Plan | `EXPLAIN QUERY PLAN` antes y después (`SCAN` pasa a `SEARCH`) |
| Integridad | `PRAGMA integrity_check` = `ok`, `PRAGMA foreign_key_check` vacío |
| Concurrencia | dos escrituras simultáneas sin `database is locked`: lanza dos `php -r` (o `node`) en paralelo contra la BD temporal de `AGILEFORGE_DB_PATH` con `&` y `wait` |
| Regresión | `npm test` en verde |

Guion y ejemplos: [references/explain-sqlite.md](references/explain-sqlite.md).

## Reglas AgileForge
- Nunca ejecutes pruebas, migraciones de ensayo ni scripts destructivos contra `data/agileforge.sqlite`.
- Copia de seguridad antes de migrar datos reales; anota la migración con `record_decision`.
- Adjunta planes, integridad y resultado de pruebas en `submit_for_review`.

## Fuentes y licencias
- Documentación oficial de SQLite: *EXPLAIN QUERY PLAN*, *The SQLite Query Optimizer Overview*, *STRICT Tables*, `PRAGMA optimize` (dominio público). Verificado en local con SQLite 3.39.2 (PHP 8.2).
- alirezarezvani/claude-skills, `sql-database-assistant` y `database-designer` (MIT): reescrituras sargables, `NOT EXISTS`, expandir/contraer. Ideas adaptadas, texto propio.
- wshobson/agents, `sql-optimization-patterns` (MIT): lista de comprobación de índices; se descartó lo específico de PostgreSQL.
