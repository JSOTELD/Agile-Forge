---
name: clean-code
description: Úsala cuando escribas o revises código PHP o TypeScript y quieras que sea legible, pequeño y sin relleno típico de código generado por IA, o cuando simplifiques código que ya funciona sin cambiar su comportamiento.
title: "Código limpio y sin relleno"
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering"]
---
<!-- af-audit: familia-4 -->

# Código limpio y sin relleno

## Cuándo usarla
- En toda implementación y en cada revisión antes de `submit_for_review`.
- Al simplificar código que funciona pero cuesta leer (anidamiento, funciones largas, nombres vagos).
- La limpieza detallada de **comentarios** está en `antislop-code`; esta skill cubre el código.

## Antes de tocar nada (valla de Chesterton)
1. Entiende por qué existe el código: quién lo llama, qué casos borde cubre, qué pruebas lo fijan (`git log -L` o `git blame` del rango).
2. Si no sabes responder eso, lee más; no simplifiques a ciegas.
3. Limita el alcance a lo que cambió en la historia. Nada de refactors de paso en archivos ajenos.

## Pasos
1. Nombres que dicen la intención (`reservarHistoria`, no `procesar`); sin abreviaturas crípticas (`cfg`, `usr`), salvo las universales (`id`, `url`).
2. Funciones pequeñas con una sola tarea (idealmente < 30 líneas), ≤ 3 parámetros (si no, un objeto); sin banderas booleanas posicionales (`hacer(true, false)`).
3. Retorno temprano en vez de `if` anidados; más de 3 niveles es señal de extraer una guarda o un predicado con nombre.
4. Ternarios encadenados → `match` (PHP) o `if` secuenciales / tabla de búsqueda (TS).
5. Tipos y contratos: `declare(strict_types=1)` y tipos de parámetros y retorno en PHP; `strict` en TypeScript, sin `any`.
6. Errores explícitos: excepción con mensaje accionable; nada de `catch` vacío ni `false` ambiguo.
7. Cierra recursos: statements PDO liberados antes de llamadas largas; transacciones cortas.
8. DRY con criterio: extrae a la tercera repetición real, no antes.
9. Elimina el relleno de IA:
   - `try/catch` defensivos que no manejan nada;
   - capas, interfaces o parámetros "por si acaso";
   - código muerto, `console.log`/`var_dump` olvidados;
   - validaciones imposibles de alcanzar;
   - README o docs no pedidos.
10. Comentarios solo para el porqué; para el resto, `antislop-code`.

## Trampas de la sobre-simplificación
- Borrar un helper que daba nombre a un concepto: el llamador queda más oscuro.
- Fusionar dos funciones simples en una compleja.
- Quitar una abstracción que existe por testeo o por un segundo adaptador real.
- Medir éxito por líneas borradas: la meta es que se entienda antes, no que sea más corto.
- Una versión "más limpia" que es más lenta en una ruta caliente medida.

## Anti-patrones
- Reescribir un archivo entero para cambiar tres líneas.
- Clases con estado global; funciones de 200 líneas; números mágicos sin constante.
- Cambiar el comportamiento (orden de efectos, errores lanzados) "de paso" al limpiar.

## Cómo verificar
- Las pruebas existentes pasan **sin modificarlas**; si una prueba tuvo que cambiar, no fue una simplificación.
- `php -l` / `tsc --noEmit` / linter del proyecto en verde.
- `git diff --stat` muestra solo archivos esperados.
- `git diff --name-only | xargs grep -nE "var_dump|console\.log|catch *\(.*\) *\{ *\}"` sin hallazgos nuevos.

## Reglas AgileForge
1. Respeta las convenciones del proyecto (CLAUDE.md, código vecino) por encima de preferencias externas.
2. Refactor y cambio de comportamiento van en commits o historias distintas.
3. Pega los resultados recortados de pruebas, linter y `grep` en `submit_for_review`.

## Fuentes y licencias
- Valla de Chesterton, "preservar el comportamiento" y trampas de la sobre-simplificación adaptadas de `addyosmani/agent-skills` code-simplification (MIT).
- Base AgileForge previa conservada (PHP 8.2, PDO, relleno de IA).
- Texto redactado de nuevo en español.
