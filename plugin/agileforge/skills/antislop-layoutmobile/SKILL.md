---
name: antislop-layoutmobile
title: "Anti-Slop Mobile Layout"
description: "Úsala al adaptar o revisar vistas para móvil (360–430px) cuando el layout desborda, encoge contenido denso hasta ilegible o deja controles imposibles de tocar: anti-patrones móviles y cómo corregirlos."
category: design
level: Principal
status: active
tags: ["AgileForge","design","mobile","antislop"]
---
<!-- af-audit: familia-1 -->

# Anti-Slop Mobile Layout

## Cuándo usarla
Toda vista que deba funcionar en móvil, sobre todo tablas, Kanban, dashboards y formularios largos. Complementa a `responsive-design` (técnica) con los errores típicos de layouts generados por IA.

## Anti-patrones y corrección
| Anti-patrón | Corrección |
|---|---|
| Encoger una vista densa (tabla, gráfico) hasta que no se lee | Simplificarla: tarjetas apiladas, resumen con "ver detalle", o scroll horizontal contenido |
| Texto por debajo de 11px para que "quepa" | Mínimo 12px en etiquetas y 16px en cuerpo y `input` |
| Controles pegados | Objetivo ≥ 44×44px y ≥ 8px de separación |
| Contenido tapado por la muesca o la barra de inicio | `padding: env(safe-area-inset-*)` y `viewport-fit=cover` |
| Cabecera y barra inferior fijas a la vez | Solo un elemento `sticky`; que no ocupe > 15% del alto |
| `100vh` que salta al mostrar la barra del navegador | `min-height: 100dvh` |
| Grid de escritorio con 4 columnas comprimidas | Una columna a 360px; reordenar por prioridad |
| Menú hover | Botón con `aria-expanded` y panel off-canvas |
| Modal más alto que la pantalla | Scroll interno o hoja inferior a pantalla completa |
| Ocultar funciones en móvil | Reorganizarlas (menú "Más", Priority+) |

## Pasos
1. Abre la vista a 360px y 320px.
2. Lista cada anti-patrón encontrado con su selector.
3. Corrige siguiendo la tabla; prioriza desbordes y objetivos táctiles.
4. Repite la medición.

## Cómo verificar
- `document.documentElement.scrollWidth <= window.innerWidth` a 320, 360, 768 y 1280px.
- Ningún texto visible con `font-size` calculado < 12px:
  `[...document.querySelectorAll('body *')].filter(e=>e.innerText&&parseFloat(getComputedStyle(e).fontSize)<12)` devuelve `[]`.
- Todos los `a, button, input, select, [role=button]` miden ≥ 44×44px (o tienen excepción justificada; los enlaces dentro de un párrafo están exentos por la excepción "en línea" de 2.5.8).

## Reglas AgileForge
1. La lista de anti-patrones encontrados y corregidos va en la tarea.
2. Un desborde horizontal a 320px bloquea la entrega.
3. Evidencia (capturas a 320/360/768/1280px y salida de las tres comprobaciones) en `submit_for_review`.

## Fuentes y licencias
- Redactada para AgileForge a partir de WCAG 2.2 (SC 1.4.10 Reflow, SC 2.5.8 Target Size) y de la documentación de MDN sobre `env()` y unidades `dvh`.
- Idea de "simplificar en vez de encoger" inspirada en "unslop" de Damir Sokolovsky (CC BY 4.0).
