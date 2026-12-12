# Auditoría de skills — Familia 5: QA

**Skills:** `webapp-testing`, `e2e-playwright-lean`, `mutation-verifier`
**Agentes que las usan:** `tester`, `qa-security`, `game-tester`
**Fecha:** 2026-12-12 · Rúbrica B (8 criterios × 0-3, máx. 24) · Marca `<!-- af-audit: familia-5 -->`

## Repositorios evaluados
`gh search repos` devolvió HTTP 403 (cuota de búsqueda agotada); metadatos con `gh api repos/<repo>`. Ningún código de los clones se ejecutó.

| Repositorio | Licencia | Estrellas (2026-12-12) | Último push | skill-audit | Uso |
|---|---|---|---|---|---|
| `microsoft/playwright` + playwright.dev (Context7) | Apache-2.0 | 102353 | 2026-12-12 | no aplica (docs) | Verificación de API: locators, `expect`, `toHaveScreenshot`, trace, `toMatchAriaSnapshot`, `webServer`, `storageState`, `--repeat-each`, `failOnFlakyTests` |
| `anthropics/skills` (webapp-testing) | Apache-2.0 (LICENSE.txt de la skill; repo sin licencia raíz) | 207174 | 2026-12-04 | REVIEW: SA-EXEC/SA-NET en `scripts/with_server.py` (lanza servidor y sondea puertos locales) | Patrón "inspeccionar antes de actuar", captura de consola; script no copiado |
| `alirezarezvani/claude-skills` (playwright-pro, tdd-guide) | MIT | 31185 | 2026-12-05 | REVIEW: SA-NET/SA-SECRETS en integraciones TestRail/BrowserStack (leen tokens de entorno), hooks bash | Reglas de selectores y anti-flaky; integraciones y hooks descartados |
| `wshobson/agents` (e2e-testing-patterns, javascript-testing-patterns) | MIT | 43473 | 2026-12-12 | REVIEW: solo licencia | Contraste de patrones E2E |
| `lackeyjb/playwright-skill` | MIT | 3363 | 2026-12-01 | REVIEW: `run.js` ejecuta código arbitrario con node; sondeo de puertos locales; hooks Bash sin restricción | Solo contraste; nada copiado |
| `addyosmani/agent-skills` (test-driven-development) | MIT | 124249 | 2026-12-03 | REVIEW: solo licencia | TDD: prueba roja antes de corregir |
| `stryker-mutator/stryker-js` (Context7) | Apache-2.0 | 3501 | 2026-12-09 | no aplica (docs) | `--mutate`, `--incremental`, umbrales |
| `trailofbits/skills` (mutation-testing) | CC-BY-SA-4.0 | 8778 | 2026-12-10 | REVIEW: `rm -rf` de su mktemp en smoke-test (benigno), hooks Bash sin restricción | Solo ideas (equivalentes, priorización); sin texto por share-alike |
| `managedcode/dotnet-skills` (Stryker) | MIT | 533 | 2026-12-11 | REVIEW: solo licencia | Uso de Stryker acotado por archivo (repo con < 50 estrellas en la referencia del filtro, usado solo como contraste) |

## Matriz
| Skill | Antes | Mejor externo | Después | Qué se ganó | Qué se corrigió |
|---|---|---|---|---|---|
| webapp-testing | 15 | anthropics webapp-testing (16) | 20 | Inspeccionar antes de actuar, captura de errores de consola/red, base temporal con `AGILEFORGE_DB_PATH`, salida a archivo, tabla de casos de API (incl. IDOR y CSRF) | Faltaban fuentes, Reglas AgileForge y el aislamiento explícito de la BD del proyecto |
| e2e-playwright-lean | 15 | alirezarezvani playwright-pro (17) | 21 | Config verificada con Context7, proyectos 360/1280, `failOnFlakyTests`, `--repeat-each`, `toMatchAriaSnapshot`, `toHaveScreenshot` acotado con `mask`, ejecución silenciosa | `storageState` sin aviso de `.gitignore`; sin mención de que las capturas base dependen de SO/navegador; `retries: 1` fijo sin `failOnFlakyTests` dejaba pasar pruebas inestables |
| mutation-verifier | 13 | trailofbits mutation-testing (18, solo ideas) | 20 | Quién la ejecuta, protección del trabajo en curso, estados sin cobertura/timeout, catálogo de operadores, Stryker acotado | **Defecto grave:** revertir con `git checkout -- archivo` o `git stash` descarta los cambios sin confirmar de la historia; ahora se usa copia y restauración con comprobación de diff |

Puntuación "después" (Disparo/Accionable/Verificable/Correcta/Segura/Contexto/Encaje/Riesgo): webapp-testing 3/3/3/2/3/2/3/1 · e2e-playwright-lean 3/3/3/3/2/2/3/2 · mutation-verifier 3/3/3/2/3/2/2/2.

## Defectos en agentes (no editados; decisión pendiente)
- `qa-security` tiene `disallowedTools: Edit, Write` y prohíbe modificar archivos, pero lista la skill `mutation-verifier`, que exige editar código. `game-tester` ("nunca cambias código fuente") tiene el mismo conflicto.
- Resolución aplicada en la skill: el **autor** ejecuta las mutaciones antes de `submit_for_review` y adjunta la tabla; QA/tester/game-tester la revisan y piden cambios si falta, o reproducen en una copia desechable fuera del repo.
- Propuesta para decidir: quitar `mutation-verifier` de `qa-security` y `game-tester` y añadir a su checklist "tabla de mutantes presente y razonable", o mantenerla como skill de lectura.
- `tester` no es rol del tablero (sin `claim_task`/`submit_for_review`): las Reglas AgileForge de `webapp-testing` lo reflejan (registra fallos con `create_task`).

## Pruebas
- `tests/skills-quality.test.mjs`: las tres skills pasan los criterios de integración; skill-audit solo SA-LICENSE (REVIEW). Fallo esperado ajeno: "todas las skills auditadas".
- APIs de Playwright, axe y Stryker verificadas con Context7. Infection (PHP) **no** se verificó con Context7: la skill solo lo menciona sin flags.

## Propuestas A/B (no ejecutadas)
1. **mutation-verifier.** Entrada: módulo de permisos con suite débil y 6 mutantes supervivientes sembrados, más cambios sin confirmar en el mismo archivo. Métrica: supervivientes encontrados y matados; archivo final idéntico al inicial (hash). Umbral: B mata ≥ 5/6 y conserva el 100 % de los cambios sin confirmar; A (skill antigua) como base.
2. **e2e-playwright-lean.** Entrada: 5 flujos del tablero. Métrica: tasa de flakiness con `--repeat-each=5` y tokens de salida en el chat. Umbral: 0 fallos intermitentes y < 300 tokens de log por ejecución.
3. **webapp-testing.** Entrada: endpoint nuevo con 2 fallos sembrados (IDOR y falta de 422). Métrica: fallos detectados por las pruebas generadas. Umbral: 2/2 y ninguna prueba contra `data/agileforge.sqlite`.

## Riesgos y descartes
- Hooks con Bash sin restricción (lackeyjb, trailofbits, alirezarezvani) y clientes de red con tokens (TestRail, BrowserStack) descartados.
- `with_server.py` de anthropics no se copia: lanza procesos; en AgileForge el servidor se arranca con `webServer` de Playwright o a mano.
- Capturas visuales: frágiles entre SO; la skill las limita a 1-3 vistas.

## Addenda del tribunal de jueces (2026-12-12)

El juez 1 rebajó `e2e-playwright-lean` de 21 a **18** (inflación de +3) y `mutation-verifier` de 20 a **18** (ejecutaba `node --test` suelto, que en este repo falla al importar y daba mutantes falsamente muertos). Ambas se corrigieron: `webServer` propio en 127.0.0.1:8099 con BD temporal y `reuseExistingServer: false`; mutaciones con `npm test`, `sha256sum` y `trap` de restauración. Veredictos completos en `jueces/`.
