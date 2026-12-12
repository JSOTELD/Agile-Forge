# Familia 11: CI y release engineering

**Skills:** ci-release-engineering (nueva).
**Agentes:** devops-release (subagente `plugin/agileforge/agents/devops-release.md` y rol `packs/software/devops_release.md`).

## Por qué existe

El juez 4 señaló que el rol `devops_release` tenía como misión la CI, los bundles MCP y las versiones, pero ninguna de sus skills cubría GitHub Actions ni el proceso de publicación. Las skills que tenía (app-portable, security-hardening, clean-code y las de contexto) son útiles, pero no le decían cómo diagnosticar una CI en rojo ni cómo publicar una versión.

## Fuentes

La skill está redactada desde cero. No se copió texto ni código de repositorios de terceros, así que no hubo cuarentena ni contraste de repos.

| Fuente | Tipo | Uso |
|---|---|---|
| `.github/workflows/ci.yml` del proyecto | Propia | Matriz, paridad de bundles, instalación en limpio |
| GitHub Docs, "Security hardening for GitHub Actions" | Documentación oficial | Mínimo privilegio, fijar acciones por SHA, inyección de scripts, `pull_request_target` |
| Semantic Versioning 2.0.0 | Especificación (CC BY 3.0) | Reglas de versión |
| Keep a Changelog 1.1.0 | Convención (MIT) | Secciones del CHANGELOG |

## Verificación

- `node bin/skill-audit.mjs plugin/agileforge/skills/ci-release-engineering` → REVIEW solo por SA-LICENSE, que es lo esperado en una skill propia sin archivo de licencia. No hay ningún BLOCK.
- El comando de coherencia de versiones de la skill, ejecutado en el repo, devuelve una sola versión (`3.0.1`) en los 5 manifiestos.
- `tests/skills-quality.test.mjs` cumple: marca, secciones obligatorias, `submit_for_review` y 61 líneas (el máximo es 120).

## Recomendación aplicada

- Aplicado: `ci.yml` fija `shivammathur/setup-php` al SHA `eb7c497e18156a6bbabfef1d3a82760b9eda3962` (v2.40.0). Se comprobó en GitHub que es el mismo commit que la etiqueta `v2`. Las acciones `actions/*` siguen por etiqueta, como permite la skill.
