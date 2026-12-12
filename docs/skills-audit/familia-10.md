# Familia 10: Narrativa / videojuegos

**Skills:** creative-product-innovator (auditada y reescrita) y 4 nuevas: story-structure, game-design-doc, gameplay-engineering, world-bible.
**Agentes:** screenwriter, script-editor, character-writer, dialogue-writer, worldbuilder, story-producer, narrative-designer, game-designer, level-designer, gameplay-programmer, game-ai-programmer, graphics-programmer, audio-designer (y sus packs en `packs/historias` y `packs/videojuegos`).

## Repositorios contrastados

Ningún script de terceros se ejecutó. Solo se leyeron los repos clonados en cuarentena con `core.symlinks=false`.

| Repositorio | Licencia | Estrellas (2026-12-12) | Último push | skill-audit | Uso |
|---|---|---|---|---|---|
| Donchitos/Claude-Code-Game-Studios | MIT | 42 963 | 2026-11-09 | REVIEW (SA-HOOKS, SA-LICENSE) | Plantillas de GDD, pilares, curva de dificultad, documento de nivel, chequeo de balance, facciones, brainstorm, pautas de IA y perfilado |
| jtydhr88/screenwriting-skills | MIT | 2 327 | 2026-11-24 | REVIEW (SA-LICENSE) | Diagnóstico de diálogo, escena, ficha de personaje, biblia de serie. Su NOTICE excluye las citas de libros, así que no se copian |
| alirezarezvani/claude-skills | MIT | 31 185 | 2026-12-05 | REVIEW (SA-LICENSE) | product-discovery (árbol de oportunidades, mapa de supuestos) y game-universe-studio (manifiesto y coherencia) |
| wshobson/agents | MIT | 43 473 | 2026-12-12 | REVIEW (SA-LICENSE) | godot-gdscript-patterns, unity-ecs-patterns, startup-business-analyst |
| thedivergentai/Game-Dev-Agentic-Skills | LGPL-3.0 | 1 057 | 2026-10-16 | REVIEW (SA-LICENSE) | No es permisivo: sirvió solo de contraste e inspiración y no se copió texto (máquinas de estados, navegación, balance Monte Carlo, diálogo) |
| anthropics/skills | Apache-2.0 por skill | 207 174 | 2026-12-04 | — | No tiene skills de narrativa ni de juego, así que no se usó |

En todas las skills contrastadas, SA-LICENSE se debe a que la licencia está en la raíz del repo y no en la carpeta de la skill. No hubo ningún BLOCK.

Se usó Context7 para verificar dos valores por defecto:
- Godot stable: `physics_ticks_per_second = 60`.
- Unity 6000.6: `Time.fixedDeltaTime = 0.02` (50 Hz).

## Matriz (rúbrica B, 0–24)

| Skill | Antes | Mejor externo | Después | Qué se ganó | Qué se corrigió |
|---|---|---|---|---|---|
| creative-product-innovator | 15 | 18 alirezarezvani product-discovery | 21 | Árbol de oportunidades, mapa de supuestos, rejilla ERRC, variante para juegos e historias, micro-detalles | Le faltaban el marcador, las secciones de Reglas y de Fuentes y la tabla de verificación. La versión del usuario (6/24, `allowed-tools: Bash`) no se integró tal cual |
| story-structure (nueva) | 0 | 17 jtydhr88 sw-dialogue (en chino, sin encaje AgileForge) | 21 | Logline, beats, escena como cambio de valor, ficha de personaje, 7 pruebas de diálogo, orden de revisión | — |
| game-design-doc (nueva) | 0 | 19 Donchitos design-system/balance-check | 21 | GDD en 12 secciones, balance contra objetivo con NO EVALUADA, fuentes y sumideros, ritmo de nivel | Se añadió una regla de ética de monetización |
| gameplay-engineering (nueva) | 0 | 17 Donchitos gameplay/ai-programmer | 20 | Paso fijo verificado, FSM/HSM/pila, búfer de entrada, IA por complejidad, percepción, presupuesto de frame (sin presupuesto = NO EVALUADO), pruebas deterministas | — |
| world-bible (nueva) | 0 | 16 jtydhr88 sw-series-engine-bible | 20 | Reglas con coste, facciones, cronología, glosario con términos prohibidos, niveles de canon, registro de continuidad | — |

## Asignación a agentes y packs

Se añadieron 17 ids, cada uno en el agente y en su pack.

| Skill | Agentes que la reciben |
|---|---|
| story-structure | screenwriter, script-editor, character-writer, dialogue-writer, story-producer, narrative-designer |
| world-bible | worldbuilder, story-producer, script-editor, narrative-designer |
| game-design-doc | game-designer, level-designer, narrative-designer |
| gameplay-engineering | gameplay-programmer, game-ai-programmer, graphics-programmer, audio-designer |

No hizo falta tocar PHP: `Repository::skillsFromFiles()` y `Database::syncSkillCatalog()` leen los SKILL.md directamente. Todos los ids de skill de los 13 agentes existen. No se encontraron defectos de frontmatter en los agentes.

## Pruebas

- `skills-quality.test.mjs`: las 5 skills de la familia pasan tanto los criterios de integración como skill-audit. Hay 2 fallos y ninguno es de esta familia:
  - "todas las skills auditadas" (se pidió ignorarlo).
  - "cada familia tiene su informe", porque falta `familia-2.md`, que corresponde a otra familia.
- `repo.test.mjs`: en verde.
- `skill-audit` sobre las 5 skills: REVIEW solo por SA-LICENSE, igual que el resto de skills internas.

## Riesgos y descartes

- El hook `.claude/hooks/update-check.sh` de Donchitos llama a la API de GitHub (red). No se copió ni se ejecutó, y solo se tomaron plantillas de texto.
- thedivergentai (LGPL-3.0) solo sirvió de inspiración.
- Repos descartados:
  - Stanestane/game-design-skills-bundle, por licencia NOASSERTION.
  - Wilson520403/game-design-skills, por tener 10 estrellas.
  - Varios repos de worldbuilding con 0–7 estrellas.
- Derechos: todas las skills prohíben recrear obras, personajes, mundos o tramas existentes y citar libros de guion. Solo se usan técnicas de conocimiento común (tres actos, MDA, A*, FSM).
- Ninguna skill se ha probado aún con un caso real del tablero, así que las puntuaciones "Después" son estimaciones del auditor.

## Propuesta A/B

- **Entrada:**
  - 5 escenas de borrador con defectos sembrados: diálogo expositivo, escena sin cambio de valor y voces indistinguibles.
  - 3 GDD de sistema incompletos (sin fórmulas, sin objetivos y sin casos límite).
- **Variantes:** el agente sin la skill nueva (A) y con ella (B).
- **Métrica:** porcentaje de defectos sembrados que el agente detecta y corrige o marca como NO EVALUADO.
- **Umbral:** B ≥ 80 % y al menos 20 puntos más que A, sin subir más de un 15 % los tokens de salida.
