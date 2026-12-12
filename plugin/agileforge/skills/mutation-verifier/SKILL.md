---
name: mutation-verifier
description: Úsala cuando quieras comprobar que tus pruebas realmente detectan errores en lógica crítica (permisos, gobernanza, cálculos, transiciones), introduciendo mutaciones pequeñas y temporales y revirtiéndolas sin perder el trabajo en curso.
title: "Verificación por mutación"
category: quality
level: Principal
status: active
tags: ["AgileForge","quality"]
---
<!-- af-audit: familia-5 -->

# Verificación por mutación

## Cuándo usarla
Después de que las pruebas pasen, en lógica de alto riesgo: permisos, quién puede aprobar, cálculos, validaciones, transiciones de estado. Una prueba verde no demuestra que sirva.

**Quién la ejecuta**: el autor de la historia, antes de `submit_for_review`. Los roles que no editan código (`qa-security`, `tester`, `game-tester`) revisan la tabla y piden cambios si falta o es pobre; si quieren reproducir, lo hacen en una copia desechable fuera del repositorio.

## Idea
Cambias el código de forma pequeña y deliberada (un mutante). Si las pruebas siguen pasando, el mutante sobrevive: falta una prueba o sobra el código.

## Pasos
1. **Alcance pequeño**: las líneas del diff de la historia en 1-3 archivos críticos (`git diff --name-only main...HEAD` y el diff sin confirmar).
2. **Lista 5-10 mutaciones** (catálogo en `references/operadores.md`):
   - Invertir condiciones (`===` ↔ `!==`, `>` ↔ `>=`).
   - `&&` ↔ `||`.
   - Quitar una guarda, un `return` temprano o una comprobación de permiso.
   - Cambiar una constante o un código HTTP (403 → 200).
   - Eliminar una llamada con efecto (guardar, liberar lock, registrar auditoría).
3. **Protege el trabajo en curso** (y no mutes mientras `npm start` sirve este árbol): copia el archivo a la carpeta temporal antes de mutarlo y anota su `sha256sum`; usa `trap 'cp "$BACKUP" "$ARCHIVO"' EXIT` para restaurar aunque el proceso se corte. No uses `git checkout -- archivo` ni `git stash` si el archivo tiene cambios sin confirmar: borrarías el trabajo de la historia.
4. **Aplica una mutación cada vez** y ejecuta las pruebas con el lanzador del proyecto (en AgileForge `npm test`, que fija `AF_TEST_*` y una BD temporal; `node --test` suelto falla al importar `helpers.mjs`), con la salida a archivo. Antes de mutar, comprueba que el mismo comando pasa en verde.
5. **Clasifica**: muerto (falló una aserción; un error de importación o de entorno invalida la corrida), superviviente, equivalente (no cambia el comportamiento observable; justifícalo), sin cobertura (ninguna prueba ejecuta la línea), timeout (cuenta como muerto si el bucle infinito es la consecuencia).
6. **Restaura** desde la copia y confirma que el archivo es idéntico al de antes (el `sha256sum` coincide con el anotado; `git diff --stat` no basta).
7. **Por cada superviviente** escribe la prueba que lo mata: falla con la mutación y pasa sin ella.
8. **Herramienta opcional** con alcance limitado: StrykerJS, solo si ya está en `devDependencies`: `npx --no-install stryker run --mutate <archivo>` (con `--incremental` para repetir); en PHP, Infection con filtro por archivo. Nunca sobre todo el repo.

## Anti-patrones
- Dejar una mutación sin revertir o revertir con un comando que descarta el trabajo de la historia.
- Mutar código sin pruebas y concluir "todo bien".
- Marcar como "equivalente" un superviviente incómodo sin razonarlo.
- Perseguir 100 % en código trivial (getters, logs).
- Ejecutar toda la suite en cada mutante.
- Mutar en la rama de otro o en archivos con lease de otro rol.

## Cómo verificar
Tabla en `submit_for_review`:

| Mutación | archivo:línea | Resultado | Prueba que lo mata |
|---|---|---|---|
| `>=` → `>` en límite de WIP | api/x.php:42 | superviviente → muerto | `rechaza al llegar al límite` |

Meta: ≥ 80 % muertos en el alcance, supervivientes en permisos y gobernanza a 0, y el diff final igual al de antes de mutar.

## Reglas AgileForge
1. Ejecuta las pruebas con `AGILEFORGE_DB_PATH` temporal; nunca contra `data/agileforge.sqlite`.
2. Solo muta archivos que tienes reservados (`reserve_files`) en tu historia.
3. Ningún mutante llega a un commit: `npm test` en verde y diff limpio antes de entregar.
4. La tabla de mutantes va en el `summary` o `tests_run` de `submit_for_review`; QA la evalúa en `review_task`.

## Fuentes y licencias
- Conceptos de mutantes, `--mutate`, `--incremental` y umbrales de `stryker-mutator/stryker-js` (Apache-2.0), verificados con Context7.
- Clasificación de equivalentes y priorización por riesgo inspiradas en `trailofbits/skills` mutation-testing (CC-BY-SA-4.0): solo ideas, sin texto copiado, por ser licencia share-alike.
- Uso de Stryker limitado por archivo contrastado con `managedcode/dotnet-skills` (MIT) y TDD con `addyosmani/agent-skills` (MIT).
- Texto redactado de nuevo en español.
