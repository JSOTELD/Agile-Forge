# Catálogo de comentarios de relleno: ejemplos

Ejemplos de antes/después para la skill `antislop-code`. En todos, el código no cambia.

## Narración de la línea siguiente
```php
// Obtenemos la tarea por su id
$tarea = $repo->buscar($id);
```
Después: se borra el comentario. El nombre del método ya lo dice.

## Eco de la firma
```ts
/**
 * Crea una tarea.
 * @param titulo - el título
 * @returns la tarea
 */
export function crearTarea(titulo: string): Tarea {
```
Después: se borra el bloque, o se deja solo lo que el tipo no dice:
```ts
/** Lanza ConflictError si ya existe una tarea abierta con el mismo título en el sprint. */
```

## Narración del proceso
```php
// Paso 1: validar
// Ahora vamos a guardar en la base de datos
```
Después: se borran. Si el orden importa por una razón, se deja esa razón.

## Separadores y marcadores de cierre
```ts
// ===================== HELPERS =====================
} // end if
```
Después: se borran. Si un archivo necesita secciones, probablemente necesita dividirse (eso es `clean-code`).

## TODO vago
```php
// TODO: optimizar esto
```
Después: `// TODO(US-318): paginar cuando el sprint supere 500 tareas` o se borra.

## Porqués que se conservan
```php
// SQLite no admite FOR UPDATE: la exclusión la garantiza el lease de claim_task.
// ADR-005: el alias graphify apunta a dependency-mapping.
// No mover fuera de la transacción: el contador y la fila deben quedar consistentes.
```

## Fuera de alcance (no tocar)
- Licencias y cabeceras SPDX.
- Directivas de herramientas: `// @ts-expect-error`, `// eslint-disable-next-line`, `/** @phpstan-ignore */`, atributos PHP `#[...]`.
- Docblocks que generan documentación pública o tipos para el editor en JS sin TypeScript.
