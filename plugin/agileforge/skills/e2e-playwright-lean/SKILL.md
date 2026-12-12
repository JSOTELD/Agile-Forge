---
name: e2e-playwright-lean
description: Úsala cuando debas automatizar con Playwright los flujos críticos de la web con pocas pruebas, estables y rápidas, y entregar evidencia (360px y 1280px, trace) sin llenar el contexto con logs.
title: "E2E Playwright ligero"
category: quality
level: Principal
status: active
tags: ["AgileForge","quality"]
---
<!-- af-audit: familia-5 -->

# E2E Playwright ligero

## Cuándo usarla
Para proteger flujos de valor: entrar, crear/mover/revisar una historia, aprobar como humano. No para cada detalle visual (eso va en unitarias, API o revisión manual).

## Pasos
1. **Alcance**: 3-8 pruebas por producto, cada una un recorrido de usuario completo.
2. **Configuración** (`playwright.config.js`, ejemplo completo en `references/config.md`):
   - `use.baseURL: 'http://127.0.0.1:8099'` con `webServer` propio (`reuseExistingServer: false`, `env.AGILEFORGE_DB_PATH` temporal), `trace: CI ? 'on-first-retry' : 'retain-on-failure'`, `screenshot: 'only-on-failure'`.
   - `retries: process.env.CI ? 1 : 0`; `failOnFlakyTests: !!process.env.CI` para que un reintento que pasa no oculte inestabilidad.
   - Proyectos: escritorio 1280px (`devices['Desktop Chrome']`) y móvil 360px (`viewport: { width: 360, height: 800 }` o `devices['Pixel 7']`).
   - `webServer` propio en un puerto distinto de 8080, con `reuseExistingServer: false` y `env.AGILEFORGE_DB_PATH` temporal; nunca reutilices el servidor de `npm start`.
3. **Datos**: BD SQLite desechable vía `AGILEFORGE_DB_PATH` y semilla conocida; nunca datos reales.
4. **Selectores**: `getByRole` con `name`, `getByLabel`, `getByText`; `getByTestId` solo sin alternativa semántica. Sin XPath ni clases CSS.
5. **Esperas**: aserciones web-first con auto-espera (`await expect(locator).toBeVisible()`, `toHaveText`, `toHaveURL`); prohibido `page.waitForTimeout`.
6. **Autenticación**: proyecto `setup` que inicia sesión y guarda `storageState`; los demás proyectos lo declaran en `dependencies`. El archivo de estado va en `.gitignore` (contiene la sesión).
7. **Red**: intercepta solo terceros con `page.route`; la API propia va real.
8. **Accesibilidad**: `@axe-core/playwright` en las pantallas principales (ver `wcag-a11y-audit`) y `toMatchAriaSnapshot` para fijar la estructura de componentes clave.
9. **Visual con moderación**: `toHaveScreenshot` solo en 1-3 vistas estables; `mask` para fechas o avatares, `maxDiffPixelRatio` pequeño. Las capturas base dependen del SO y navegador: genéralas en el mismo entorno que el CI.
10. **Velocidad**: `fullyParallel: true`; suite completa < 2 min.

## Ejecución silenciosa
```bash
npx --no-install playwright test --reporter=line > "$TMP/e2e.log" 2>&1 && tail -n 1 "$TMP/e2e.log" || tail -n 30 "$TMP/e2e.log"
```
Al chat solo la última línea (`N passed`) o la cola del fallo. Para investigar: `npx playwright show-trace <ruta>/trace.zip`.

## Inestabilidad
- `npx --no-install playwright test <archivo> --repeat-each=3` antes de entregar una prueba nueva.
- Si falla de forma intermitente: abre el trace, busca esperas implícitas o datos compartidos; no subas `retries` para taparlo.

## Anti-patrones
- Pruebas dependientes entre sí o del orden.
- Capturas pixel-perfect de todo.
- Reintentos para tapar pruebas inestables.
- Lógica condicional dentro de la prueba.
- `storageState` o capturas con datos reales subidos al repo.

## Cómo verificar
| Evidencia | Cómo |
|---|---|
| Suite verde | `npx --no-install playwright test --reporter=line` → `N passed` |
| Estabilidad | `--repeat-each=3` sin fallos en pruebas nuevas |
| Viewports | proyectos 360px y 1280px ejecutados |
| Fallo | trace (`retain-on-failure` en local, `on-first-retry` en CI) adjunto o ruta |

## Reglas AgileForge
1. Adjunta en `submit_for_review` el comando, el resumen `N passed`, los viewports y, si hubo fallo, la ruta del trace.
2. Nunca ejecutes E2E contra `data/agileforge.sqlite`; usa `AGILEFORGE_DB_PATH` temporal.
3. Logs y reportes a archivo en la carpeta temporal; al chat solo el resumen.
4. No instales navegadores ni dependencias nuevas sin acordarlo en la historia.

## Fuentes y licencias
- `microsoft/playwright` y playwright.dev (Apache-2.0): `trace`, `toHaveScreenshot` (`animations` desactivadas por defecto, `mask`, `maxDiffPixelRatio`), `toMatchAriaSnapshot`, `webServer`, `storageState`, `--repeat-each`, `failOnFlakyTests`; verificado con Context7.
- Reglas de selectores y anti-flaky contrastadas con `alirezarezvani/claude-skills` playwright-pro (MIT), `wshobson/agents` e2e-testing-patterns (MIT) y `lackeyjb/playwright-skill` (MIT); no se copió ningún script ni hook.
- Texto redactado de nuevo en español.
