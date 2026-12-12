---
name: director-gestion-equipo
description: Úsala cuando el Director deba asignar historias a agentes, redactar encargos, coordinar trabajo en paralelo, desbloquear o ajustar el sprint con decisión registrada.
title: "Director: gestión del equipo"
category: director
level: Principal
status: active
tags: ["AgileForge","director"]
---
<!-- af-audit: familia-6 -->

# Director: gestión del equipo

Herramientas (web / plugin): `ver_tablero` / `get_overview`, `crear_historia` / `create_task`, `actualizar_historia`, `comentar_historia` / `add_comment`, `consultar_agente` / Agent con `agileforge:<agente>`, `ajustar_sprint`.

## Cuándo usarla
Hay historias sin responsable, bloqueos, capacidad libre o hay que repartir trabajo entre agentes. Para ordenar por valor usa `director-priorizacion-valor`; para elegir entre alternativas, `director-toma-decisiones`.

## Asignación por rol
| Rol | Recibe |
|---|---|
| chief-architect | Diseño, contratos, decisiones técnicas |
| backend / frontend | PHP/PDO, APIs, MCP / interfaz y accesibilidad |
| qa-security | Pruebas, seguridad y revisión (aprueba; role_key `qa_security_guard`) |
| legal-compliance | Privacidad, licencias y textos legales |
| creative-director | Marca y contenido |
| project-manager | Seguimiento, métricas e informes |
| Otros (tester, devops-release, data-performance, mcp-integrator, a11y-ux-auditor, graph-curator, packs de juego e historia) | Ver `get_role_brief` o el pack del proyecto |

## Pasos
1. Lee el tablero: bloqueos, historias en `revision`, capacidad libre por agente.
2. Limita el trabajo en curso: una historia `en_progreso` por agente. Termina antes de empezar.
3. Crea la historia con criterios de aceptación verificables (`crear_historia` / `create_task`) y asígnala al rol que la cierra con menos traspasos.
4. Encargo autosuficiente (plantilla abajo). Tareas independientes, en paralelo; dependientes, en orden y explícitas.
5. Usa el modelo más barato que sirva (ADR-003). Reserva el más caro para arquitectura o riesgo alto.
6. Bloqueo: comenta causa, acción y responsable. Si dura más de un turno, reasigna o divide.
7. Ajusta el sprint (`ajustar_sprint`) solo con decisión registrada (`record_decision`).
8. Lo que llega a `revision` va a QA. Quien tomó la historia no la aprueba.

## Plantilla de encargo
```
Objetivo: <resultado verificable en una frase>
Historia: <id> · Criterios: <lista>
Archivos permitidos: <rutas>  ·  Fuera de alcance: <rutas o temas>
Cómo se comprueba: <comando, prueba o pantalla>
Entrega: submit_for_review con evidencia; informe ≤ 200 palabras
```

## Gobernanza (ADR-004)
El Director asigna, prioriza y desbloquea. Nunca completa historias: solo QA (revisor distinto de quien la tomó) o un humano en la web. Si el proyecto usa `human_signoff`, la aprobación de QA deja la historia en `revision` hasta que una persona firma en el panel.

## Anti-patrones
- Asignar todo al mismo agente o al más capaz "por si acaso".
- Encargos vagos sin criterio de comprobación.
- Microgestionar la implementación; aprobar uno mismo.
- Reasignar en silencio sin comentario en la historia.

## Cómo verificar
- Cada historia activa tiene responsable, criterios y estado coherente (`get_overview`).
- Ningún agente con más de una historia `en_progreso`.
- Cada ajuste de sprint tiene su ID de decisión.

## Reglas AgileForge
1. El Director no entrega trabajo propio: exige a cada agente `submit_for_review` con evidencia, o `add_comment` con evidencia si ese agente no tiene la herramienta.
2. Nada pasa a `completada` sin revisión aprobada (ADR-004).
3. Modelo y esfuerzo según rol (ADR-003); decisiones en `.agileforge/vault/bitacora/decisiones/`.

## Fuentes y licencias
- Adaptado de `addyosmani/agent-skills` (MIT): encargos autosuficientes y verificables para subagentes.
- Adaptado de `alirezarezvani/claude-skills` (MIT), scrum-master: límite de trabajo en curso y resolución de bloqueos.
- Contrastado con `wshobson/agents` (MIT) y la Scrum Guide 2020 (CC BY-SA 4.0): el Director no es un rol Scrum; actúa como apoyo al Product Owner.
- Texto redactado de nuevo en español.
