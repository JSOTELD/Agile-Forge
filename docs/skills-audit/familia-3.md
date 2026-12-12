# Familia 3: Backend / API / BD

**Skills:** api-design-patterns, database-optimization, sqlite-mysql-bridge, security-hardening, performance-budget.
**Agentes:** backend, data-performance, network-programmer, mcp-integrator. También consumen estas skills devops-release, qa-security, tester y varios agentes de videojuegos e historias (performance-budget).
**Stack de referencia:** PHP 8.2 + PDO + SQLite 3.39.2 (XAMPP local), MySQL opcional, API REST propia en `api/` y servidor MCP en TypeScript (`mcp-server/src`).

## Repositorios contrastados

Clonados en cuarentena con `core.symlinks=false`; no se ejecutó nada de ellos. `skill-audit` devolvió REVIEW (código 3) en todos, ninguno BLOCK. Se revisaron a mano los hallazgos: ver Riesgos.

| Repositorio | Licencia | Estrellas (2026-12-12) | Último push | skill-audit | Uso |
|---|---|---|---|---|---|
| addyosmani/agent-skills | MIT | 124 249 | 2026-12-03 | REVIEW (licencia en raíz; SA-INJECT falsos positivos en guía defensiva) | Contrato primero, Ley de Hyrum, `Idempotency-Key`, modelo de amenazas, SSRF, flujo medir/verificar |
| wshobson/agents | MIT | 43 473 | 2026-12-12 | REVIEW (licencia en raíz) | Paginación por cursor, lista de índices (sin lo específico de PostgreSQL) |
| alirezarezvani/claude-skills | MIT | 31 185 | 2026-12-05 | REVIEW (licencia en raíz; SA-NET en `api_linter.py` es solo `urllib.parse`) | Tabla de dialectos, reescrituras sargables, expandir/contraer, p50/p95/p99. Scripts Python descartados |
| OWASP/CheatSheetSeries | CC BY-SA 4.0 | 34 426 | 2026-12-12 | REVIEW (licencia) | Solo inspiración y cita: cabeceras, SSRF, contraseñas, subidas, sesión |
| trailofbits/skills | CC BY-SA 4.0 | 8 778 | 2026-12-10 | REVIEW (scripts de prueba CI no ejecutados; U+200D benigno en un ejemplo de emoji) | Solo inspiración: "falla cerrado" (`insecure-defaults`) |

Normas contrastadas: OWASP Top 10:2025 (lista verificada en `OWASP/Top10`), OWASP ASVS 5.0.0 (release del 2025-05-30, capítulos V1–V17 verificados en `OWASP/ASVS`), RFC 9457, documentación oficial de SQLite, MySQL 8.0 y PHP PDO (Context7), Lighthouse CI (Context7).

## Matriz (rúbrica B, 0–24)

| Skill | Antes | Mejor externo | Después | Qué se ganó | Qué se corrigió |
|---|---|---|---|---|---|
| api-design-patterns | 15 | 18 addyosmani api-and-interface-design | 22 | Errores RFC 9457 compatibles con `{error}`, paginación keyset con cursor opaco, `Idempotency-Key` atómica, `ETag`/412, 429, `Deprecation`/`Sunset`, reglas MCP y de bundles | Apuntaba a `team/contrato-api.md`, que no existe: ahora el contrato son `tests/api.test.mjs` y `tests/mcp.test.mjs` |
| database-optimization | 17 | 16 alirezarezvani sql-database-assistant | 22 | Tabla de lectura de `EXPLAIN QUERY PLAN`, prefijo izquierdo, índices covering y parciales, `PRAGMA optimize`, `NOT EXISTS`, `STRICT`, guion de diagnóstico | `busy_timeout=5000` contradecía `api/Database.php` (15000); `LIKE 'abc%'` solo usa índice con `case_sensitive_like` o NOCASE (verificado) |
| sqlite-mysql-bridge | 14 | 14 alirezarezvani sql-database-assistant | 21 | `EMULATE_PREPARES=false` en MySQL, `utf8mb4`, alias de fila en upsert, `RETURNING`, comillas de identificadores, `STRICT`, migración con sumas de control | Colación MySQL 8 es `utf8mb4_0900_ai_ci` (no `general_ci`) y no distingue acentos; `\|\|` es OR en MySQL; `INSERT IGNORE` silencia otros errores; `AUTOINCREMENT` innecesario en SQLite |
| security-hardening | 15 | 19 addyosmani security-and-hardening | 22 | Mapa OWASP Top 10:2025 con año, ASVS 5.0 L1/L2, modelo de amenazas, niveles Siempre/Pregunta/Nunca, SSRF, límite de intentos, `password_hash` argon2id, cadena de suministro, falla cerrado (A10) | Decía "OWASP Top 10" sin año; recomendaba cabeceras sin advertir que `X-XSS-Protection` debe ser `0` u omitirse |
| performance-budget | 14 | 17 addyosmani performance-optimization | 21 | Umbrales bueno/revisar/malo, Lighthouse CI con aserciones, registro de intentos revertidos, p99 en API, sección de juego (ms por fotograma, picos, memoria, red) | La usaban 7 agentes de juego sin ningún presupuesto por fotograma; aclarado que Lighthouse no mide INP (TBT como indicador) |

Todas quedan entre 78 y 91 líneas; el detalle va en `references/` (errores-y-paginacion, explain-sqlite, dialectos, owasp-asvs, medicion). Sin scripts.

## Verificaciones técnicas hechas

- SQLite 3.39.2 en memoria (nunca la BD del proyecto): planes `SEARCH ... COVERING INDEX`, `SCAN` por función sobre columna, índice parcial, keyset con valores de fila, `CORRELATED SCALAR SUBQUERY`, `NOT IN` con `NULL` sin filas, `concat()` inexistente en 3.39, error de tipo en tabla `STRICT`, `'a'='A'` = 0.
- Context7: SQLite (EQP, UPSERT, RETURNING, STRICT, LIKE), PHP PDO (`ERRMODE_EXCEPTION` por defecto desde 8.0, emulación activada en PDO_MYSQL), Lighthouse CI (`numberOfRuns`, aserciones `resource-summary` en bytes).

## Pruebas

- `tests/skills-quality.test.mjs`: las 5 skills cumplen frontmatter, disparador, `## Reglas AgileForge`, `## Fuentes y licencias`, `submit_for_review`, ≤120 líneas, sin scripts externos y `skill-audit` sin BLOCK.
- No se tocaron frontmatter de agentes ni packs: `tests/repo.test.mjs` no aplica.

## Hallazgos fuera del alcance (no corregidos, se informan)

- `api/bootstrap.php` enviaba `X-XSS-Protection: 1; mode=block`; corregido a `0`, como recomienda OWASP.
- `api/controllers/MeetingController.php` usa `@set_time_limit(...)`, en contra de la regla de no silenciar con `@`.
- Controladores de decisiones, reuniones y memoria paginan solo con `LIMIT` acotado (seguro por el `(int)`), sin cursor.
- El agente `mcp-integrator` lista la skill `claude-dotnet`, pero el servidor MCP del proyecto es TypeScript.

## Riesgos y descartes

- Scripts Python de alirezarezvani (`api_linter.py`, `performance_profiler.py`): descartados; no aportan sobre el stack PHP y añadirían dependencias.
- Contenido específico de PostgreSQL y ORM (wshobson `sql-optimization-patterns`, `database-migration`): descartado.
- OWASP y trailofbits son CC BY-SA 4.0: solo se citan nombres de categorías y capítulos; no se copió texto.
- highflame-ai/ramparts (escáner MCP, no es skill) y JasonTheDeveloper/owasp-skills (9 estrellas): descartados por el filtro A.
- No verificado directamente: la obsolescencia de `VALUES()` en `ON DUPLICATE KEY UPDATE` desde MySQL 8.0.20 (Context7 solo lo confirma de forma indirecta) y que MariaDB no acepte el alias `AS new`. No se probó nada contra un MySQL real.
- El límite de la API de búsqueda de GitHub impidió una búsqueda más amplia de candidatos.

## Propuesta A/B

| Skill | Entrada | Métrica | Umbral |
|---|---|---|---|
| database-optimization | 10 consultas lentas sobre una copia sintética de la BD (10⁵ tareas) | Consultas que pasan de `SCAN` a `SEARCH` y mediana de latencia | Con skill: ≥ 8/10 convertidas y latencia ≤ 50 % de la base; sin skill como control |
| security-hardening | Fixture PHP con 8 fallos plantados (SQLi, XSS, IDOR, SSRF, `unserialize`, token en log, `catch` vacío, `X-XSS-Protection: 1`) | Fallos detectados y corregidos sin romper pruebas | Con skill ≥ 7/8 y 0 falsos positivos graves |
| api-design-patterns | Pedir un endpoint de listado con creación idempotente | Pruebas de contrato: problem+json, cursor sin duplicados, misma clave = un registro | 3/3 con skill |
| sqlite-mysql-bridge | 6 sentencias SQLite a portar a MySQL | Sentencias correctas a la primera (upsert, concatenación, colación) | ≥ 5/6 con skill |

## Addenda del tribunal de jueces (2026-12-12)

El informe afirmaba que se envía `X-XSS-Protection: 1; mode=block`; hoy `api/bootstrap.php` envía `X-XSS-Protection: 0` (recomendación OWASP vigente). Se aplicaron las correcciones del juez 2: grep de patrones peligrosos que sí detecta, parámetros `:t1`/`:t2`, clave de idempotencia por proyecto, aviso de que el driver MySQL no existe, notas de MariaDB, URL local real y permiso antes de `npx`. Veredictos completos en `jueces/`.
