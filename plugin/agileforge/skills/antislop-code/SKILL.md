---
name: antislop-code
title: "Higiene de comentarios (anti-slop)"
description: "Úsala cuando revises o limpies comentarios en PHP, TypeScript o JS generados con IA: quita el relleno (narración, ecos de la firma, separadores, TODO vagos) y conserva los que explican el porqué, sin tocar el código."
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering","comentarios"]
---
<!-- af-audit: familia-4 -->

# Higiene de comentarios (anti-slop)

Complemento de `clean-code`: aquella skill limpia el código; esta solo limpia **comentarios**. Si algo del código está mal, anótalo para `clean-code` y sigue.

## Cuándo usarla
- Antes de `submit_for_review` en un diff con muchas líneas de comentario nuevas.
- Cuando un archivo "huele a IA": cada línea narrada, banners, emojis, docblocks que repiten tipos.
- Al revisar el trabajo de otro agente que comentó en exceso.

## Límite duro de alcance
1. **Nunca cambies código ejecutable**: ni nombres, ni orden, ni formato, ni imports. El diff resultante solo puede tener líneas de comentario borradas o reescritas.
2. No toques licencias, cabeceras legales, directivas (`@phpstan-ignore`, `// eslint-disable-next-line`, `@ts-expect-error`, `#[...]`), ni comentarios que generan documentación pública consumida por herramientas.
3. Trabaja solo sobre los archivos del diff de la historia, no sobre el repo entero.

## Qué quitar (señal → acción)
| Señal | Acción |
|---|---|
| Narra lo que hace la línea siguiente (`// incrementa el contador`) | Borrar |
| Repite la firma o los tipos (`@param string $id el id`) | Borrar la línea; conservar solo lo que añada contrato |
| Separadores decorativos (`// ======`, `/* --- HELPERS --- */`) | Borrar |
| Narración del proceso de trabajo (`// Ahora añadimos...`, `// Paso 3:`) | Borrar |
| Marcadores de cierre (`} // fin del if`, `// end foreach`) | Borrar |
| Etiquetas vacías (`// Variables`, `// Lógica`) | Borrar |
| `TODO` sin dueño ni condición (`// TODO: mejorar`) | Reescribir con dueño/ID o borrar |
| Emojis o tono entusiasta (`// ✨ magia`) | Reescribir sobrio o borrar |
| Explicación de tres líneas para algo obvio | Reducir a una frase con el porqué |
| Código comentado | Borrar (vive en git) |

Detalle con ejemplos PHP/TS: `references/catalogo-comentarios.md`.

## Qué conservar (no es una prohibición de comentar)
- El **porqué**: decisión no obvia, trampa conocida, límite de un proveedor, bug que se esquiva.
- Invariantes y precondiciones que el tipo no expresa (`// $orden ya viene validado por TaskPolicy`).
- Referencias a ADR, historia o incidencia (`// ADR-003`, `// US-214`).
- Advertencias de seguridad o concurrencia (`// no mover fuera de la transacción`).
- Docblocks de API pública que leen otras personas o herramientas.

Si dudas, conserva. Borrar un porqué cuesta más que dejar una línea de sobra.

## Pasos
1. `git diff --unified=0 -- <archivos>` y localiza solo líneas de comentario añadidas.
2. Clasifica cada una con la tabla: borrar, reescribir o conservar.
3. Aplica cambios con reemplazos puntuales; no reescribas el archivo.
4. Reescribe un TODO como `// TODO(US-123): <condición concreta>` o elimínalo.
5. Comprueba que no cambió nada ejecutable (ver abajo).

## Cómo verificar
- `git diff -U0 | grep -E '^[+-]' | grep -vE '^(\+\+\+|---)' | grep -vE '^[+-]\s*(//|#|/?\*|\*/)'` debe salir vacío salvo líneas en blanco: el diff solo toca comentarios.
- Los atributos PHP `#[...]` son código, no comentarios: `git diff -U0 | grep -E '^[+-]\s*#\['` debe salir vacío.
- `php -l` en cada `.php` tocado y `tsc --noEmit` o el linter en los `.ts`.
- Cuenta antes/después: `grep -cE '^\s*(//|#|\*)' <archivo>`.

## Reglas AgileForge
1. Un diff de esta skill que toque código ejecutable se rechaza: sepáralo en otra historia o entrégalo vía `clean-code`.
2. Informa: comentarios quitados, reescritos y conservados (con uno o dos ejemplos de cada).
3. Adjunta la salida del filtro de verificación y de `php -l` / `tsc` en `submit_for_review`.

## Fuentes y licencias
- Catálogo de señales y la lista de "qué conservar" adaptados de `miqdadbadjuber/anti-slop` (MIT).
- Idea de limitar el alcance a comentarios y de puntuar antes/después inspirada en `heydamir/unslop` (CC BY 4.0, Damir Sokolovsky); no se copia ningún script.
- Texto redactado de nuevo en español.
