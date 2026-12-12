---
name: graphify
title: "Graphify (alias antiguo)"
description: "Úsala solo cuando una tarea o agente antiguo pida la skill graphify (alias ADR-005): redirige a knowledge-graph para consultar el grafo, a /agileforge:grafo para construirlo y a dependency-mapping sin grafo."
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering"]
---
<!-- af-audit: familia-8 -->

# Graphify (alias antiguo)

Este identificador se conserva por compatibilidad: en la base, `graphify` se reasigna a `dependency-mapping` (ADR-005).

- **Consultar el grafo** (`graphify-out/graph.json`): skill `knowledge-graph` (`graphify query`, `graphify path`, `graphify explain`).
- **Construirlo, actualizarlo y exportar la bibliografía a Obsidian:** el Curador de grafos, `/agileforge:grafo`.
- **Sin grafo:** skill `dependency-mapping` (grep y lectura de imports).
- No instales graphify ni sus hooks (`graphify hook install`) desde esta skill: el Curador decide.

## Reglas AgileForge
1. No añadas contenido aquí: el alias solo redirige. Mejoras van a `knowledge-graph` o `dependency-mapping`.
2. Si un agente o pack aún lista `graphify`, señálalo en la entrega para migrarlo.
3. La evidencia de la skill de destino es la que se adjunta en `submit_for_review`.

## Fuentes y licencias
- Alias propio de AgileForge (ADR-005). La skill original de `Graphify-Labs/graphify` (Apache-2.0 / MIT) no se copia: incluye hooks de commit y comandos con red.
- Texto en español del proyecto.
