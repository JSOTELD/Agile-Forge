---
name: antislop-ui
title: "Anti-Slop UI"
description: "Úsala cuando una interfaz tenga 'aspecto IA' (degradados morados, tarjetas idénticas, copy genérico, animaciones por todas partes) o al limpiar componentes generados por IA: audita, decide el nivel de intervención y aplica 9 pasadas en orden."
category: design
level: Principal
status: active
tags: ["AgileForge","design","antislop"]
---
<!-- af-audit: familia-1 -->

# Anti-Slop UI

## Cuándo usarla
Revisión de UI generada por IA, o pantalla que "se ve de plantilla". No la uses para rediseñar una pantalla buena: **nunca cambies una pantalla que ya está bien**.

## 1. Auditoría primero
Cuenta las señales antes de tocar nada (tabla con archivo:línea):
- Degradado morado/azul o texto con degradado.
- Tres o más tarjetas idénticas con icono en círculo.
- Sombra y borde en todo; radios máximos por defecto.
- Emojis como iconos; iconos decorativos sin función.
- Palabras de bombo: "revolucionario", "potente", "sin esfuerzo", "de próxima generación", "desbloquea".
- Afirmaciones no verificables ("10x más rápido", "usado por miles").
- `transition: all`, animaciones de entrada en cada bloque.
- Wrappers `div` que solo añaden una clase; utilidades Tailwind redundantes.

## 2. Decide el nivel
| Señales | Nivel | Qué hacer |
|---|---|---|
| ≥ 6 | Fuerte | Las 9 pasadas |
| 2–5 | Ligero | Solo las pasadas afectadas |
| 0–1 | Ninguno | No tocar; documentar que está bien |

## 3. Las 9 pasadas (en este orden)
1. **Espaciado:** escala de 4px; agrupa por proximidad; elimina márgenes sueltos.
2. **Color:** un acento; neutros graduados; semánticos solo para estado; sin degradados por defecto.
3. **Iconos:** una sola familia; solo donde ayudan a reconocer; nada de emoji estructural.
4. **Copy:** verbos concretos; sin bombo; pregunta al usuario por cualquier cifra o afirmación no verificable antes de dejarla.
5. **Tipografía:** máximo 2 familias; escala 12–32; el peso 700 es un valor por defecto a evitar en todo, no una prohibición: úsalo solo en el foco principal.
6. **Layout:** jerarquía asimétrica con intención; no centrar todo; elimina tarjetas anidadas y wrappers vacíos.
7. **Detalles:** radios coherentes, bordes de 1px, sombras de 1–2 niveles, estados `:hover`/`:focus-visible`/`:disabled`.
8. **Visuales:** imágenes reales o ninguna; sin ilustraciones de stock genéricas.
9. **Movimiento:** nunca `transition: all`; nunca animar `width`, `height`, `top`, `left`; solo `opacity`/`transform` en 150–250ms; respeta `prefers-reduced-motion`.

## 4. Calibración (rasgos a conseguir)
- Un punto de vista claro (qué es lo más importante en la pantalla).
- Tipografía con carácter, elegida para el contenido.
- Paleta contenida con un acento con intención.
- Composición con ritmo (densidad y aire alternados).
- Un detalle memorable, no diez.

## Reglas AgileForge
1. Entrega la tabla de auditoría con el recuento de señales antes y después; el recuento final debe ser ≤ 1.
2. No cambies la lógica ni los textos legales al limpiar; solo forma y copy de interfaz.
3. El DOM no crece, salvo los 4 estados (`data-state`) y los nodos de accesibilidad: mismo número o menos de nodos tras la limpieza.
4. Evidencia (tabla de auditoría, capturas antes/después) en `submit_for_review`.

## Fuentes y licencias
- Auditoría, niveles y orden de pasadas adaptados de "unslop" de Damir Sokolovsky (CC BY 4.0). Adaptado y traducido; cambios: niveles con umbrales numéricos y el peso 700 como valor por defecto.
- Rasgos de calibración adaptados de `anthropics/skills` frontend-design (Apache-2.0).
