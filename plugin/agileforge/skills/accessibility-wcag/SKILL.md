---
name: accessibility-wcag
description: Úsala cuando crees o cambies cualquier pantalla, formulario, juego o componente interactivo y deba cumplir WCAG 2.2 AA (contraste, teclado, foco, objetivos táctiles, lectores de pantalla e idioma).
title: "Accesibilidad WCAG 2.2 AA"
category: design
level: Principal
status: active
tags: ["AgileForge","design","a11y"]
---
<!-- af-audit: familia-2 -->

# Accesibilidad WCAG 2.2 AA

Norma de construcción: lo que hay que hacer bien al escribir la UI. Para auditar una vista ya hecha usa `wcag-a11y-audit`; para ARIA y lectores de pantalla en detalle, `a11y-screen-reader`.

## Cuándo usarla
En toda historia que toque HTML/CSS/JS visible: formularios, modales, tablas, menús, tableros Kanban, notificaciones, HUD y menús de juego, textos traducidos.

## Checklist (WCAG 2.2 AA)
1. **Contraste** (1.4.3, 1.4.11): texto normal ≥ 4.5:1; texto grande (≥ 24px, o ≥ 18.66px en negrita) y bordes/iconos de controles ≥ 3:1. Revisa hover, disabled, foco y modo oscuro.
2. **Teclado** (2.1.1, 2.1.2): todo lo clicable es `<button>` o `<a href>`; Tab sigue el orden visual; Enter/Espacio activan; Esc cierra modales; sin trampas de foco ni `tabindex` positivo.
3. **Foco visible** (2.4.7): `:focus-visible` con contorno ≥ 2px y contraste 3:1 (grosor y contraste vienen de 2.4.13, AAA; en AA basta que sea visible y no quede oculto, 2.4.11); nunca `outline: none` sin sustituto.
4. **Foco no tapado** (2.4.11, nuevo en 2.2): el elemento con foco no queda oculto por cabeceras fijas, banners de cookies ni toasts. Usa `scroll-padding-top` igual a la altura de la cabecera fija.
5. **Modales**: `<dialog>` o `role="dialog"` + `aria-modal="true"` + `aria-labelledby`; foco dentro al abrir, Tab atrapado, foco devuelto al disparador al cerrar.
6. **Formularios** (1.3.1, 3.3.1, 3.3.2): `<label for>` real; errores con `aria-describedby` y `aria-invalid="true"`; texto además del color.
7. **Entrada redundante** (3.3.7, nuevo): no pidas dos veces el mismo dato en un flujo; autocompleta o deja elegir lo ya escrito.
8. **Autenticación accesible** (3.3.8, nuevo): nada de acertijos ni transcribir códigos sin alternativa; permite pegar contraseñas y gestores (`autocomplete="current-password"`).
9. **Ayuda consistente** (3.2.6, nuevo): enlaces de ayuda/contacto en el mismo orden relativo en todas las páginas.
10. **Nombres accesibles** (4.1.2, 1.1.1): botones de icono con `aria-label`; `alt` descriptivo o `alt=""` si es decorativa; un `<h1>` y encabezados sin saltos.
11. **Mensajes de estado** (4.1.3): guardado/errores de API en `role="status"`; errores críticos en `role="alert"`.
12. **Movimiento** (2.3.1, 2.2.2): respeta `prefers-reduced-motion: reduce`; nada parpadea más de 3 veces por segundo; lo que se mueve > 5 s se puede pausar; las animaciones por interacción se pueden desactivar (2.3.3, AAA).
13. **Tamaño de objetivo** (2.5.8, nuevo): mínimo normativo 24×24 px CSS (o separación equivalente). **Estándar AgileForge: 44×44 px** en táctil, igual que 2.5.5 (AAA).
14. **Arrastre** (2.5.7, nuevo): todo arrastre tiene alternativa de un solo puntero (p. ej. menú "Mover a…" o botones en tarjetas Kanban).
15. **Idioma y zoom** (3.1.1, 3.1.2, 1.4.4, 1.4.10): `<html lang="es">`, `lang` en fragmentos en otro idioma; aguanta 200 % de zoom y 320px de ancho sin scroll horizontal.

Detalle de los criterios nuevos y errores frecuentes: `references/wcag22-nuevos.md`. Notas para juegos y localización: `references/juegos-y-l10n.md`.

## Anti-patrones
- `<div onclick>` sin rol ni teclado.
- Placeholder como única etiqueta.
- `aria-label` que contradice el texto visible (rompe 2.5.3).
- ARIA donde bastaría HTML semántico.
- Color como único indicador de estado.
- Citar 4.1.1 (Parsing): está obsoleto y retirado en WCAG 2.2.
- Llamar "Focus Appearance" al 2.4.11: es "Focus Not Obscured (Minimum)"; Focus Appearance es 2.4.13 (AAA).

## Cómo verificar
| Comprobación | Herramienta | Evidencia |
|---|---|---|
| Reglas automáticas | `@axe-core/playwright` con tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` | 0 violaciones `serious`/`critical`; sin axe instalado, extensión axe DevTools o puerta "no verificado" |
| Teclado y foco | Recorrido manual Tab/Shift+Tab/Esc | "Tab OK, foco nunca tapado" |
| Contraste | DevTools (selector de color) | pares de colores revisados |
| Objetivos | DevTools, medir cajas | menor objetivo en px |
| Lector de pantalla | NVDA o VoiceOver (ver `a11y-screen-reader`) | lo anunciado en el flujo principal |

axe detecta solo una parte de los fallos: lo no probado a mano se declara "sin verificar", nunca "conforme".

## Reglas AgileForge
1. El estándar del proyecto es WCAG 2.2 AA, con 44×44 px en táctil y estados de foco visibles.
2. Ninguna historia de UI pasa a revisión con violaciones `critical` o `serious` de axe.
3. Adjunta la tabla de verificación y lo no comprobado en `submit_for_review`.
4. Si un criterio no se puede cumplir, registra la excepción con `record_decision` y crea una tarea de seguimiento.

## Fuentes y licencias
- W3C, *WCAG 2.2* y *Understanding WCAG 2.2* (W3C Document License): numeración y nombres de criterios, verificados con Context7.
- `dequelabs/axe-core` (MPL-2.0): tags y regla `target-size`; solo referencia de uso, sin copiar código.
- Ideas de flujo adaptadas de `addyosmani/agent-skills` accessibility-engineering (MIT), `wshobson/agents` accessibility-compliance (MIT) y `alirezarezvani/claude-skills` a11y-audit (MIT).
- Texto redactado de nuevo en español.
