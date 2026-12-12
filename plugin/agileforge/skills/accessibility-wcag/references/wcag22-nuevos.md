# WCAG 2.2: criterios nuevos y errores frecuentes

Verificado con la especificación W3C WCAG 2.2 (Context7 `/websites/w3_wai_wcag22`, 2026-12-12).

| Criterio | Nivel | Qué exige | Cómo cumplir en AgileForge | Fallo típico |
|---|---|---|---|---|
| 2.4.11 Focus Not Obscured (Minimum) | AA | El componente con foco no queda totalmente oculto por contenido del autor | `scroll-padding-top`/`scroll-padding-bottom` = alto de cabecera/pie fijos (técnica C43); toasts que no tapan el foco | Cabecera o pie `position: sticky` que tapa el campo enfocado (F110) |
| 2.4.12 Focus Not Obscured (Enhanced) | AAA | Ninguna parte del foco queda oculta | Igual que 2.4.11, sin solapes parciales | — |
| 2.4.13 Focus Appearance | AAA | Indicador de foco de área y contraste mínimos | Contorno ≥ 2px con contraste 3:1 (lo pedimos aunque sea AAA) | `outline: none` |
| 2.5.7 Dragging Movements | AA | Toda función de arrastre se puede hacer con un solo puntero sin arrastrar | Botones "Mover a…", flechas o menú contextual en tarjetas Kanban y sliders | Kanban solo con drag & drop (F108) |
| 2.5.8 Target Size (Minimum) | AA | Objetivos ≥ 24×24 px CSS, o separación que deje un círculo de 24px sin solapes | Estándar del proyecto: 44×44 px en táctil | Iconos de 16px pegados entre sí |
| 3.2.6 Consistent Help | A | Mecanismos de ayuda repetidos en el mismo orden relativo | Enlace de ayuda/contacto en la misma posición del layout | Ayuda que cambia de sitio según la vista |
| 3.3.7 Redundant Entry | A | No pedir de nuevo información ya dada en el mismo proceso | Autorrellenar o permitir seleccionar datos previos | Repetir email en el paso 2 sin necesidad |
| 3.3.8 Accessible Authentication (Minimum) | AA | Ningún test cognitivo para autenticarse salvo alternativa o ayuda | Permitir pegar, gestores de contraseñas, enlaces mágicos | Bloquear pegado en el campo de contraseña |

Retirado: **4.1.1 Parsing** es obsoleto y se eliminó en 2.2. No lo cites como fallo.

## axe-core y WCAG 2.2
- `@axe-core/playwright`: `new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze()`.
- La regla `target-size` (tags `wcag22aa`, `wcag258`) está desactivada por defecto en axe-core. Comprueba que aparece en `passes` o `violations` del resultado; si no aparece, pasa todo por `.options({ runOnly: { type: 'tag', values: [...tags] }, rules: { 'target-size': { enabled: true } } })`. Ojo: `.options()` sustituye lo configurado con `withTags()`/`withRules()`, no lo combina.
- `target-size` usa 24px; no verifica el estándar AgileForge de 44px. Mídelo aparte.
- 2.4.11, 2.5.7, 3.2.6, 3.3.7 y 3.3.8 no tienen regla automática fiable: son revisión manual.
- Niveles de impacto de axe: `minor`, `moderate`, `serious`, `critical`.
