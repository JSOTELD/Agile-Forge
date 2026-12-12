---
name: ui-polish
description: Úsala cuando una interfaz funcione pero se vea genérica, desordenada o sin carácter, o como QA visual final antes de entregar: pule jerarquía, tipografía, espaciado, estados y microinteracciones con reglas medibles.
title: "Pulido de interfaz (UI polish)"
category: design
level: Principal
status: active
tags: ["AgileForge","design","qa"]
---
<!-- af-audit: familia-1 -->

# Pulido de interfaz (UI polish)

## Cuándo usarla
Al terminar una pantalla funcional, al revisar una que "se ve rara" o como control final antes de `submit_for_review`. Trabaja sobre los tokens de `design-system` y respeta `accessibility-wcag`.

## Reglas duras
- **Lo no listado falta.** Si un estado o tamaño no aparece en la evidencia, se considera ausente.
- **Mide el render, no el CSS.** Contraste, tamaños y desbordes se miden en el navegador (DevTools o Playwright), no leyendo la hoja de estilos.
- **Sin verificar no es aprobado.** Un punto sin evidencia queda como "no verificado", nunca como "OK".
- **Toda excepción lleva motivo.** Si se acepta un incumplimiento, se escribe por qué y quién lo aprobó.
- **Los 4 estados se entregan, no se describen.** Toda vista con datos incluye en el marcado carga, vacío, error (con "Reintentar") y datos, cada uno marcado con `data-state="loading|empty|error|ready"`, aunque la maqueta sea estática y los ocultos lleven `hidden`.
- **No inventes cifras.** Una métrica que no salga de los datos se quita o se marca como ejemplo.

## Orden de triaje
1. **Funcional:** algo roto, inaccesible o que desborda.
2. **Estados:** falta carga, vacío, error o éxito.
3. **Cosmético:** espaciado, alineación, color.
No pases al siguiente nivel con defectos abiertos del anterior.

## Checklist
1. **Propósito por elemento**: cada bloque informa o permite actuar. Elimina adornos, wrappers `div` vacíos y tarjetas dentro de tarjetas.
2. **Jerarquía**: un foco principal por pantalla; diferencia por tamaño, peso y color. Una acción primaria visible.
3. **Tipografía**: máximo 2 familias; escala 12/14/16/20/24/32; interlineado 1,5 en cuerpo y 1,2 en títulos; líneas de 45–75 caracteres; `font-variant-numeric: tabular-nums` en cifras.
4. **Espaciado**: múltiplos de 4px; menos espacio dentro del grupo que entre grupos.
5. **Color**: un acento, neutros graduados, colores semánticos solo para estado. Contraste ≥ 4.5:1.
6. **Superficies**: bordes de 1px sutiles, sombras de 1–2 niveles, radios coherentes (6/10/16).
7. **Microinteracciones**: 150–200ms `ease-out`; 300ms máximo en paneles; solo `opacity` y `transform`; respeta `prefers-reduced-motion`.
8. **Estados**: vacío con siguiente paso, carga con esqueleto (CLS 0), error con solución, éxito discreto.
9. **Texto**: verbos concretos ("Guardar historia"), sin relleno, sin emojis como iconos.
10. **Datos reales**: textos largos, cifras grandes y listas vacías; no "Lorem ipsum".

## Señales de interfaz genérica (evítalas)
Tres tarjetas idénticas con icono en círculo; degradado en el título; sombra y borde en todo; todo centrado; botones sin jerarquía; cuadrículas simétricas sin intención; ilustraciones de stock.

## Cómo verificar (puertas)
| Puerta | Umbral | Cómo |
|---|---|---|
| axe-core | 0 incidencias `serious` o `critical` | `@axe-core/playwright` o extensión axe DevTools; si no hay ninguno, marca la puerta "no verificado" |
| Reflow | Sin scroll horizontal a 320px | `scrollWidth <= innerWidth` |
| CLS | 0 | Lighthouse |
| Contraste | 4.5:1 / 3:1 medido | DevTools |
| Capturas | 320, 360, 768 y 1280px, antes y después | Playwright |
| Estados | 4 `data-state` presentes | `document.querySelectorAll('[data-state]')` |

## Reglas AgileForge
1. Entrega una tabla de hallazgos con columna de nivel (funcional/estado/cosmético) y estado (corregido/excepción/no verificado).
2. Una puerta fallida bloquea el paso a `review`.
3. Adjunta capturas y la salida de axe en `submit_for_review`.

## Fuentes y licencias
- Reglas duras adaptadas de `alirezarezvani/claude-skills` design-qa (MIT).
- Orden de triaje adaptado de `pbakaus/impeccable` polish (Apache-2.0).
- Texto redactado de nuevo en español.
