---
name: wcag-a11y-audit
description: Úsala cuando debas auditar una vista, flujo o build ya construido contra WCAG 2.2 AA y entregar un informe con hallazgos priorizados, evidencia y lo que quedó sin verificar.
title: "Auditoría de accesibilidad WCAG 2.2 AA"
category: design
level: Principal
status: active
tags: ["AgileForge","design","a11y","qa"]
---
<!-- af-audit: familia-2 -->

# Auditoría de accesibilidad WCAG 2.2 AA

Proceso para revisar lo que ya existe. Las reglas de construcción están en `accessibility-wcag`; las pruebas con lector de pantalla, en `a11y-screen-reader`.

## Cuándo usarla
- Antes de aprobar una historia de UI o una release.
- Cuando un usuario o cliente reporte una barrera.
- Para medir la deuda de accesibilidad de una pantalla heredada.

## Proceso
1. **Alcance**: lista las URLs/vistas y los flujos (p. ej. "crear historia → mover a revisión"). Anota viewport (360px y 1280px), navegador y estado (vacío, con datos, error).
2. **Automático** con `@axe-core/playwright` sobre cada vista y estado:
   ```js
   const r = await new AxeBuilder({ page })
     .withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'])
     .analyze();
   ```
   Guarda `r.violations` (id, impact, nodos) en un archivo; no pegues el JSON entero en el chat.
   La regla `target-size` (2.5.8) está desactivada por defecto en axe: actívala con `.options({ rules: { 'target-size': { enabled: true } } })` o mídela a mano.
3. **Manual, teclado**: Tab/Shift+Tab por todo el flujo; foco visible y nunca tapado (2.4.11); Esc cierra; sin trampas.
4. **Manual, visual**: zoom 200 % y ancho 320px (1.4.4, 1.4.10); contraste de estados; objetivos ≥ 24px (2.5.8) y estándar AgileForge 44px; alternativa sin arrastre (2.5.7); `prefers-reduced-motion`; modo de alto contraste de Windows (colores forzados).
5. **Manual, contenido y formularios**: etiquetas, errores, ayuda consistente (3.2.6), entrada redundante (3.3.7), autenticación sin test cognitivo (3.3.8).
6. **Lector de pantalla**: al menos un par (NVDA + Firefox o VoiceOver + Safari) en el flujo principal, con el guion de `a11y-screen-reader`.
7. **Triage**: cada hallazgo con criterio, severidad y causa raíz. Agrupa fallos repetidos en un componente compartido como un solo hallazgo.
8. **Retest** tras la corrección: misma vista, mismo método.

## Severidad
| Nivel | Criterio | Ejemplo |
|---|---|---|
| Bloqueante | Impide completar una tarea a un grupo de usuarios | Modal sin acceso por teclado |
| Grave | Tarea posible con mucho esfuerzo | Errores de formulario no anunciados |
| Moderado | Molestia o confusión | Encabezados con saltos de nivel |
| Menor | Cosmético o de buenas prácticas | `alt` redundante |

Las violaciones `critical`/`serious` de axe parten como Bloqueante/Grave hasta revisarlas a mano.

## Informe
Plantilla en `references/informe.md`. Mínimo por hallazgo: criterio WCAG (número y nombre), severidad, vista, selector o paso, evidencia (captura o salida), corrección propuesta, estado.

## Reglas duras
- Automatizar detecta solo una parte de los fallos; un "0 violaciones de axe" no es conformidad.
- Lo que no se comprobó se lista como **sin verificar**, nunca como "pasa".
- Lector de pantalla: indica par lector + navegador + versión; si no hubo prueba real, "sin verificar".
- No inventes criterios: cita número y nombre exactos de WCAG 2.2 (ver `accessibility-wcag/references/wcag22-nuevos.md`).
- Corrige la causa raíz (HTML semántico) antes de parchear con ARIA.

## Cómo verificar
- Archivo de salida de axe por vista y la tabla de hallazgos.
- Lista "comprobado / sin verificar" por criterio relevante.
- Retest de cada hallazgo cerrado con la misma herramienta.

## Reglas AgileForge
1. Registra los hallazgos con `add_comment` en la historia auditada. Si además vas a corregir (p. ej. `a11y-ux-auditor`), toma la historia con `claim_task` antes de editar; los roles sin `claim_task` (tester, game-tester) abren un `create_task` por hallazgo Bloqueante o Grave.
2. Una historia de UI con hallazgos Bloqueantes abiertos no se aprueba en `review_task` (dictamina `qa_security_guard`).
3. Quien corrige adjunta el retest en `submit_for_review`.
4. Ejecuta Playwright contra el servidor local y una base temporal (`AGILEFORGE_DB_PATH`), nunca contra `data/agileforge.sqlite`.

## Fuentes y licencias
- W3C *WCAG 2.2* (W3C Document License), verificada con Context7.
- `dequelabs/axe-core-npm` (MPL-2.0): API `AxeBuilder`; solo referencia de uso.
- Flujo de fases y "no verificado no es conforme" inspirados en `addyosmani/agent-skills` accessibility-engineering (MIT); severidad y patrones de auditoría inspirados en `wshobson/agents` wcag-audit-patterns (MIT) y `alirezarezvani/claude-skills` a11y-audit (MIT).
- Texto redactado de nuevo en español.
