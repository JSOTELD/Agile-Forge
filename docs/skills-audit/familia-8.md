# Familia 8: Contexto

**Skills:** context-sentinel, lean-compact, knowledge-graph, graphify (alias), obsidian-vault.
**Agentes:** graph-curator (knowledge-graph, obsidian-vault, context-sentinel, lean-compact); también chief-architect y game-tech-lead usan context-sentinel, lean-compact y knowledge-graph.

## Repositorios contrastados (6)

Clonados en cuarentena con `core.symlinks=false`; no se ejecutó nada de ellos. `skill-audit` marcó REVIEW `SA-LICENSE` en todas las carpetas porque la licencia está en la raíz del repo; la licencia se revisó a mano.

| Repositorio | Licencia | Estrellas (2026-12-12) | Último push | skill-audit | Uso |
|---|---|---|---|---|---|
| muratcankoylan/Agent-Skills-for-Context-Engineering | MIT | 18 516 | 2026-11-27 | REVIEW: SA-INJECT ("system prompt") y SA-NET ("websocket" en una prueba) falsos positivos; SA-DESTRUCT en `filesystem_context.py:414` (`rmtree` de una carpeta demo local); scripts **no copiados** | Salidas a archivo, señales de saturación, resumen anclado, tokens por tarea |
| addyosmani/agent-skills | MIT | 124 249 | 2026-12-03 | REVIEW (licencia) | Contraste (context-engineering) |
| mattpocock/skills | MIT | 345 166 | 2026-12-11 | REVIEW (licencia) | Traspaso con fecha, skills sugeridas, sin secretos |
| obsidianmd/obsidian-skills | MIT (Steph Ango) | 58 224 | 2026-11-26 | REVIEW (licencia) | Sintaxis de wikilinks, incrustaciones, callouts y regla de alias |
| Graphify-Labs/graphify (antes safishamsi/graphify) | Apache-2.0 + MIT | 159 994 | 2026-12-09 | REVIEW (licencia); repo de 50 MB, carpeta de la skill 0,1 MB | Verificación de comandos y flags en `graphify/cli.py` (v0.9.129) |
| obra/superpowers | MIT | 336 544 | 2026-12-12 | REVIEW (licencia) | Contraste |

Versiones del usuario en `~/.claude/skills` (context-sentinel, lean-compact y graphify 0.9.97) se usaron como candidatas:

- Se tomó el patrón de checkpoint de menos de 500 tokens en `.claude/checkpoint.md`.
- Se descartaron sus cifras no medidas ("99,8 % libre", "2 segundos").
- No se copió su skill graphify de 836 líneas, que incluye hooks.

## Matriz (rúbrica B, 0–24)

| Skill | Antes | Mejor externo | Después | Qué se ganó | Qué se corrigió |
|---|---|---|---|---|---|
| context-sentinel | 17 | murat filesystem-context 16 | 20 | Salidas de comandos a log temporal + cola, señales de saturación, regla de BD temporal | Tabla ADR-003 en una sola línea difícil de leer; ruta temporal segura en Windows (`$TMPDIR` vacío) |
| lean-compact | 17 | murat context-compression 16 | 20 | Checkpoint < 500 tokens con plantilla, "actualiza, no regeneres", tokens por tarea, traspaso fechado | No había forma de persistir el estado antes de compactar |
| knowledge-graph | 19 | graphify upstream 12 | 20 | `--budget` por defecto (2000) documentado; lista de comandos prohibidos (hook, watch, add url, neo4j-push) | Sin cambios de fondo |
| graphify (alias) | 9 | — | 15 | Reglas y fuentes | La description no tenía disparador ("cuando") y fallaba la prueba |
| obsidian-vault | 17 | obsidianmd obsidian-markdown 17 | 20 | Regla de alias (no resuelven enlaces), barra escapada en tablas, enlaces a bloque, incrustaciones, callouts, comprobación de enlaces con `grep` | Faltaba cómo verificar sin Obsidian |

## Seguridad (hooks y scripts)

- Ninguna skill de la familia trae `scripts/` ni hooks. Las cinco quedaron sin BLOCK.
- Rechazados de graphify:
  - `graphify hook install`, porque instala un hook post-commit persistente;
  - `--watch`;
  - `add <url>`, porque usa la red;
  - `--neo4j-push`, porque usa la red;
  - las instrucciones de integrar graphify en CLAUDE.md.
  Esto coincide con las reglas duras de graph-curator (`GRAPHIFY_BACKEND=none`, sin instalaciones).
- Rechazados de obsidian-skills: `obsidian-cli`, `obsidian-headless` y `defuddle`, porque actúan sobre la app o la red. Solo se usó la sintaxis Markdown.
- Rechazados de murat: todos los `.py` (incluye `rmtree`).

## Pruebas

- `tests/skills-quality.test.mjs` pasa en las 5 skills.
- No se tocaron agentes ni packs, así que no hacía falta `tests/repo.test.mjs`.

## A/B propuesto

| Skill | Entrada | Métrica | Umbral |
|---|---|---|---|
| context-sentinel + lean-compact | 5 historias reales de backend ejecutadas con y sin las skills nuevas | Tokens totales por historia (`report_usage`) y relecturas de archivos | −20 % de tokens por tarea, sin bajar la tasa de aprobación en revisión |
| lean-compact (checkpoint) | Sesión cortada a mitad de 3 historias y retomada desde el checkpoint | Pasos rehechos o archivos releídos tras retomar | ≤ 1 archivo releído por historia y 0 decisiones perdidas |
| obsidian-vault | 10 fichas de fuente nuevas | Enlaces fantasma en `fuentes/` y `notas/` | 0 enlaces fantasma (salvo IDs futuros) |

## Riesgos y descartes

- **Defecto:** el alias `graphify` tenía una description sin disparador. Corregido.
- **Defecto:** el usuario tiene instalada graphify 0.9.97 y los flags se verificaron en la 0.9.129. `query`, `path`, `explain` y `--budget` existen en ambas según la skill del usuario, pero no se ejecutó el binario.
- `.claude/checkpoint.md` puede chocar con hooks del usuario (garry-dustpan, context-sentinel global) que escriben el mismo archivo. La skill pide actualizar por secciones, no regenerar.
- Context7 no se consultó para graphify ni Obsidian. Se verificó leyendo el código fuente del repo y la skill oficial de obsidianmd.
- No verificable sin ejecutar el A/B: el ahorro real de tokens. Las puntuaciones son juicio con la rúbrica B.
