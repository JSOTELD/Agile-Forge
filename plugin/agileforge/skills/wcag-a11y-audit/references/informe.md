# Plantilla de informe de auditoría de accesibilidad

```markdown
# Auditoría a11y — <vista o flujo> — <fecha>

**Alcance:** <URLs/vistas>, estados (vacío / datos / error), viewports 360px y 1280px
**Herramientas:** @axe-core/playwright <versión> (tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa); teclado; <lector + navegador + versión>
**Resultado axe:** <n> violaciones (critical <n>, serious <n>, moderate <n>, minor <n>) — salida en <ruta>

## Hallazgos
| # | Criterio WCAG | Severidad | Vista / paso | Selector o evidencia | Corrección propuesta | Estado |
|---|---|---|---|---|---|---|
| 1 | 2.4.11 Focus Not Obscured (Minimum) | Grave | Tablero, Tab al campo título | cabecera sticky tapa `#title` (captura 1) | `scroll-padding-top: 64px` | abierto |

## Cobertura
| Criterio | Comprobado | Método |
|---|---|---|
| 1.4.3 Contraste | sí | axe + DevTools |
| 2.5.7 Arrastre | sí | manual |
| 3.3.8 Autenticación | sin verificar | no había login en el alcance |

## Riesgos y pendientes
- ...
```

Reglas de redacción:
- Un hallazgo por causa raíz; lista las vistas afectadas dentro del mismo hallazgo.
- La evidencia debe permitir reproducir el fallo (paso, selector o captura).
- "Sin verificar" con motivo; nunca omitas un criterio relevante.
