---
name: domain-modeling
description: Úsala cuando debas traducir una necesidad de negocio en entidades, estados y reglas antes de crear tablas, endpoints o historias, o cuando aparezcan términos ambiguos que haya que fijar en el glosario o en una decisión (ADR).
title: "Modelado de dominio"
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering","dominio"]
---
<!-- af-audit: familia-4 -->

# Modelado de dominio

Disciplina activa: no solo leer el glosario, sino retar términos, inventar escenarios límite y dejar escrito lo que se decide en cuanto se decide.

## Cuándo usarla
Antes de tocar el esquema o la API, cuando la historia introduce conceptos nuevos o reglas de negocio (estados, permisos, cálculos), y cuando alguien usa una palabra con dos significados.

## Pasos
1. **Lenguaje común**: extrae sustantivos (entidades), verbos (comandos) y reglas ("solo si…", "nunca…") de la historia y sus criterios de aceptación. Un concepto, un nombre, igual en código, BD y UI.
2. **Reta los términos**:
   - si un término choca con el glosario, dilo en el momento ("el glosario define *cancelar* como X; aquí parece Y");
   - si es vago o sobrecargado ("cuenta": ¿usuario o proyecto?), propone el término canónico.
3. **Contrasta con el código**: cuando alguien afirma cómo funciona algo, comprueba que el código coincide (`grep`, `knowledge-graph`). Si no, señala la contradicción con `ruta:línea`.
4. **Entidad o valor**: identidad propia (historia, sprint) frente a valor sin identidad (prioridad, rango de fechas).
5. **Ciclo de vida como máquina de estados**: estados, transiciones permitidas, quién las dispara y qué invariantes se cumplen. Ejemplo: `completada` solo por revisión aprobada o humano web.
6. **Invariantes en un único lugar** (función de dominio), no repartidas por endpoints.
7. **Relaciones y cardinalidades** (1-N, N-N con tabla intermedia) y quién es dueño del dato.
8. **Escenarios límite inventados** para forzar precisión: vacío, duplicado, concurrencia (dos agentes toman la misma historia), borrado con dependientes, cambio de estado a mitad de revisión.
9. Solo entonces pasa a esquema (`database-optimization`) y contrato (`api-design-patterns`).

## Glosario
- Créalo de forma perezosa, cuando se resuelva el primer término: `GLOSSARY.md` en la raíz o la ruta que ya use el proyecto.
- Actualízalo en el momento en que se fija un término, no al final.
- Solo definiciones del dominio: nada de detalles de implementación, tareas ni decisiones técnicas.
- Formato por término y ejemplo: `references/glosario-y-adr.md`. Lista opcional de sinónimos *a evitar*.

## Decisiones (ADR): con mesura
Propón registrar una decisión solo si se cumplen las tres condiciones:
1. **Difícil de revertir**: cambiar de idea luego cuesta de verdad.
2. **Sorprendente sin contexto**: alguien futuro preguntaría "¿por qué así?".
3. **Fruto de un compromiso real**: había alternativas genuinas.
Si falta una, no hay ADR. En AgileForge se registra con `record_decision`, no como archivo suelto.

## Anti-patrones
- Modelar desde las pantallas o las columnas en vez de las reglas.
- Estados implícitos en banderas booleanas combinadas (`is_done`, `is_locked`).
- El mismo concepto con tres nombres distintos.
- Reglas validadas solo en el frontend.
- Usar el glosario como borrador o especificación técnica.

## Cómo verificar
- Glosario breve (términos nuevos o cambiados) y tabla de transiciones: estado origen, evento, estado destino, quién.
- Una prueba o script que intente una transición prohibida y muestre el rechazo.
- Lista de contradicciones código/discurso encontradas y cómo se resolvieron.

## Reglas AgileForge
1. Revisa `list_decisions` antes de proponer: no re-litigues un ADR sin una fricción real y explícita.
2. Las decisiones que cumplen las tres condiciones van a `record_decision` con su ID en la historia.
3. Referencia glosario, tabla de transiciones y prueba de rechazo en `submit_for_review`.

## Fuentes y licencias
- Retar términos, contrastar con el código, glosario perezoso y regla de tres condiciones para ADR adaptados de `mattpocock/skills` domain-modeling (MIT).
- Base AgileForge previa (máquina de estados, invariantes, casos límite) conservada.
- Texto redactado de nuevo en español.
