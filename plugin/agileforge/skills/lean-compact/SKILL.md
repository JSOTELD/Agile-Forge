---
name: lean-compact
description: Úsala cuando redactes informes, respuestas, traspasos entre agentes o entregas de código, o cuando una sesión larga deba compactarse o reiniciarse sin perder el estado, para ahorrar tokens sin perder información útil.
title: "Entregas compactas y checkpoint de sesión"
category: agile
level: Principal
status: active
tags: ["AgileForge","agile","contexto"]
---
<!-- af-audit: familia-8 -->

# Entregas compactas y checkpoint de sesión

Economía de tokens en la **salida**: decir lo necesario, una vez, con evidencia; y guardar el estado fuera del hilo antes de compactar. Complementa `context-sentinel` (qué leer).

## Cuándo usarla
En cualquier informe, comentario, traspaso o cambio de código; al cerrar una fase; y cuando el hilo crece o repite contexto.

## Reglas de escritura
1. **Límites de palabras:**
   - informe de entrega ≤ 200 (≤ 350 si el encargo lo permite);
   - comentario de tablero ≤ 80;
   - traspaso ≤ 120;
   - pregunta simple: la respuesta primero, en 1-3 frases.
2. **Estructura fija del informe:** Qué cambió (archivos) · Cómo se verificó (comando y resultado) · Pendientes. Sin preámbulos ni repetir el encargo.
3. **Diffs, no archivos:** solo líneas cambiadas con `ruta:línea` o un parche. Edita con reemplazos puntuales en vez de reescribir.
4. **Salidas recortadas:** 5-10 líneas relevantes de un comando (`head`, `tail`, `grep`), nunca el volcado completo.
5. **Código compacto:** sin abstracciones especulativas (YAGNI), sin comentarios que repiten el código, sin dependencias para algo de 5 líneas.
6. No repitas lo ya dicho ni lo que consta en el tablero; enlaza el ID.

## Traspaso entre agentes (autosuficiente)
Seis elementos; quien recibe no debe releer el hilo:
1. objetivo en una línea;
2. estado hecho/pendiente;
3. archivos clave (leídos y modificados);
4. decisiones tomadas (IDs);
5. riesgo o bloqueo;
6. siguiente acción exacta.

Encabézalo con fecha y hora y avisa de que el estado pudo cambiar: quien recibe comprueba rama y tablero antes de actuar. Nombra las skills que debe cargar. Enlaza specs, ADR y commits en vez de copiarlos, y nunca incluyas secretos.

## Checkpoint de sesión (antes de compactar o reiniciar)
1. Escribe o actualiza `.claude/checkpoint.md` (< 500 tokens; ver plantilla en `references/checkpoint.md`). Usa los mismos seis elementos del traspaso. Añade además la rama y el último commit.
2. **Actualiza, no regeneres:** fusiona lo nuevo con el checkpoint existente sección por sección. Reescribirlo entero en cada ciclo va perdiendo detalle.
3. Registra antes las decisiones con `record_decision`: el checkpoint enlaza IDs, no copia el razonamiento.
4. Cuándo compactar:
   - al cerrar una historia o fase;
   - tras una exploración larga ya resumida;
   - cuando aparecen señales de saturación (`context-sentinel`).
   Mejor reiniciar con checkpoint o delegar que arrastrar 50 turnos.
5. Al retomar, lee primero el checkpoint y `get_task` de la historia activa; no releas archivos que el checkpoint ya resume.
6. Optimiza tokens **por tarea**, no por mensaje: un resumen tan agresivo que obligue a releer archivos sale más caro.

## Anti-patrones
- Informes de 1.000 palabras con la conclusión al final.
- Pegar logs completos, árboles de carpetas enteros o archivos sin cambios.
- Listas de "qué voy a hacer" antes de hacerlo.
- Checkpoint con secretos, volcados de logs o el razonamiento completo.
- Hooks o scripts que reescriben el checkpoint o llaman a la red sin que nadie lo pida.

## Cómo verificar
- Cuenta de palabras dentro del límite (`wc -w`).
- Cada afirmación de éxito lleva comando + resultado recortado.
- El traspaso y el checkpoint contienen los seis elementos; el checkpoint mide < 500 tokens (≈ 350 palabras, `wc -w .claude/checkpoint.md`).

## Reglas AgileForge
1. `.claude/checkpoint.md` es estado local de sesión: no lo subas al repositorio salvo que el proyecto lo pida. Comprueba con `git check-ignore .claude/checkpoint.md`; si no está ignorado, propón añadirlo a `.gitignore`.
2. El tablero manda: si checkpoint y tablero discrepan, gana el tablero (`get_task`).
3. Usa el informe compacto como cuerpo de `submit_for_review`.

## Fuentes y licencias
- Resumen anclado e iterativo ("actualiza, no regeneres") y "tokens por tarea" adaptados de `muratcankoylan/Agent-Skills-for-Context-Engineering` context-compression (MIT).
- Formato de traspaso contrastado con `mattpocock/skills` handoff (MIT).
- Patrón de checkpoint < 500 tokens tomado de la versión del usuario `lean-compact`, sin sus cifras de ahorro no medidas ni sus hooks.
- Texto redactado de nuevo en español.
