# Familia 6: Gestión ágil y dirección

**Skills:** agile-project-manager, director-gestion-equipo, director-priorizacion-valor, director-toma-decisiones.
**Agentes:** director, project-manager, story-producer.

## Repositorios contrastados (7)

Se clonaron en cuarentena (`--depth 1`, sin symlinks) y solo se leyeron: no se ejecutó ningún script. Todos los permisivos dieron `skill-audit` REVIEW (código 3) solo por SA-LICENSE, porque la licencia está en la raíz del repositorio y no en la carpeta de la skill. Ninguno dio BLOCK.

| Repositorio | Licencia | Estrellas (2026-12-12) | Último push | skill-audit | Uso |
|---|---|---|---|---|---|
| alirezarezvani/claude-skills (scrum-master, product-manager-toolkit) | MIT | 31 185 | 2026-12-05 | REVIEW (SA-LICENSE) | Umbrales de salud del flujo, escalas RICE |
| phuryn/pm-skills (sprint-plan, retro, prioritization-frameworks) | MIT | 28 698 | 2026-11-08 | REVIEW (SA-LICENSE) | Margen 15-20%, DoR, retro con métrica, votación independiente |
| anthropics/knowledge-work-plugins (product-management) | Apache-2.0 | 37 918 | 2026-12-11 | REVIEW (SA-LICENSE) | Contraste de sprint planning |
| wshobson/agents (architecture-decision-records) | MIT | 43 473 | 2026-12-12 | REVIEW (SA-LICENSE) | Cuándo escribir un ADR, ciclo de vida |
| addyosmani/agent-skills | MIT | 124 249 | 2026-12-03 | REVIEW (SA-LICENSE) | Encargos autosuficientes, documentar el porqué |
| joelparkerhenderson/architecture-decision-record | NOASSERTION | 17 638 | 2026-12-04 | no clonado | Solo inspiración (formato Nygard), sin texto |
| deanpeters/Product-Manager-Skills | NOASSERTION | 8 341 | 2026-12-11 | no clonado | Descartado por licencia |

Referencias normativas: Scrum Guide 2020 (CC BY-SA 4.0), WSJF (SAFe / Reinertsen), RICE (Intercom). También se leyó la versión del usuario en `~/.claude/skills/agile-project-manager` (sin estado ni fuentes; aporta Gherkin y DoD, ya incluidos).

## Matriz (rúbrica B, 0–24)

| Skill | Antes | Mejor externo | Después | Qué se ganó | Qué se corrigió |
|---|---|---|---|---|---|
| agile-project-manager | 13 | 17 scrum-master (alirezarezvani) | 21 | Vocabulario Scrum 2020, DoR, tabla de salud del flujo, retro con ≤3 acciones medibles, `references/scrum-2020.md` | No distinguía eventos/compromisos; sin Sprint Goal ni Product Goal; margen fijo del 20% sin base en velocidad |
| director-gestion-equipo | 14 | 15 agent-skills (addyosmani) | 20 | Plantilla de encargo verificable, límite WIP explícito, tabla de roles | Faltaba qué hacer si el agente no tiene `submit_for_review` |
| director-priorizacion-valor | 13 | 17 prioritization-frameworks (phuryn) | 21 | WSJF y RICE con fórmulas y escalas correctas, elección de método, votación independiente, plantilla de decisión | Fórmula propia sin escalas ni advertencias; mezcla de métodos posible |
| director-toma-decisiones | 14 | 17 architecture-decision-records (wshobson) | 21 | Cuándo registrar y cuándo no, puertas de uno/dos sentidos, plantilla ADR ligada a los mínimos de `record_decision`, ciclo de vida | Asumía un estado "superseded" que el MCP no tiene; ahora se modela con `deprecated` + decisión nueva |

## Pruebas

- `tests/skills-quality.test.mjs`: las 4 skills pasan (frontmatter, disparador, marca, reglas, fuentes, ≤120 líneas, sin scripts, skill-audit sin BLOCK).
- No se tocaron agentes ni packs, así que `tests/repo.test.mjs` no era necesario.

## Riesgos y descartes

- Scripts Python de alirezarezvani (Monte Carlo de velocidad, calculadoras RICE): no se copiaron; la skill da las fórmulas y los umbrales sin depender de Python.
- joelparkerhenderson y deanpeters: licencia sin declarar en GitHub; el primero solo como idea, el segundo descartado.
- Los umbrales de salud (85%, 20%, 15%, 70%) son heurísticas de un repositorio, no de la Scrum Guide; la skill los presenta como orientativos.
- Defectos en agentes (no corregidos, fuera de alcance): `project-manager` no tiene `submit_for_review` aunque su pack declara `can_submit_evidence`; `director` tampoco la tiene (correcto, no entrega trabajo propio).

## Propuesta A/B

- **Entrada:** backlog fijo de 10 historias con valor, fechas, riesgo y tamaño, y un orden de referencia hecho por el Product Owner humano.
- **A:** skill anterior (fórmula (valor+urgencia)/esfuerzo). **B:** skill nueva (WSJF).
- **Métrica:** tau de Kendall entre el orden del agente y el del PO; además, si el corte "imprescindible" cabe en la capacidad con margen.
- **Umbral:** B gana si tau ≥ 0,6 y supera a A en ≥ 0,1 en 3 ejecuciones, y el corte cabe en las 3.
