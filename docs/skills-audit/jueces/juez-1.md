# Juez 1 — Familias 1 (diseño UI), 2 (accesibilidad) y 5 (QA)

Fecha: 2026-12-12. Modo solo lectura. Repo: D:\xampp\htdocs\Open-to-code.

## Método
- Re-puntuación propia con la rúbrica B (Disparo/Accionable/Verificable/Correcta/Segura/Contexto/Encaje/Riesgo, 0–3) antes de mirar la nota declarada.
- Requisitos formales: marcador, `## Reglas AgileForge`, `## Fuentes y licencias`, `submit_for_review`, ≤120 líneas, scripts solo `scripts/af-*.mjs`.
- `node bin/skill-audit.mjs plugin/agileforge/skills/<id>` en las 14 skills.
- `node --test tests/skills-quality.test.mjs`: 95/95 en verde.
- Contraste con el repo real: `package.json`, `tests/run.mjs`, `tests/helpers.mjs`, `bin/start.mjs`, `mcp-server/src/tools/write.ts`.

## Requisitos formales (todas cumplen)
| Skill | Líneas | Marcador | Reglas AF | Fuentes | submit_for_review | Scripts | skill-audit |
|---|---|---|---|---|---|---|---|
| impeccable | 78 | familia-1 | sí | sí | sí | ninguno | 3 (solo SA-LICENSE) |
| ui-polish | 64 | familia-1 | sí | sí | sí | ninguno | 3 (SA-LICENSE) |
| design-system | 62 | familia-1 | sí | sí | sí | ninguno | 3 (SA-LICENSE) |
| ui-ux-pro-max | 69 | familia-1 | sí | sí | sí | ninguno | 3 (SA-LICENSE) |
| antislop-ui | 61 | familia-1 | sí | sí | sí | ninguno | 3 (SA-LICENSE) |
| antislop-layoutmobile | 50 | familia-1 | sí | sí | sí | ninguno | 3 (SA-LICENSE) |
| responsive-design | 57 | familia-1 | sí | sí | sí | ninguno | 3 (SA-LICENSE) |
| tailwind-mastery | 64 | familia-1 | sí | sí | sí | ninguno | 3 (SA-LICENSE) |
| accessibility-wcag | 68 | familia-2 | sí | sí | sí | ninguno (2 references) | 3 (SA-LICENSE) |
| wcag-a11y-audit | 72 | familia-2 | sí | sí | sí | ninguno (1 reference) | 3 (SA-LICENSE) |
| a11y-screen-reader | 77 | familia-2 | sí | sí | sí | ninguno (1 reference) | 3 (SA-LICENSE) |
| webapp-testing | 72 | familia-5 | sí | sí | sí | ninguno (1 reference) | 3 (SA-LICENSE) |
| e2e-playwright-lean | 67 | familia-5 | sí | sí | sí | ninguno (1 reference) | 3 (SA-LICENSE) |
| mutation-verifier | 64 | familia-5 | sí | sí | sí | ninguno (1 reference) | 3 (SA-LICENSE) |

`taste-skill` (402 líneas, sin marcador ni secciones) figura en familia-1.md como "auditada aparte": queda fuera de este juicio. No cumple los requisitos formales si se la considera parte de la familia 1.

## Notas (rúbrica B, 0–24)
Orden de ítems: Disparo/Accionable/Verificable/Correcta/Segura/Contexto/Encaje/Riesgo.

| Skill | Declarada | Juez (desglose) | Juez | Δ | Veredicto |
|---|---|---|---|---|---|
| impeccable | 22 | 3/3/2/3/2/3/3/3 | 22 | 0 | APROBADA |
| ui-polish | 22 | 3/3/2/3/2/3/3/3 | 22 | 0 | APROBADA (cambio menor) |
| design-system | 21 | 3/3/2/2/2/3/3/3 | 21 | 0 | CON CAMBIOS |
| ui-ux-pro-max | 21 | 3/3/1/3/2/3/3/3 | 21 | 0 | APROBADA |
| antislop-ui | 21 | 3/3/2/3/2/3/2/3 | 21 | 0 | CON CAMBIOS |
| antislop-layoutmobile | 20 | 3/3/3/2/2/3/3/3 | 22 | −2 | APROBADA (cambio menor) |
| responsive-design | 22 | 3/3/3/3/2/3/2/3 | 22 | 0 | CON CAMBIOS (menor) |
| tailwind-mastery | 22 | 3/3/2/3/2/3/2/2 | 20 | +2 | CON CAMBIOS |
| accessibility-wcag | 21 | 3/3/2/3/2/3/3/3 | 22 | −1 | APROBADA |
| wcag-a11y-audit | 20 | 3/3/2/3/2/3/3/3 | 22 | −2 | APROBADA (cambio menor) |
| a11y-screen-reader | 20 | 3/3/2/3/2/3/3/3 | 22 | −2 | APROBADA |
| webapp-testing | 20 | 3/2/2/2/3/3/2/3 | 20 | 0 | CON CAMBIOS |
| e2e-playwright-lean | 21 | 3/3/2/2/1/3/2/2 | **18** | **+3** | CON CAMBIOS (**inflada**) |
| mutation-verifier | 20 | 3/2/1/2/2/3/3/2 | 18 | +2 | CON CAMBIOS (error grave) |

Inflación > 2 puntos: solo **e2e-playwright-lean** (+3). tailwind-mastery y mutation-verifier quedan en el límite (+2).

Infravaloraciones: las familias 2 y 5 dan Riesgo 1–2 a skills que son solo texto, sin scripts. Según la rúbrica ("Solo texto" = 3), eso solo baja de 3 cuando el texto ordena descargas (`npx` de paquetes no instalados).

## Hallazgos de contenido

### Graves
1. **mutation-verifier: mutantes "muertos" falsos.** En `SKILL.md:31` se ordena `node --test tests/<archivo>.test.mjs`. En este repo, `tests/helpers.mjs` exige `AF_TEST_BASE`/`AF_TEST_TOKEN`, que solo define `tests/run.mjs`. Además, `createHmac('sha256', undefined)` lanza una excepción al importar el módulo. Resultado: cualquier prueba de API ejecutada así falla siempre, y cada mutante se clasifica como "muerto". La métrica "≥ 80 % muertos" queda sin valor. `tests/run.mjs` no admite filtrar archivos.
2. **e2e-playwright-lean: puede escribir en la base real.**
   - `baseURL: 'http://localhost:8000'` no coincide con el puerto del proyecto (`bin/start.mjs` usa 8080).
   - El SKILL recomienda `webServer` con `reuseExistingServer: !process.env.CI`, pero `references/config.md` no incluye el bloque `webServer` ni el `env` con `AGILEFORGE_DB_PATH`.
   - Si hay un servidor del usuario en marcha, Playwright lo reutiliza, y ese servidor está conectado a `data/agileforge.sqlite`.
   - Poner `AGILEFORGE_DB_PATH` en el proceso de pruebas no afecta a un servidor PHP ya lanzado. Esto contradice la regla 2 de la propia skill y la regla 1 de CLAUDE.md.
3. **mutation-verifier: la restauración no se comprueba bien.**
   - `SKILL.md:33` y `references/operadores.md:89` validan con `git diff --stat`. Si la línea mutada ya tenía cambios sin confirmar, la estadística no cambia.
   - Mientras dura una mutación, un `npm start` del mismo árbol sirve código mutado (por ejemplo, sin guarda de permiso).
   - No hay `trap` que restaure el archivo si la ejecución se interrumpe.

### Medios
4. **Descargas de red implícitas.**
   - `tailwind-mastery:54` (`npx tailwindcss`, `npx @tailwindcss/cli`).
   - `e2e-playwright-lean:35,40,53` (`npx playwright`; Playwright no está en `package.json` ni en `node_modules`).
   - `mutation-verifier:35` (`npx stryker`).
   - El proyecto ya tiene `npm run build:css`, que fija `tailwindcss@3.4.17`.
5. **e2e-playwright-lean: sin trace en local.** Con `retries: CI ? 1 : 0` y `trace: 'on-first-retry'` (`SKILL.md:20-21`, `config.md:11,16`), una ejecución local nunca genera trace. Sin embargo, la tabla de la línea 56 lo exige como evidencia.
6. **webapp-testing: no explica el arranque de la API contra una base temporal.** `SKILL.md:19,57` no lo indica, y `node --test <archivo>` falla en las pruebas de API por la misma causa del hallazgo 1. No se mencionan `tests/run.mjs` ni `api()` de `tests/helpers.mjs`.
7. **antislop-ui:56 contradice otras reglas.** "El DOM no crece" choca con `ui-polish:22`, que obliga a entregar los 4 estados con `data-state`, y con el estándar global de estados y etiquetas de accesibilidad.
8. **design-system:48-49: el chequeo de alias no funciona tal como está escrito.** Las dos listas tienen formatos distintos (`var(--x` frente a `  --x:`): toda línea "difiere". Además, no busca tokens en `<style>` de `index.php`/`views`. En `:36`, "cae al valor inicial" es inexacto: la declaración pasa a `unset`, que hereda en propiedades heredables como `color`.
9. **responsive-design:52 apunta a algo que no existe.** Remite a "los breakpoints de `design-system`", pero `design-system` no define breakpoints.

### Menores
10. **Viewports incoherentes entre skills.** impeccable usa 360/1280; ui-polish, 320/375/1280; responsive, 320/375/768/1280; layoutmobile, 320/360/390; tailwind, 375/768/1280. El estándar global es diseñar desde 360.
11. **ui-polish:49 y accessibility-wcag:50 dependen de axe sin plan B.** Exigen `@axe-core/playwright`, que no está instalado (lo reconoce ab-familia-1.md). Falta indicar qué hacer si no está.
12. **wcag-a11y-audit:25-27: el fragmento omite `target-size`.** No avisa de que esa regla (2.5.8) está desactivada por defecto. El aviso solo está en `accessibility-wcag/references/wcag22-nuevos.md:20`.
13. **antislop-layoutmobile:41 sin la excepción "en línea" de 2.5.8.** La comprobación de 44px no exime los enlaces dentro de un párrafo, que la norma excluye.
14. **accessibility-wcag:22 y :31 atribuyen reglas a criterios equivocados.**
    - El contorno de 2px con contraste 3:1 se atribuye al 2.4.7, que solo pide que el foco sea visible. Esa exigencia viene del 2.4.13 (AAA), adoptado por el proyecto.
    - `prefers-reduced-motion` corresponde al 2.3.3 (AAA), no al 2.3.1 ni al 2.2.2.
15. **e2e-playwright-lean:35: en éxito no imprime nada.** El texto pide llevar al chat la línea `N passed`, pero el comando solo muestra salida cuando falla.

### Comprobado correcto
- **Criterios y niveles WCAG 2.2:** 2.4.11 AA, 2.4.13 AAA, 2.5.7 AA, 2.5.8 AA (24px), 3.2.6 A, 3.3.7 A, 3.3.8 AA, y 4.1.1 retirado.
- **Técnicas y fallos citados:** C43, F108 y F110.
- **Umbrales:** texto grande 24px / 18.66px en negrita; reflow a 320px equivale a 1280px al 400 %.
- **Comandos de NVDA y VoiceOver:** correctos.
- **Escala de Nielsen y tiempos de respuesta:** severidad 0–4; 0,1 s / 1 s / 10 s.
- **Tailwind v4:** `@theme`, `@custom-variant dark`, `@source`, `@utility` y `@plugin`.
- **Playwright:** `toHaveScreenshot` desactiva las animaciones y oculta el cursor por defecto. `AxeBuilder.options()` sustituye a `withTags()`.
- **Atribución:** la CC BY 4.0 de unslop (Damir Sokolovsky) aparece con nota de cambios. trailofbits (CC-BY-SA) se usa solo como ideas.
- **Seguridad:** ninguna instrucción usa git destructivo. mutation-verifier prohíbe expresamente `git checkout --` y `git stash`. El único borrado (`fs.rmSync` en `webapp-testing/references/casos.md:31`) se limita a su propio `mkdtemp`.

## Recomendaciones (archivo:línea → cambio exacto)
Rutas relativas a `plugin/agileforge/skills/`.

1. **mutation-verifier/SKILL.md:31.** Sustituir por: "Ejecuta las pruebas con el runner del proyecto (`npm test > "$TMP/mut.log" 2>&1`). No lances `node --test tests/api.test.mjs` suelto: sin `tests/run.mjs` no existen `AF_TEST_BASE`/`AF_TEST_TOKEN`, la importación falla y todos los mutantes parecen muertos. Antes de mutar, confirma que el mismo comando pasa en verde. Cuenta como muerto solo un fallo de aserción, no un error de carga."
2. **mutation-verifier/SKILL.md:33 y references/operadores.md:89.** Cambiar `git diff --stat` por un hash: `sha256sum archivo > "$TMP/antes.sha"` antes de mutar y `sha256sum -c "$TMP/antes.sha"` después. Añadir en `operadores.md`, tras la línea 86: `trap 'cp "$TMP/Repository.php.bak" api/Repository.php' EXIT`.
3. **mutation-verifier/SKILL.md:30.** Añadir: "No mutes mientras `npm start` sirve este mismo árbol (puerto 8080): expondrías código sin guardas."
4. **mutation-verifier/SKILL.md:35.** Añadir: "solo si `@stryker-mutator/core` ya está en `devDependencies`; si no, acuérdalo en la historia (`npx` lo descargaría)."
5. **e2e-playwright-lean/references/config.md:15.** Usar `baseURL: 'http://127.0.0.1:8099'` y añadir antes de `projects` este bloque: `webServer: { command: 'php -S 127.0.0.1:8099 -t . router.php', url: 'http://127.0.0.1:8099', reuseExistingServer: false, env: { AGILEFORGE_DB_PATH: process.env.AGILEFORGE_DB_PATH } }`. Añadir una nota: "lanza Playwright con `AGILEFORGE_DB_PATH` apuntando a la carpeta temporal; nunca reutilices el servidor de `npm start`."
6. **e2e-playwright-lean/SKILL.md:23.** Cambiar a "`webServer` propio en un puerto distinto de 8080, con `reuseExistingServer: false` y `env.AGILEFORGE_DB_PATH` temporal".
7. **e2e-playwright-lean/SKILL.md:20 y config.md:16.** Usar `trace: process.env.CI ? 'on-first-retry' : 'retain-on-failure'`.
8. **e2e-playwright-lean/SKILL.md:35.** Sustituir el comando por `npx --no-install playwright test --reporter=line > "$TMP/e2e.log" 2>&1 && tail -n 1 "$TMP/e2e.log" || tail -n 30 "$TMP/e2e.log"`. Hacer lo mismo con `--no-install` en las líneas 40 y 53.
9. **webapp-testing/SKILL.md:19 y :57.** Añadir: "En este repo, las pruebas de API se ejecutan con `npm test` (`tests/run.mjs` levanta `php -S` en un puerto libre con `AGILEFORGE_DB_PATH` temporal) y usan `api()`/`newTask()` de `tests/helpers.mjs`. `node --test <archivo>` solo sirve para archivos que no importan `helpers.mjs`."
10. **tailwind-mastery/SKILL.md:54.** Añadir delante: "En AgileForge (v3 con `tailwind.config.js`): `npm run build:css`". Mantener los comandos `npx` solo para otros proyectos, con la nota "descarga de red".
11. **antislop-ui/SKILL.md:56.** Sustituir por: "El DOM no crece, salvo los nodos de los 4 estados (`data-state`) y los de accesibilidad (etiquetas, regiones vivas)."
12. **design-system/SKILL.md:49.** Sustituir por: `comm -23 <(grep -rhoE "var\(--[A-Za-z0-9_-]+" assets views index.php | sed 's/^var(//' | sort -u) <(grep -rhoE "\-\-[A-Za-z0-9_-]+[[:space:]]*:" assets/css views index.php | sed 's/[[:space:]]*:$//' | sort -u)` (salida vacía = OK).
13. **design-system/SKILL.md:36.** Sustituir "cae al valor inicial" por "deja la propiedad en `unset` (heredada o inicial) sin aviso".
14. **design-system/SKILL.md:28.** Añadir: "Breakpoints 640/768/1024/1280 (los de Tailwind por defecto)." Así la remisión de `responsive-design:52` deja de apuntar a algo inexistente.
15. **Viewports de evidencia.** Unificar a "320, 360, 768 y 1280px" en `impeccable:66`, `ui-polish:53`, `responsive-design:43`, `tailwind-mastery:53` y `antislop-layoutmobile:38,46`.
16. **ui-polish/SKILL.md:49 y accessibility-wcag/SKILL.md:50.** Añadir: "Si `@axe-core/playwright` no está instalado, no lo instales sin acordarlo: usa la extensión axe DevTools o marca la puerta como 'no verificado'."
17. **wcag-a11y-audit/SKILL.md:28.** Añadir debajo: "`target-size` (2.5.8) está desactivada por defecto: actívala como indica `accessibility-wcag/references/wcag22-nuevos.md` o mídela a mano."
18. **antislop-layoutmobile/SKILL.md:41.** Añadir: "excepto enlaces dentro de un párrafo (excepción 'en línea' de 2.5.8)".
19. **accessibility-wcag/SKILL.md:22.** Cambiar "(2.4.7)" por "(2.4.7; grosor y contraste adoptados de 2.4.13 AAA)". En `:31`, añadir "2.3.3 (AAA)" junto a `prefers-reduced-motion`.
20. **docs/skills-audit/familia-5.md (fila e2e-playwright-lean).** Corregir la nota a 18 hasta aplicar las recomendaciones 5–8. Revisar el criterio de Riesgo (1–2) en familias 2 y 5: si no hay scripts ni `npx`, corresponde 3.
