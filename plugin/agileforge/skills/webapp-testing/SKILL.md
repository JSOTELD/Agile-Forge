---
name: webapp-testing
description: Úsala cuando necesites probar una aplicación web (PHP + JS) de forma pragmática: decidir qué probar y con qué nivel de la pirámide, aislar datos, inspeccionar la app en marcha y entregar evidencia reproducible.
title: "Pruebas de aplicaciones web"
category: quality
level: Principal
status: active
tags: ["AgileForge","quality"]
---
<!-- af-audit: familia-5 -->

# Pruebas de aplicaciones web

## Cuándo usarla
En cualquier historia que cambie comportamiento: endpoints PHP, lógica JS o flujos de UI. Para E2E concretos usa `e2e-playwright-lean`; para medir si las pruebas detectan fallos, `mutation-verifier`.

## Estrategia (pirámide)
1. **Unitarias** (muchas, rápidas): lógica pura en módulos ES (`node --test`) y funciones PHP. Casos: feliz, límites (vacío, null, máximo), error.
2. **Integración de API**: llama al endpoint real con `fetch` o `curl` contra una base SQLite temporal (en AgileForge: `npm test` lanza `tests/run.mjs`, que crea la BD temporal; usa `api()` de `tests/helpers.mjs`); valida código HTTP, JSON y efecto en BD. Cubre 401/403/404/409/422 y el acceso a recursos de otro usuario (IDOR).
3. **E2E** (pocas): solo flujos críticos, ver `e2e-playwright-lean`.
4. **Exploratorio** breve: móvil (360px), teclado y estados vacío/error/carga.

## Inspeccionar antes de actuar
Cuando pruebes una UI que no conoces (con Playwright o el MCP de navegador):
1. Carga la página y espera a un elemento concreto (`await expect(page.getByRole('heading', { name: 'Tablero' })).toBeVisible()`), no a tiempos fijos.
2. Toma una instantánea (árbol de accesibilidad o captura) y elige selectores por rol y nombre a partir de lo que ves.
3. Actúa y vuelve a comprobar el resultado visible.
4. Captura errores de consola y respuestas 4xx/5xx durante la prueba:
   ```js
   const errores = [];
   page.on('console', m => m.type() === 'error' && errores.push(m.text()));
   page.on('response', r => r.status() >= 400 && errores.push(`${r.status()} ${r.url()}`));
   ```
   Termina con `expect(errores).toEqual([])` o justifica cada excepción.

## Reglas
- Una prueba, una razón para fallar; nombre que describe el comportamiento ("rechaza token de solo lectura en escritura").
- Aislamiento: datos propios por prueba, sin depender del orden.
- **Base de datos**: siempre temporal con `AGILEFORGE_DB_PATH` apuntando a la carpeta temporal del sistema; nunca `data/agileforge.sqlite`.
- Reloj, azar y red externa simulados; la API propia va real.
- Escribe primero la prueba que reproduce el bug; debe fallar antes de la corrección.
- Prueba reglas de negocio y permisos, no detalles de implementación.
- Sin `sleep`: espera condiciones.
- Cobertura como pista, no como meta: ≥ 80 % en lógica nueva.
- Salidas largas a archivo (`npm test > "$TMP/test.log" 2>&1`) y al chat solo el resumen o la cola del log.

Plantillas de casos por nivel: `references/casos.md`.

## Anti-patrones
- Pruebas que siempre pasan (sin aserciones).
- Mocks de todo, incluido lo que se quiere probar.
- Selectores por clase CSS o XPath; usa roles/etiquetas.
- `skip` sin motivo ni tarea asociada.
- Probar contra la base real "solo esta vez".

## Cómo verificar
- Comando ejecutado y resumen (`N passed, 0 failed`): `npm test` (en AgileForge `node --test` suelto falla sin `AF_TEST_*`), `D:\xampp\php\php.exe -l <archivo>`.
- Lista de casos nuevos con su motivo.
- Para un bug: prueba fallando antes y pasando después.
- Errores de consola/red: lista vacía o justificada.

## Reglas AgileForge
1. `npm test` en verde antes de entregar; adjunta comando y resultado en `tests_run` de `submit_for_review`.
2. Ninguna prueba ni script toca `data/agileforge.sqlite`: usa `AGILEFORGE_DB_PATH` temporal.
3. El rol `tester` no toma historias: registra cada fallo con `create_task` y evidencia reproducible.
4. Escribe pruebas solo en la carpeta de pruebas; no cambies código de la app para "hacer pasar" una prueba sin historia.

## Fuentes y licencias
- Patrón "inspeccionar antes de actuar" y captura de consola adaptados de `anthropics/skills` webapp-testing (Apache-2.0, LICENSE.txt de la skill); no se copió `with_server.py`.
- Pirámide y TDD contrastados con `addyosmani/agent-skills` test-driven-development (MIT) y `wshobson/agents` javascript-testing-patterns (MIT).
- APIs de Playwright (`page.on('console')`, `toBeVisible`) de `microsoft/playwright` (Apache-2.0), verificadas con Context7.
- Texto redactado de nuevo en español.
