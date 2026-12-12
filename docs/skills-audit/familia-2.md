# Auditoría de skills — Familia 2: Accesibilidad

**Skills:** `accessibility-wcag`, `wcag-a11y-audit`, `a11y-screen-reader`
**Agentes que las usan:** `a11y-ux-auditor`, `game-ui-programmer`, `localization-specialist`
**Fecha:** 2026-12-12 · Rúbrica B (8 criterios × 0-3, máx. 24) · Marca `<!-- af-audit: familia-2 -->`

## Repositorios evaluados
`gh search repos` no estuvo disponible (HTTP 403, cuota de búsqueda agotada); los candidatos se tomaron del brief y de clones ya en cuarentena, y los metadatos con `gh api repos/<repo>`. Ningún código de los clones se ejecutó.

| Repositorio | Licencia | Estrellas (2026-12-12) | Último push | skill-audit | Uso |
|---|---|---|---|---|---|
| W3C WCAG 2.2 (vía Context7 `/websites/w3_wai_wcag22`) | W3C Document License | — | — | — | Numeración y nombres de criterios |
| `dequelabs/axe-core` + `axe-core-npm` (Context7) | MPL-2.0 | 8008 | 2026-12-11 | no aplica (solo docs) | API `AxeBuilder`, tags, regla `target-size`; solo referencia |
| `addyosmani/agent-skills` (accessibility-engineering) | MIT | 124249 | 2026-12-03 | REVIEW: `scripts/audit-a11y.sh` usa `npx --yes` y `rm -rf` de su mktemp (benigno); SA-INJECT falso positivo en comentario HTML de ejemplo | Flujo por fases, "no verificado ≠ conforme"; script no copiado |
| `wshobson/agents` (accessibility-compliance, wcag-audit-patterns, screen-reader-testing) | MIT | 43473 | 2026-12-12 | REVIEW: solo licencia | Severidad, comandos NVDA/VoiceOver |
| `alirezarezvani/claude-skills` (a11y-audit) | MIT | 31185 | 2026-12-05 | REVIEW: SA-INJECT falso positivo (comentarios HTML en ejemplos); escáneres Python no copiados | Contraste de severidad/SLA; **contiene un error** (ver abajo) |
| `trailofbits/skills` | CC-BY-SA-4.0 | 8778 | 2026-12-10 | — | Descartado para esta familia (share-alike) |

## Matriz
| Skill | Antes | Mejor externo | Después | Qué se ganó | Qué se corrigió |
|---|---|---|---|---|---|
| accessibility-wcag | 14 | addyosmani accessibility-engineering (19) | 21 | Los 6 criterios nuevos de 2.2 con técnica concreta; tabla de verificación; notas de juegos y localización en `references/` | Decía WCAG 2.1; sin fuentes ni Reglas AgileForge; 2.5.8 (24px) mezclado con el estándar propio (44px) sin distinguirlos; se avisa de que 4.1.1 está retirado |
| wcag-a11y-audit | 4 (stub draft) | addyosmani accessibility-engineering (19) | 20 | Proceso completo automático→manual→lector→triage→retest, severidad, plantilla de informe, "sin verificar" explícito | Era un stub genérico con WCAG 2.1 |
| a11y-screen-reader | 4 (stub draft) | wshobson screen-reader-testing (16) | 20 | Reglas de ARIA, regiones vivas, tabla de comandos NVDA/VoiceOver, guion de prueba, `toMatchAriaSnapshot`, patrones por componente | Era un stub genérico |

Puntuación "después" por criterio (Disparo/Accionable/Verificable/Correcta/Segura/Contexto/Encaje/Riesgo): accessibility-wcag 3/3/3/3/2/2/3/2 · wcag-a11y-audit 3/3/3/3/2/2/2/2 · a11y-screen-reader 3/3/2/3/2/2/2/3.

## Errores encontrados en fuentes externas
- `alirezarezvani/claude-skills` a11y-audit (`wcag-22-new-criteria.md`) llama **"Focus Appearance" al 2.4.11**. En WCAG 2.2 el 2.4.11 es *Focus Not Obscured (Minimum)* (AA); *Focus Appearance* es el 2.4.13 (AAA). No se tomó ese texto; la skill lo advierte como anti-patrón.
- La tabla de cuota de uso de lectores de `wshobson` no cita fuente; no se incorporó.
- axe-core: la regla `target-size` (2.5.8) está desactivada por defecto, y `AxeBuilder#options()` sustituye a `withTags()` en lugar de combinarse. Documentado en `accessibility-wcag/references/wcag22-nuevos.md`.

## Defectos en agentes
- `a11y-ux-auditor` y el pack `packs/software/a11y_ux_auditor.md` decían "WCAG 2.1 AA": **corregido a 2.2** (solo esa cadena; `tests/repo.test.mjs` en verde).
- `game-ui-programmer` y `localization-specialist` no tenían guía específica: se añadió `accessibility-wcag/references/juegos-y-l10n.md` (sin tocar sus archivos).

## Pruebas
- `tests/skills-quality.test.mjs`: las tres skills pasan los criterios de integración y skill-audit (solo SA-LICENSE, REVIEW, como el resto del plugin). Fallo esperado ajeno: "todas las skills auditadas" (otras familias).
- `tests/repo.test.mjs`: verde tras cambiar agente y pack.

## Propuesta A/B (no ejecutada)
- **Entrada:** página HTML de prueba con 20 fallos sembrados y conocidos (8 detectables por axe, 12 manuales: foco tapado por cabecera fija, Kanban solo con arrastre, objetivo de 20px, región viva insertada ya con texto, bloqueo de pegado en contraseña, ayuda que cambia de sitio…).
- **A:** agente con la skill antigua. **B:** agente con `wcag-a11y-audit` + `accessibility-wcag`.
- **Métrica:** fallos detectados correctamente / 20, y falsos positivos; criterios citados con número y nombre correctos.
- **Umbral:** B ≥ 16/20 con ≤ 1 falso positivo y 0 criterios mal nombrados; A como línea base.

## Riesgos y descartes
- Sin prueba real con NVDA/VoiceOver en esta auditoría: la tabla de comandos se contrastó con `wshobson` y conocimiento de la documentación oficial, no ejecutando los lectores.
- axe-core es MPL-2.0: no se copia código, solo se documenta su uso.
- Escáneres Python de alirezarezvani y el script bash de addyosmani descartados (ejecutan `npx --yes`/descargas).
