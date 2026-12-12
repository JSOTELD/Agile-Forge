# Familia 1: Diseño visual / UI

**Skills:** impeccable, ui-polish, design-system, ui-ux-pro-max, antislop-ui, antislop-layoutmobile, responsive-design, tailwind-mastery (más taste-skill, auditada aparte).
**Agentes:** creative-director, frontend, image/concept/storyboard/motion designers, technical-artist.

## Repositorios contrastados (11)

Todos pasaron el filtro A: licencia permisiva, actividad en los últimos 12 meses, `skill-audit` sin BLOCK (código 0), sin red ni telemetría en sus scripts (no se ejecutó ninguno).

| Repositorio | Licencia | Estrellas (2026-12-12) | Uso |
|---|---|---|---|
| pbakaus/impeccable | Apache-2.0 | 125 535 | Modos, lista de rechazos, triaje de polish |
| anthropics/skills (frontend-design) | Apache-2.0 | 207 174 | Plan previo, calibración |
| alirezarezvani/claude-skills (design-qa) | MIT | 31 185 | Reglas duras de QA |
| wshobson/agents | MIT | 43 473 | Semver de tokens, Tailwind v4 |
| plugin87/ux-ui-agent-skills | MIT | 3 306 | Alias `var()` sin resolver |
| heydamir/unslop | CC BY 4.0 | 29 283 | Auditoría, niveles, 9 pasadas |
| nextlevelbuilder/ui-ux-pro-max-skill | MIT | 162 714 | Contraste (datos Python descartados) |
| Owl-Listener/designer-skills | MIT | 3 679 | Contraste |
| addyosmani/agent-skills | MIT | 124 249 | Contraste |
| dickwu/apple-design-skill | MIT | 7 833 | Contraste (ajeno al stack web) |
| google-labs-code/stitch-skills | Apache-2.0 | 17 857 | Contraste |

## Matriz (rúbrica B, 0–24)

| Skill | Antes | Mejor externo | Después | Qué se ganó | Qué se corrigió |
|---|---|---|---|---|---|
| impeccable | 9 (stub) | 20 frontend-design | 22 | Modos, plan previo, rechazos, verificación | No se trae la CLI ni el modo en vivo |
| ui-polish | 16 | 19 design-qa | 22 | Reglas duras, triaje, puerta axe, 320px | — |
| design-system | 16 | 19 wshobson | 21 | Semver, deprecación, alias rotos | — |
| ui-ux-pro-max | 8 (stub) | 15 ui-ux-pro-max | 21 | Nielsen 0–4, recorrido, WCAG 2.5.8 | Externo depende de Python y CSV: descartado |
| antislop-ui | 8 (stub) | 14 unslop | 21 | Auditoría, niveles, 9 pasadas | Prohibición del peso 700 pasa a valor por defecto |
| antislop-layoutmobile | 6 (draft) | — | 20 | Tabla de anti-patrones móviles medibles | Estaba vacía |
| responsive-design | 19 | 19 | 22 | Container queries, lógicas, reflow 1.4.10 | — |
| tailwind-mastery | 16 | 18 wshobson | 22 | Detección v3/v4, equivalencias | Solo enseñaba v3 (obsoleto); verificado con Context7 |

## Pruebas

- `tests/skills-quality.test.mjs`: frontmatter, disparador, reglas, fuentes, ≤120 líneas, sin scripts externos, `skill-audit` sin BLOCK, y Tailwind v4.
- A/B práctico: ver `docs/skills-audit/ab-familia-1.md`.

## Riesgos

- Las estrellas son del repositorio, no de la skill; se usaron solo como filtro de entrada.
- unslop es CC BY 4.0: se mantiene la atribución a Damir Sokolovsky.
