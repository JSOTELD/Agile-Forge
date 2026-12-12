---
name: agile-project-manager
description: Úsala cuando debas planificar un sprint, refinar y dividir historias, mantener el tablero al día, medir el flujo o facilitar un evento Scrum (planning, daily, review, retro).
title: "Gestión ágil de proyecto"
category: agile
level: Principal
status: active
tags: ["AgileForge","agile","scrum"]
---
<!-- af-audit: familia-6 -->

# Gestión ágil de proyecto

## Cuándo usarla
Sprint Planning, refinamiento del Product Backlog, Daily Scrum, Sprint Review, Sprint Retrospective, informes de estado y salud del flujo. No la uses para decidir prioridad de negocio (eso es `director-priorizacion-valor`) ni para registrar arquitectura (`director-toma-decisiones`).

## Vocabulario Scrum (Guía 2020, no inventes otros)
- **Responsabilidades:** Product Owner, Scrum Master, Developers. No hay "jefe de proyecto" dentro del Scrum Team; en AgileForge el project-manager facilita y mide, no manda.
- **Eventos:** Sprint (contenedor), Sprint Planning, Daily Scrum (15 min), Sprint Review, Sprint Retrospective. El refinamiento es una actividad continua, no un evento. No uses "ceremonias".
- **Artefactos y compromisos:** Product Backlog → Product Goal; Sprint Backlog → Sprint Goal; Incremento → Definition of Done.
- Detalle y errores comunes en `references/scrum-2020.md`.

## Pasos
1. Estado real primero: `get_overview` (MCP) o `ver_tablero` (web). Nunca planifiques de memoria.
2. **Refinamiento (Definition of Ready):** historia "Como <rol> quiero <acción> para <valor>", 3-5 criterios de aceptación verificables (Gherkin si ayuda), dependencias anotadas, estimación. Si no cabe en ~1 día de un agente, divídela (INVEST).
3. **Sprint Planning:** responde por qué (Sprint Goal en una frase ligada al Product Goal), qué (historias ordenadas por valor y dependencias) y cómo (primeras tareas). Capacidad = disponibilidad real menos 15-20% de margen (práctica complementaria, no Scrum); usa la media de las últimas 3 velocidades, no la mejor.
4. **Daily Scrum:** solo progreso hacia el Sprint Goal y bloqueos. Una historia `en_progreso` por agente; bloqueos visibles con `add_comment` y responsable.
5. **Sprint Review:** el equipo y los stakeholders inspeccionan el resultado y el avance hacia el Product Goal y adaptan el Product Backlog. La DoD se verifica antes, en `revision`, con `review_task` y evidencia (prueba, captura, comando). `completada` solo por gobernanza: revisión aprobada por QA distinta de quien la tomó, o humano en la web. Si el proyecto usa `human_signoff`, la aprobación de QA deja la historia en `revision` hasta que una persona firma en el panel.
6. **Retrospectiva:** formato corto (mantener / cambiar / probar, o 4Ls). Máximo 3 acciones, cada una con responsable, fecha y métrica. Revisa primero las acciones de la retro anterior. Regístralas con `record_decision` y crea una historia en `backlog` por acción para que entre en el siguiente Sprint Backlog.
7. **Informe de estado** ≤ 150 palabras: avance hacia el Sprint Goal, riesgos, siguiente paso.

## Salud del flujo (umbrales orientativos)
| Métrica | Sana | Acción si falla |
|---|---|---|
| Compromiso cumplido (puntos hechos / comprometidos) | ≥ 85% | Reducir compromiso al promedio real |
| Variación de velocidad (CV, 3+ sprints) | < 20% | Revisar tamaño de historias |
| Cambio de alcance a mitad de sprint | < 15% | Registrar cada cambio con decisión |
| Historias en `revision` más de un turno | 0 | Pedir revisión a QA |
| Acciones de retro cumplidas | ≥ 70% | Si < 60%, solo 1-2 acciones la próxima vez |

## Anti-patrones
- Historias de "hacer todo el módulo"; sprint sin Sprint Goal.
- Tablero desactualizado respecto del trabajo real.
- Cambiar alcance del sprint sin `record_decision`.
- Marcar completada sin evidencia o aprobarse uno mismo.
- Usar la velocidad para comparar agentes o equipos.

## Cómo verificar
- Cada historia nueva tiene criterios, estimación y responsable (`get_task`).
- Resumen del tablero antes y después con conteos por estado.
- Sprint Goal escrito y acuerdos de retro con ID de decisión.

## Reglas AgileForge
1. Estados válidos: `backlog`, `en_progreso`, `revision`, `completada`. No inventes otros.
2. Entrega con `submit_for_review` adjuntando evidencia (conteos, IDs de decisión). Si tu agente no tiene esa herramienta, deja la evidencia con `add_comment` y pide revisión.
3. Nunca marques `completada` tu propio trabajo (ADR-004).
4. Reuniones con `start_meeting` / `add_meeting_turn` / `close_meeting`: agenda de 3 puntos y cierre con tareas.

## Fuentes y licencias
- Scrum Guide 2020 (Schwaber y Sutherland, CC BY-SA 4.0): vocabulario de responsabilidades, eventos y compromisos, citado sin copiar texto.
- Adaptado de `alirezarezvani/claude-skills` (MIT), skill scrum-master: umbrales de salud del flujo y retro.
- Adaptado de `phuryn/pm-skills` (MIT), sprint-plan y retro: margen 15-20%, Definition of Ready, acciones con responsable y métrica.
- Contrastado con `anthropics/knowledge-work-plugins` (Apache-2.0), sprint-planning, y la versión del usuario en `~/.claude/skills/agile-project-manager`.
- Texto redactado de nuevo en español.
