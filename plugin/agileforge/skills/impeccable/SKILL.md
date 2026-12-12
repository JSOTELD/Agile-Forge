---
name: impeccable
title: "Impeccable: diseño y pulido de producción"
description: "Úsala al diseñar, rediseñar, criticar o pulir una interfaz (página, dashboard, componente, formulario, estado vacío) cuando el resultado deba verse diseñado y no generado: plan previo, lista de rechazos, verificación medible y microinteracciones sin saltos (CLS 0)."
category: design
level: Principal
status: active
tags: ["AgileForge","design","ui","polish"]
---
<!-- af-audit: familia-1 -->

# Impeccable: diseño y pulido de producción

## Cuándo usarla
- Vista nueva o rediseño con requisito de "acabado de producción".
- Crítica de una UI existente ("se ve genérica", "se ve IA").
- Después de `design-system` (tokens) y antes de `ui-polish` (QA final).

## 1. Decide el modo antes de dibujar
| Modo | Objetivo | Rasgo dominante |
|---|---|---|
| Persuadir | Landing, marketing | Una idea fuerte, ritmo, CTA claro |
| Operar | Dashboard, CRUD, Kanban | Densidad legible, estados, atajos |
| Leer | Docs, informes | Medida 65–75ch, jerarquía tipográfica |
| Experiencia | Juego, portafolio | Identidad y movimiento con propósito |

**El brief manda:** si el cliente pide algo concreto, se cumple aunque contradiga una preferencia de estilo. **Refinar preserva:** al pulir una pantalla que ya funciona, no cambies su identidad; corrige, no reinventes.

## 2. Plan antes de código (obligatorio)
Escribe en la tarea, antes de tocar CSS:
1. Paleta de 4–6 colores en hex con su rol (fondo, superficie, texto, acento, estado).
2. Roles tipográficos: display, título, cuerpo, mono/números, con tamaños de la escala 12/14/16/20/24/32.
3. Wireframe ASCII de la pantalla a 360px y a 1280px.
4. Autorrevisión: "¿qué parte de esto es el valor por defecto de cualquier IA?". Cambia al menos esa parte.

## 3. Rechaza por defecto
Salvo que el brief lo pida:
- Tarjetas dentro de tarjetas.
- Plantilla "hero con métrica gigante" sin dato real.
- Eyebrow o kicker en mayúsculas encima de cada título.
- Numeración 01/02/03 si el contenido no es una secuencia.
- Texto con degradado.
- Borde lateral de color sobre una caja redondeada.
- Emoji o símbolos unicode como iconos.
- Vidrio esmerilado decorativo.
- Tres tarjetas idénticas con icono en círculo.

## 4. Texto de interfaz
- Un CTA nombra su acción: "Crear historia", no "Enviar" ni "Empezar".
- La confirmación usa el participio del mismo verbo: Publicar → "Publicada".
- Errores: qué pasó y cómo seguir, sin culpar.
- Sin relleno promocional ("la plataforma del futuro").

## 5. Microinteracciones
- 150–200ms `ease-out` en hover, foco y estado; 300ms máximo en paneles.
- Anima solo `opacity` y `transform`; nunca `width`, `height`, `top` ni `left`.
- `@media (prefers-reduced-motion: reduce)` desactiva lo no esencial.
- Carga sin saltos: esqueleto con las dimensiones finales (CLS 0).

## 6. Verificación (no es opcional)
- Contraste ≥ 4.5:1 en texto normal y ≥ 3:1 en texto grande y controles.
- Cuerpo con medida de 65–75 caracteres.
- Más espacio encima de un título que debajo (agrupa con su contenido).
- Los 4 estados presentes: carga, vacío, error y datos.
- Superficies del navegador tematizadas: `::selection`, `caret-color`, `scrollbar-color`, `:focus-visible`.
- Capturas a 320, 360, 768 y 1280px; `document.documentElement.scrollWidth <= innerWidth`.

## Reglas AgileForge
1. El plan de la sección 2 va en la tarea (`add_comment`) antes del primer commit de UI.
2. Usa los tokens de `design-system`; un valor de color o espacio suelto es un defecto.
3. Respeta `accessibility-wcag`; un fallo de contraste bloquea la entrega.
4. La evidencia (capturas 360/1280, contrastes medidos, lista de rechazos revisada) se adjunta en `submit_for_review`.
5. No instales ni ejecutes la CLI ni el "modo en vivo" del proyecto original; esta skill es solo texto.

## Fuentes y licencias
- Ideas adaptadas de `pbakaus/impeccable` (Apache-2.0, © Paul Bakaus): modos, lista de rechazos, autorrevisión, reglas de copy.
- Ideas adaptadas de `anthropics/skills` frontend-design (Apache-2.0, © Anthropic): plan previo, rechazar los valores por defecto.
- Texto redactado de nuevo en español; no se copiaron scripts.
