# Juez 2: auditoría de skills, familias 3, 4 y 8

Fecha: 2026-12-12. Revisión de solo lectura: no se editó nada ni se hizo commit.
Leído: `docs/skills-audit/CRITERIOS.md`, `familia-3.md`, `familia-4.md`, `familia-8.md`, los 15 `SKILL.md` y sus `references/`.
Contrastado con el código: `api/Database.php`, `api/StorageDriverInterface.php`, `api/bootstrap.php`, `tests/`, `.gitignore`, `plugin/agileforge/agents/*.md`, `.agileforge/vault/`.

## 1. Requisitos formales (15/15 cumplen)

| Skill | Líneas | Marcador | Reglas AF | Fuentes | submit_for_review | Archivos extra | skill-audit |
|---|---|---|---|---|---|---|---|
| api-design-patterns | 91 | familia-3 | sí | sí | sí | references/errores-y-paginacion.md | exit 3, solo SA-LICENSE |
| database-optimization | 82 | familia-3 | sí | sí | sí | references/explain-sqlite.md | exit 3, solo SA-LICENSE |
| sqlite-mysql-bridge | 80 | familia-3 | sí | sí | sí | references/dialectos.md | exit 3, solo SA-LICENSE |
| security-hardening | 84 | familia-3 | sí | sí | sí | references/owasp-asvs.md | exit 3, solo SA-LICENSE |
| performance-budget | 78 | familia-3 | sí | sí | sí | references/medicion.md | exit 3, solo SA-LICENSE |
| clean-code | 67 | familia-4 | sí | sí | sí | — | exit 3, solo SA-LICENSE |
| codebase-design | 62 | familia-4 | sí | sí | sí | references/profundizar.md | exit 3, solo SA-LICENSE |
| domain-modeling | 65 | familia-4 | sí | sí | sí | references/glosario-y-adr.md | exit 3, solo SA-LICENSE |
| dependency-mapping | 49 | familia-4 | sí | sí | sí | — | exit 3, solo SA-LICENSE |
| antislop-code | 71 | familia-4 | sí | sí | sí | references/catalogo-comentarios.md | exit 3, solo SA-LICENSE |
| context-sentinel | 64 | familia-8 | sí | sí | sí | — | exit 3, solo SA-LICENSE |
| lean-compact | 75 | familia-8 | sí | sí | sí | references/checkpoint.md | exit 3, solo SA-LICENSE |
| knowledge-graph | 47 | familia-8 | sí | sí | sí | — | exit 3, solo SA-LICENSE |
| graphify | 28 | familia-8 | sí | sí | sí | — | exit 3, solo SA-LICENSE |
| obsidian-vault | 66 | familia-8 | sí | sí | sí | references/sintaxis-obsidian.md | exit 3, solo SA-LICENSE |

Ninguna skill tiene `scripts/`. Ningún BLOCK.

## 2. Notas y veredicto

Primero puntué con la rúbrica B y después comparé con la nota declarada. Orden de los ítems: Disparo, Accionable, Verificable, Correcta, Segura, Coste, Encaje, Riesgo.

| Skill | Nota declarada | Nota del juez (desglose) | Diferencia | Veredicto |
|---|---|---|---|---|
| api-design-patterns | 22 | 21 (3,3,3,2,2,3,3,2) | −1 | CON CAMBIOS |
| database-optimization | 22 | 22 (3,3,2,3,3,3,3,2) | 0 | APROBADA |
| sqlite-mysql-bridge | 21 | 20 (3,3,2,2,3,3,2,2) | −1 | CON CAMBIOS |
| security-hardening | 22 | 21 (3,3,2,2,3,3,3,2) | −1 | CON CAMBIOS |
| performance-budget | 21 | 20 (3,3,2,2,2,3,2,3) | −1 | CON CAMBIOS |
| clean-code | 20 | 21 (3,3,2,2,2,3,3,3) | +1 | APROBADA |
| codebase-design | 21 | 21 (3,3,2,2,2,3,3,3) | 0 | APROBADA |
| domain-modeling | 21 | 21 (3,3,2,2,2,3,3,3) | 0 | APROBADA |
| dependency-mapping | 19 | 19 (3,3,3,1,2,3,1,3) | 0 | CON CAMBIOS |
| antislop-code | 20 | 22 (3,3,2,3,2,3,3,3) | +2 | APROBADA (con mejora menor) |
| context-sentinel | 20 | 21 (3,3,2,2,3,3,2,3) | +1 | CON CAMBIOS (menor) |
| lean-compact | 20 | 21 (3,3,3,2,2,3,3,2) | +1 | APROBADA (con mejora menor) |
| knowledge-graph | 20 | 21 (3,3,2,2,3,3,3,2) | +1 | APROBADA |
| graphify (alias) | 15 | 19 (3,2,0,3,3,3,3,2) | +4 | APROBADA |
| obsidian-vault | 20 | 22 (3,3,2,3,3,3,3,2) | +2 | APROBADA |


**Inflación:** no hay ninguna nota inflada en más de 2 puntos. La única diferencia mayor de 2 es `graphify` (+4): la nota declarada es más baja que la mía, así que no es inflación. Sí aparecen errores de contenido que la autoauditoría no vio; se detallan abajo.

## 3. Hallazgos de contenido (por gravedad)

### Altos (instrucción rota o que lleva a error)

1. **security-hardening/SKILL.md:66: el `grep` de patrones peligrosos no encuentra nada.**
   - En la fuente cruda pone `grep -rnE "\$_REQUEST\|innerHTML\|eval\(..."`. Con `-E`, `\|` es un `|` literal, y dentro de comillas dobles `\$` llega a grep como `$`, que es un ancla.
   - Lo comprobé en local: el patrón tal cual devuelve rc=1 sobre un archivo con `$_REQUEST` e `innerHTML`. Aun sin las barras de escape de la tabla, sigue sin encontrar `$_REQUEST`.
   - La comprobación da un falso "limpio".
   - **Cambio:** saca el comando de la tabla y ponlo en un bloque de código con comillas simples:
     `grep -rnE '\$_REQUEST|innerHTML|eval\(|unserialize\(|shell_exec|[^_]exec\(' api plugin assets`
     En la celda de la tabla deja "ver bloque abajo".
2. **api-design-patterns/references/errores-y-paginacion.md:45: el parámetro con nombre `:t` se usa dos veces.**
   - El manual de PHP (PDO::prepare) dice que un mismo marcador con nombre no se puede repetir si la emulación está desactivada. La skill exige `EMULATE_PREPARES=false`.
   - En MySQL da `HY093`, pero la línea 68 afirma que la forma funciona en SQLite y MySQL.
   - **Cambio:** `' AND (created_at < :t1 OR (created_at = :t2 AND id < :i))'`, con `$params[':t1'] = $params[':t2'] = (string)$cur['t'];`.
3. **dependency-mapping/SKILL.md:25 y :42: citan `team/contrato-api.md`, que no existe.**
   - No hay carpeta `team/`. La familia 3 corrigió este mismo error en api-design-patterns, pero aquí sigue.
   - **Cambio:** en ambas líneas, sustituye `team/contrato-api.md` por "`tests/api.test.mjs` y `tests/mcp.test.mjs` (el contrato vive en las pruebas)".

### Medios

4. **api-design-patterns/references/errores-y-paginacion.md:72: la tabla de idempotencia tiene `key TEXT PRIMARY KEY` global.**
   - Si dos proyectos o tokens usan la misma clave, uno recibe la respuesta guardada del otro. Eso es una fuga entre inquilinos (IDOR).
   - **Cambio:** `idempotency_keys(project_id INTEGER NOT NULL, key TEXT NOT NULL, ..., PRIMARY KEY(project_id, key))`.
   - Añade a SKILL.md:55: "la clave se aísla por proyecto/token".
5. **sqlite-mysql-bridge/SKILL.md:18 y :75: dan por hecho un driver que no existe.**
   - `StorageDriverInterface` está en `api/StorageDriverInterface.php`, pero no tiene ninguna implementación (`grep "implements StorageDriverInterface"` da 0 resultados).
   - La línea 32 manda usar "el helper del driver", que tampoco existe.
   - **Cambio en l.18:** "La interfaz `StorageDriverInterface` existe pero hoy no tiene implementación; el código usa `api/Database.php` (solo SQLite). Si se añade MySQL, las diferencias van en una implementación de esa interfaz."
   - **Cambio en l.32:** "concatena en PHP".
6. **sqlite-mysql-bridge/SKILL.md:30: contradice a su propia referencia.**
   - La línea dice "No uses `VALUES(c)`", pero `references/dialectos.md:26` dice que MariaDB no acepta `AS new` y necesita `VALUES()`. La description promete MySQL y MariaDB.
   - **Cambio en la celda Regla:** "MySQL 8.0.19+: alias `AS new`; MariaDB: `VALUES(c)` (no acepta el alias)".
   - **Cambio en l.42:** añade que en MariaDB la colación por defecto de utf8mb4 no es `0900_ai_ci`.
7. **performance-budget/SKILL.md:61 y references/medicion.md:19 y :39: usan `http://localhost:8000/`.**
   - El proyecto corre en XAMPP en `http://localhost/Open-to-code/` (README/INSTALL).
   - **Cambio:** usa `http://localhost/Open-to-code/`, y `.../api/tasks?limit=50` en la línea 39.
8. **performance-budget/SKILL.md:61 y :62: `npx lighthouse` y `lhci autorun` descargan paquetes de la red.**
   - Su propia referencia (medicion.md:34) dice que instalar dependencias es "pregunta antes", pero SKILL.md no lo dice.
   - **Cambio:** añade a la celda "(si no está instalado, pide permiso antes: `npx` descarga el paquete)".
9. **context-sentinel/SKILL.md:32-37: la tabla de modelo y esfuerzo (ADR-003) ya no coincide con los agentes.**
   - El frontmatter actual de los agentes dice `model: inherit` en todos. `creative-director` tiene `effort: medium`, no low. El agente `observador` no existe en `plugin/agileforge/agents/`.
   - **Cambio:** "Orientativo según ADR-003; manda el frontmatter del agente (`model`/`effort`)". Sustituye "observador" por "observador de la Vista (plugin agileforge-vista)" o quítalo.
10. **security-hardening/references/owasp-asvs.md:59: el filtro SSRF se queda corto.**
    - `FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE` no excluye rangos como CGNAT 100.64.0.0/10.
    - **Cambio:** en PHP 8.2 (el stack del proyecto) usa `FILTER_FLAG_GLOBAL_RANGE`.
    - Añade `CURLOPT_PROTOCOLS => CURLPROTO_HTTPS` en el paso 4.

### Bajos

11. **security-hardening/SKILL.md:53:** propone `frame-ancestors 'self'`, pero `api/bootstrap.php:369` usa `'none'`. Pon "`frame-ancestors 'none'` (como `api/bootstrap.php`)".
12. **antislop-code/SKILL.md:59:** el filtro trata las líneas `#[...]` (atributos PHP, que la l.23 protege) como comentario. Un cambio en un atributo pasaría como "solo comentarios". Comprueba además aparte que `git diff -U0 | grep -E '^[+-]\s*#\['` salga vacío.
13. **lean-compact/SKILL.md:67:** la regla pide no subir `.claude/checkpoint.md`, pero `.gitignore` no lo ignora (`git check-ignore` rc=1). Añade: "comprueba con `git check-ignore .claude/checkpoint.md`; si no está ignorado, propón añadirlo a `.gitignore`".
14. **lean-compact/references/checkpoint.md:25:** el ejemplo de ID es `DEC-12`, pero el proyecto usa `ADR-0xx`. Cámbialo por `ADR-026`.
15. **database-optimization/SKILL.md:69:** "dos escrituras simultáneas sin `database is locked`" no dice cómo comprobarlo. Indica un comando: dos `node`/`php` en paralelo contra la BD temporal, o la prueba de concurrencia existente si la hay.
16. **clean-code/SKILL.md:57:** al `grep` le falta la ruta. Pon `git diff --name-only | xargs grep -nE ...`.

## 4. Coherencia con las reglas de AgileForge

- Ninguna skill propone git destructivo, borrar fuera del temporal ni SQL concatenado. El único SQL interpolado es `LIMIT` tras `(int)` y acotado.
- Todas repiten la regla de no tocar `data/agileforge.sqlite`. `explain-sqlite.md` incluso tiene una guarda, aunque no distingue mayúsculas en Windows: conviene `strtolower` antes de `str_ends_with`.
- La atribución está presente en las 15. El material CC BY-SA (OWASP, trailofbits) se declara solo como inspiración.
- Datos de OWASP Top 10:2025 y ASVS 5.0.0 (V1–V17, mayo de 2025) correctos. Umbrales de Web Vitals correctos. `utf8mb4_0900_ai_ci`, `VALUES()` obsoleto desde 8.0.20 y `STRICT` 3.37+ correctos. Valores de `api/Database.php` (busy_timeout 15000, WAL, EMULATE_PREPARES=false) correctos.

## 5. Informes de familia desfasados (no afectan a la nota)

- familia-3.md, "Hallazgos fuera del alcance": dice que `api/bootstrap.php` envía `X-XSS-Protection: 1; mode=block`, pero hoy envía `0` (l.31). Corrige o marca como resuelto.
- familia-4.md, "Riesgos": dice que ningún agente carga `antislop-code`, pero `plugin/agileforge/agents/backend.md:30` ya la lista. Actualiza.
