---
name: a11y-screen-reader
description: Úsala cuando construyas o revises modales, menús, pestañas, formularios, tablas o mensajes dinámicos y debas garantizar nombres accesibles, ARIA correcto y que NVDA o VoiceOver anuncien lo esperado.
title: "Lectores de pantalla y ARIA"
category: design
level: Principal
status: active
tags: ["AgileForge","design","a11y"]
---
<!-- af-audit: familia-2 -->

# Lectores de pantalla y ARIA

## Cuándo usarla
- Al crear un widget que no es un control nativo (pestañas, combobox, árbol, tablero Kanban).
- Al añadir contenido que cambia sin recargar (toasts, contadores, validación en vivo).
- Al revisar un flujo con `wcag-a11y-audit` en el paso de lector de pantalla.

## Reglas de marcado
1. **Primera regla de ARIA**: si existe un elemento HTML nativo con la semántica, úsalo (`<button>`, `<dialog>`, `<details>`, `<select>`). ARIA no añade comportamiento de teclado.
2. **Nombre accesible** en todo control: texto visible, `<label for>`, `aria-labelledby` o, en último caso, `aria-label`. El nombre empieza por el texto visible (2.5.3).
3. **Rol, estado y valor** (4.1.2): usa `aria-expanded`, `aria-selected`, `aria-pressed`, `aria-current`, `aria-checked` y actualízalos en JS al cambiar el estado.
4. **Descripciones**: ayuda y errores con `aria-describedby`; `aria-invalid="true"` en el campo con error.
5. **Regiones vivas** (4.1.3): crea el contenedor `role="status"` (educado) o `role="alert"` (urgente) al cargar la página y cambia solo su texto. Un contenedor insertado ya con texto suele no anunciarse.
6. **Ocultar**: `aria-hidden="true"` solo en lo decorativo y nunca en algo enfocable; para ocultar visualmente pero no al lector, clase `.sr-only`.
7. **Estructura**: landmarks (`<header>`, `<nav>`, `<main>`, `<footer>`), un `<h1>`, encabezados en orden; tablas de datos con `<th scope>` y `<caption>`.
8. **Foco gestionado**: al abrir un modal, foco al primer control o al título; al cerrar, de vuelta al disparador; tras borrar un elemento, foco a un vecino lógico.
9. **Patrones complejos**: sigue el patrón de la *ARIA Authoring Practices Guide* (teclado y atributos) del widget concreto; no inventes interacciones.

Ejemplos por componente: `references/patrones.md`.

## Pruebas con lector de pantalla
Cobertura mínima: **NVDA + Firefox o Chrome** (Windows) y **VoiceOver + Safari** (macOS). Si el producto es móvil, añade VoiceOver iOS o TalkBack Android.

| Acción | NVDA | VoiceOver macOS |
|---|---|---|
| Leer todo | NVDA + Flecha abajo | VO + A |
| Siguiente encabezado | H | VO + Cmd + H |
| Lista de elementos / rotor | NVDA + F7 | VO + U |
| Siguiente control de formulario | F | VO + Cmd + J |
| Modo foco ↔ exploración | NVDA + Espacio | (no aplica) |
| Activar | Enter / Espacio | VO + Espacio |

NVDA = Insert (o Bloq Mayús si se configura). VO = Ctrl + Option. NVDA tiene "Visor de voz" para copiar lo anunciado como evidencia.

Guion por flujo:
1. Carga la página y escucha título y primer encabezado.
2. Navega por encabezados y landmarks: ¿se entiende la estructura sin ver la pantalla?
3. Recorre con Tab cada control: anota lo anunciado (nombre, rol, estado).
4. Ejecuta la acción principal: ¿se anuncia el resultado (guardado, error)?
5. Abre y cierra un modal: ¿anuncia el diálogo y su título? ¿vuelve el foco?

Compara con lo esperado en una tabla: control | esperado | anunciado | OK/falla.

## Anti-patrones
- `role="button"` en un `<div>` sin `tabindex="0"` ni manejo de Enter/Espacio.
- `aria-label` en elementos no interactivos sin rol (muchos lectores lo ignoran).
- `role="application"` para "arreglar" el teclado.
- Anunciar cada pulsación con `aria-live="assertive"`.
- Confiar en un árbol de accesibilidad automatizado como si fuera la prueba con lector.

## Cómo verificar
- `toMatchAriaSnapshot` de Playwright para fijar roles y nombres del componente (regresión automática).
- Tabla esperado/anunciado con el par lector + navegador + versión.
- Si no hubo lector real disponible: "sin verificar con lector" en la entrega.

## Reglas AgileForge
1. Cada componente interactivo nuevo incluye su tabla esperado/anunciado en `submit_for_review`.
2. La prueba automatizada (axe, snapshot ARIA) no sustituye a la prueba con lector; decláralo si falta.
3. Los textos de `aria-label` y regiones vivas se traducen igual que el texto visible.

## Fuentes y licencias
- W3C *WAI-ARIA 1.2* y *ARIA Authoring Practices Guide* (W3C Document License / W3C Software License): reglas de uso de ARIA.
- Comandos de NVDA y VoiceOver contrastados con `wshobson/agents` screen-reader-testing (MIT) y la documentación oficial de cada lector.
- Playwright `toMatchAriaSnapshot`, `microsoft/playwright` (Apache-2.0), verificado con Context7.
- Ideas de regiones vivas y foco de `addyosmani/agent-skills` accessibility-engineering (MIT).
- Texto redactado de nuevo en español.
