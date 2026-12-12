---
name: context-sentinel
description: Úsala cuando vayas a explorar un repositorio o el tablero, ejecutar comandos con salida larga, elegir modelo y esfuerzo, o decidir si delegar en un subagente para no llenar el hilo principal.
title: "Centinela de contexto y alcance"
category: agile
level: Principal
status: active
tags: ["AgileForge","agile","contexto"]
---
<!-- af-audit: familia-8 -->

# Centinela de contexto y alcance

Economía de tokens en la **entrada**: el contexto es un presupuesto finito y lo que entra no sale. Complementa `lean-compact` (qué escribir y cómo persistir el estado).

## Cuándo usarla
Al empezar cualquier tarea, antes de leer archivos, consultar el tablero o lanzar pruebas, y cuando el hilo ya es largo.

## Reglas
1. **Alcance primero:** en una frase, qué archivos y qué datos hacen falta. Si no puedes nombrarlos, consulta el grafo (`knowledge-graph`) o busca con `grep`/glob antes de leer.
2. **Leer lo mínimo:** busca el símbolo y lee solo el rango (`offset`/`limit`). Un archivo ya leído no se relee salvo que haya cambiado.
3. **Tablero:**
   - empieza con `get_overview`, no con listados;
   - `list_tasks` en modo compacto con filtros por estado o sprint y `limit`;
   - `get_task` solo de la historia que vas a trabajar;
   - no cargues todas las reuniones ni el historial de actividad.
4. **Salida de comandos a archivo, no al hilo:** pruebas, builds e instalaciones van a un log en la carpeta temporal y se lee solo la cola o los errores:
   - `LOG="${TMPDIR:-${TEMP:-/tmp}}/af-test.log"` (en Windows `$TMPDIR` suele no existir)
   - `npm test > "$LOG" 2>&1; echo "exit=$?"; tail -n 20 "$LOG"`
   - `grep -nE "FAIL|Error|not ok" "$LOG" | head -n 20`
   Usa `--stat`, `grep -c`, `head` y reporteros compactos (`--test-reporter=dot`). Nunca `ls -R` ni listados de `vendor/` o `node_modules/`.
5. **Modelo y esfuerzo por tarea (ADR-003, orientativo):** manda el frontmatter del agente (`model`/`effort`; hoy todos `model: inherit`); esta tabla solo guía cuando el orquestador elige modelo.
   - director y chief-architect: opus/high;
   - qa-security: sonnet/high;
   - backend y frontend: sonnet/medium;
   - creative-director: sonnet/medium; legal-compliance: sonnet/low;
   - project-manager: haiku/low.
   Usa lo más barato que cumpla; sube de nivel solo si falla por razonamiento.
6. **Delegar para proteger el hilo:** si hay que leer muchos archivos, buscar en todo el repo o producir salida larga, delega en un subagente (`agileforge:<agente>`) y pide un resumen ≤ 150 palabras con rutas. Lanza en paralelo los independientes. No delegues lo trivial ni repitas tú lo delegado.
7. **Corta pronto:** si tras 2-3 lecturas no hay respuesta, cambia de estrategia o pregunta.
8. **Señales de hilo saturado:** repites lecturas, olvidas decisiones previas o la respuesta se contradice con algo ya dicho. Entonces aplica `lean-compact`: checkpoint y compactar o reiniciar.

## Anti-patrones
- `cat` de archivos grandes o listar todas las historias para buscar una.
- Pegar en el hilo el volcado completo de `npm test` o de un build.
- Usar opus/high para renombrar variables.
- Mantener en el hilo exploraciones ya resumidas.
- Prometer porcentajes de ahorro o tiempos de reinicio sin medirlos.

## Cómo verificar
- El informe declara qué se leyó (archivos/rangos y llamadas MCP) y no hay lecturas innecesarias.
- Las salidas largas aparecen como ruta de log + cola recortada, no completas.
- Si delegaste, cita el resumen recibido.

## Reglas AgileForge
1. Nunca lances pruebas contra `data/agileforge.sqlite`: usa `AGILEFORGE_DB_PATH` hacia una base temporal.
2. Los logs van a la carpeta temporal del sistema, nunca dentro del repo; no borres nada fuera de esa carpeta.
3. Incluye la línea "leído / delegado / logs" en `submit_for_review`.

## Fuentes y licencias
- Redirección de salidas a archivo (filesystem-context) y señales de saturación (context-degradation) adaptadas de `muratcankoylan/Agent-Skills-for-Context-Engineering` (MIT).
- Idea de presupuesto de contexto contrastada con `addyosmani/agent-skills` context-engineering (MIT).
- Versión del usuario `context-sentinel` consultada; se descartan sus cifras de ahorro no verificables.
- Texto redactado de nuevo en español.
