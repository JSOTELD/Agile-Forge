# Familia 4: Arquitectura

**Skills:** clean-code, codebase-design, domain-modeling, dependency-mapping, antislop-code.
**Agentes:** chief-architect (usa las cuatro primeras), game-tech-lead (codebase-design, clean-code). Ningún agente ni pack lista `antislop-code`.

## Repositorios contrastados (7)

Clonados en cuarentena con `core.symlinks=false`; no se ejecutó nada de ellos. `skill-audit` dio REVIEW (código 3) en todas las carpetas solo por `SA-LICENSE`: la licencia está en la raíz del repo y no en la carpeta de la skill. Se revisó la licencia a mano.

| Repositorio | Licencia | Estrellas (2026-12-12) | Último push | skill-audit | Uso |
|---|---|---|---|---|---|
| mattpocock/skills | MIT | 345 166 | 2026-12-11 | REVIEW (licencia) | Vocabulario de módulos profundos, prueba de borrado, costuras, diseñar dos veces, glosario, regla de ADR |
| addyosmani/agent-skills | MIT | 124 249 | 2026-12-03 | REVIEW (licencia); code-review: SA-INJECT falso positivo | Valla de Chesterton, trampas de sobre-simplificación |
| miqdadbadjuber/anti-slop | MIT | 11 260 | 2026-12-06 | REVIEW (licencia) | Catálogo de comentarios de relleno y lista de qué conservar |
| heydamir/unslop | CC BY 4.0 | 29 283 | 2026-12-11 | REVIEW; `snapshot.mjs` (red) y `story.mjs` (exec/rm) **rechazados** | Idea de alcance solo-comentarios y medir antes/después |
| wshobson/agents | MIT | 43 473 | 2026-12-12 | REVIEW (licencia) | Contraste (architecture-patterns, ADR); sin texto incorporado |
| obra/superpowers | MIT | 336 544 | 2026-12-12 | REVIEW (licencia) | Contraste (verification-before-completion) |
| Graphify-Labs/graphify | Apache-2.0 + MIT | 159 994 | 2026-12-09 | REVIEW (licencia) | Verificación de flags de `graphify explain/path` usados en dependency-mapping |

Versiones del usuario en `~/.claude/skills` (codebase-design, domain-modeling, antislop-code): son copias de mattpocock/skills y anti-slop. Se usaron como candidatas a través de su repositorio de origen.

## Matriz (rúbrica B, 0–24)

| Skill | Antes | Mejor externo | Después | Qué se ganó | Qué se corrigió |
|---|---|---|---|---|---|
| antislop-code | 7 | anti-slop/antislop-code 18 | 20 | Tabla señal→acción, lista de qué conservar, verificación de que el diff solo toca comentarios | Era un stub con el texto genérico, título en inglés y alcance que pisaba a clean-code |
| clean-code | 17 | addyosmani code-simplification 18 | 20 | Valla de Chesterton, "pruebas sin modificar", trampas de sobre-simplificación, ternarios→`match` | Decía que "absorbía" antislop-code; ahora delega los comentarios en ella |
| codebase-design | 16 | mattpocock codebase-design 19 | 21 | Vocabulario (profundidad, costura, adaptador, palanca, localidad), prueba de borrado, regla de dos adaptadores, diseñar dos veces, categorías de dependencias | El anti-patrón "interfaz con una implementación" no tenía criterio; ahora lo tiene |
| domain-modeling | 16 | mattpocock domain-modeling 18 | 21 | Retar términos, contrastar con el código, glosario perezoso con `_Evitar_`, ADR con tres condiciones vía `record_decision` | Faltaba cuándo registrar decisiones y el formato del glosario |
| dependency-mapping | 18 | mattpocock improve-codebase-architecture 13 | 19 | Reglas AgileForge y fuentes | Sin cambios de fondo; aclarado el alias `graphify` |

El candidato externo de dependency-mapping puntúa bajo porque genera HTML con Tailwind y Mermaid por CDN, lo que implica red. Además tiene `disable-model-invocation`.

## Pruebas

- `tests/skills-quality.test.mjs` pasa en las 5 skills: frontmatter, disparador, marca, reglas, fuentes, ≤120 líneas, sin scripts externos y sin BLOCK de `skill-audit`.
- No se tocaron agentes ni packs, así que no hacía falta `tests/repo.test.mjs`.

## A/B propuesto

| Skill | Entrada | Métrica | Umbral |
|---|---|---|---|
| antislop-code | 10 archivos PHP/TS con 40 comentarios sembrados: 25 de relleno y 15 porqués o directivas | Precisión del borrado: % de relleno eliminado y % de porqués conservados. Además, líneas ejecutables tocadas | ≥ 85 % de relleno quitado, ≥ 95 % de porqués conservados y 0 líneas ejecutables cambiadas |
| clean-code | 5 funciones de 60-120 líneas con pruebas | Pruebas verdes sin modificar y complejidad ciclomática media | 100 % verdes y complejidad −20 % frente a la skill anterior |
| codebase-design | 3 historias de refactor de `api/*.php` | Revisores ciegos eligen la propuesta con o sin vocabulario | La nueva gana ≥ 2 de 3 |

## Riesgos y descartes

- **Defecto:** `antislop-code` no la carga ningún agente. Se propone añadirla a backend, frontend y chief-architect, o dejarla solo para revisión de QA. No se editaron agentes porque quedan fuera del alcance.
- **Defecto:** `game-tech-lead` lista `performance-budget`, que existe pero no pertenece a esta familia; no se auditó aquí.
- Descartado: los scripts de unslop (`snapshot.mjs` con red; `story.mjs` con exec/rm) y el informe HTML por CDN de improve-codebase-architecture.
- Descartado: el patrón de subagentes paralelos de "design it twice" como obligatorio. Queda opcional para no disparar coste.
- unslop es CC BY 4.0: se atribuye a Damir Sokolovsky aunque solo se tomó una idea, no texto.
- Las estrellas son del repositorio, no de la skill.
- No verificable: la eficacia real de las skills sin ejecutar el A/B; las cifras de la matriz son juicio con la rúbrica B.

## Addenda del tribunal de jueces (2026-12-12)

El informe decía que ningún agente carga `antislop-code`; desde esta auditoría lo carga `agents/backend.md`. `dependency-mapping` citaba `team/contrato-api.md`, que no existe; ahora remite a `tests/api.test.mjs` y `tests/mcp.test.mjs`. Veredictos completos en `jueces/`.
