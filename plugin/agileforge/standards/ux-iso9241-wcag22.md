---
id: ux-iso9241-wcag22
title: "Usabilidad y Accesibilidad Web (ISO 9241-11/210 · WCAG 2.2 AA · EN 301 549 · Nielsen)"
frameworks: [ISO 9241-11, ISO 9241-210, WCAG 2.2 AA, ISO/IEC 40500, EN 301 549, Nielsen 10 Heuristics]
roles: [frontend_master, a11y_ux_auditor, creative_director]
when_to_use: "Al diseñar, construir o auditar pantallas, formularios, modales, navegación, estados de carga/error o vistas móviles."
when_not_to_use: "No aplicar en tareas puramente de backend o CLI sin interfaz de usuario."
---

# Usabilidad y Accesibilidad Web

## Principios operativos
1. **Diseño centrado en el humano (ISO 9241-210 · ISO 9241-11):** medir la interfaz por eficacia (completa la tarea), eficiencia (pasos mínimos, sin fricción) y satisfacción (claridad y feedback inmediato).
2. **Accesibilidad WCAG 2.2 AA (ISO/IEC 40500 · EN 301 549):**
   - Contraste mínimo `4.5:1` en texto normal y `3:1` en texto grande/controles.
   - Navegación completa por teclado (`Tab`, `Enter`, `Escape`, foco visible y *focus trap* en modales).
   - HTML semántico (`<button>`, `<main>`, `<nav>`, `<label for>`) antes que `div` clickeables; atributos ARIA solo cuando el HTML nativo no baste.
   - Áreas táctiles ≥ `44×44px` en móvil y cero desborde horizontal.
3. **Heurísticas de Nielsen:** visibilidad del estado del sistema (loading/empty/error), prevención de errores, confirmación en acciones destructivas y consistencia visual mediante tokens.

## Antipatrones a rechazar
- Botones de solo icono sin `aria-label` o `title` accesible.
- Saltos de layout (CLS > 0) al cargar datos o abrir paneles.
- Mensajes de error genéricos ("Error 500") sin acción recuperable para el usuario.

## Checklist de UI / Accesibilidad
- [ ] Contraste WCAG AA cumplido en modo claro y modo oscuro.
- [ ] Flujo completo operable con teclado y con foco visible.
- [ ] Estados vacío, carga y error manejados con microcopy claro.
- [ ] Responsive verificado en móvil, tablet y escritorio sin scroll horizontal.
