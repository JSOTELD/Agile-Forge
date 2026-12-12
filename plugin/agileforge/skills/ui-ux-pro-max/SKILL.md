---
name: ui-ux-pro-max
title: "UI/UX Pro Max"
description: "Úsala al diseñar o revisar pantallas, flujos y dashboards completos: heurísticas de Nielsen con severidad 0–4, checklist de recorrido de usuario, objetivos táctiles (WCAG 2.5.8) y feedback inmediato."
category: design
level: Principal
status: active
tags: ["AgileForge","design","ux"]
---
<!-- af-audit: familia-1 -->

# UI/UX Pro Max

## Cuándo usarla
- Diseño de un flujo completo (alta, checkout, asistente, tablero).
- Revisión heurística de una pantalla o de una tarea de usuario.
- Antes de `impeccable` (forma) y `ui-polish` (QA): esta skill valida que el flujo funcione.

## 1. Recorrido de usuario (checklist)
1. **Objetivo**: una frase con quién, qué y por qué ("el PM crea una historia en < 30 s").
2. **Entrada**: desde dónde llega el usuario y qué sabe ya.
3. **Pasos**: lista numerada; marca cada decisión y cada dato que pide.
4. **Ruta feliz** con el mínimo de pasos; elimina campos que no se usan después.
5. **Rutas de error**: dato inválido, sin red, sesión caducada, permisos. Cada una con salida.
6. **Salida**: confirmación visible y siguiente acción sugerida.
7. **Retorno**: qué ve si vuelve a medias (borrador, progreso guardado).

## 2. Heurísticas de Nielsen
Revisa las 10 y puntúa cada hallazgo con severidad 0–4.
1. Visibilidad del estado del sistema.
2. Coincidencia con el mundo real (lenguaje del usuario).
3. Control y libertad (deshacer, cancelar, salir).
4. Consistencia y estándares.
5. Prevención de errores.
6. Reconocer antes que recordar.
7. Flexibilidad y eficiencia (atajos para expertos).
8. Diseño estético y minimalista.
9. Ayuda a reconocer, diagnosticar y recuperarse de errores.
10. Ayuda y documentación.

| Severidad | Significado | Acción |
|---|---|---|
| 0 | No es problema | — |
| 1 | Cosmético | Si sobra tiempo |
| 2 | Menor | Prioridad baja |
| 3 | Mayor | Corregir antes de entregar |
| 4 | Catástrofe | Bloquea la entrega |

## 3. Interacción
- **Objetivos táctiles:** WCAG 2.2 SC 2.5.8 exige 24×24 CSS px como mínimo AA. El estándar AgileForge es **44×44px** y 8px de separación.
- **Feedback inmediato:** respuesta visual < 100ms; si la operación tarda > 1s, indicador de progreso; > 10s, progreso con porcentaje o pasos.
- **Acciones destructivas:** confirmación explícita o "deshacer" durante 5–10s; botón con color de peligro y verbo concreto ("Eliminar sprint").
- **Envíos:** deshabilita el botón y muestra progreso para evitar el doble clic.
- **Mobile-first:** cada vista y modal se opera con una mano a 360px; acción principal en la zona del pulgar.
- **Foco:** `:focus-visible` siempre visible; el foco vuelve al disparador al cerrar un modal.

## 4. Estados obligatorios
Carga (esqueleto sin saltos), vacío (por qué y qué hacer), error (qué pasó, qué hacer, reintentar) y datos (con confirmación tras cada acción).

## Reglas AgileForge
1. El recorrido (sección 1) y la tabla de hallazgos heurísticos con severidad se adjuntan a la tarea.
2. Un hallazgo de severidad 3–4 abierto impide pasar a `review`.
3. No uses ni instales datos o scripts Python externos de catálogos de estilos; esta skill es solo texto.
4. Evidencia: tabla de heurísticas, capturas a 360 y 1280px y medida de los objetivos táctiles en `submit_for_review`.

## Fuentes y licencias
- Heurísticas de usabilidad de Jakob Nielsen (1994), Nielsen Norman Group; se citan por nombre.
- WCAG 2.2 SC 2.5.8 "Target Size (Minimum)", W3C.
- Escala de severidad 0–4 de Nielsen. Texto redactado de nuevo en español.
