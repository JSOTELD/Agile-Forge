---
name: director-priorizacion-valor
description: Úsala cuando el Director deba ordenar el backlog o el sprint por valor, comparar historias con WSJF o RICE, recortar alcance o justificar un cambio de prioridad.
title: "Director: priorización por valor"
category: director
level: Principal
status: active
tags: ["AgileForge","director","priorizacion"]
---
<!-- af-audit: familia-6 -->

# Director: priorización por valor

Herramientas (web / plugin): `ver_tablero` / `get_overview`, `ver_historia` / `get_task`, `actualizar_historia`, `ajustar_sprint`, `registrar_decision` / `record_decision`.

## Cuándo usarla
Antes de un Sprint Planning, al entrar trabajo nuevo a mitad de sprint o cuando hay más candidatas que capacidad. El Product Owner (o el humano) tiene la última palabra sobre el orden.

## Elige el método
| Situación | Método | Fórmula |
|---|---|---|
| Backlog técnico con fechas o riesgos | **WSJF** | (Valor usuario/negocio + Criticidad temporal + Reducción de riesgo / habilitación) ÷ Tamaño |
| Funcionalidades con alcance medible | **RICE** | (Alcance × Impacto × Confianza) ÷ Esfuerzo |
| Pocas historias, poca información | Rápido AgileForge | (Valor + Urgencia) ÷ Esfuerzo, escala 1-5 |

Escalas, ejemplos y trampas en `references/wsjf-rice.md`.

## Pasos
1. Parte del tablero actual, del Product Goal y del Sprint Goal.
2. Elige un método y úsalo para todas las candidatas del mismo corte. No mezcles.
3. Puntúa con escalas relativas (Fibonacci 1, 2, 3, 5, 8, 13, 20 en WSJF; en cada columna, el menor vale 1). Si consultas a varios agentes, que puntúen por separado antes de comparar.
4. Ajustes obligatorios: sube lo que desbloquea a otros y lo legal o de seguridad con fecha. Anótalo como criterio, no como excepción oculta.
5. Ordena en tres cortes: imprescindible (entra), deseable (si hay margen), después (backlog).
6. Respeta capacidad: 15-20% de margen; trabajo en curso antes que empezar nuevo.
7. Recorta alcance dividiendo (primero la rebanada mínima con valor) en lugar de añadir plazo.
8. Aplica con `actualizar_historia` / `ajustar_sprint` y registra el criterio con `record_decision` (tabla de puntuaciones en `context`). Comunica el cambio en una línea.

## Gobernanza (ADR-004)
El Director ordena y asigna, nunca marca `completada`. Si el proyecto usa `human_signoff`, la aprobación de QA deja la historia en `revision` hasta que una persona firma en el panel.

## Anti-patrones
- Priorizar por quién lo pidió o por novedad; todo "alta".
- Puntuaciones absolutas infladas (todo 13) o confianza 100% sin datos.
- Meter trabajo nuevo sin sacar otro del sprint.
- Cambiar el orden a mitad de una historia sin registrarlo.
- Tratar la fórmula como verdad: es una conversación estructurada, no un oráculo.

## Cómo verificar
- El tablero refleja el orden nuevo.
- Existe una decisión con el método, la tabla de puntuaciones y los ajustes aplicados.
- La suma de esfuerzo del corte "imprescindible" cabe en la capacidad con margen.

## Reglas AgileForge
1. Toda repriorización deja `record_decision` con estado `accepted` (o `proposed` si espera al humano).
2. Si la priorización es tu entregable, adjunta la tabla con `submit_for_review`; si tu agente no tiene esa herramienta, usa `add_comment` en la historia afectada.
3. Seguridad y cumplimiento legal con fecha no compiten por puntuación: van al corte imprescindible.

## Fuentes y licencias
- WSJF según Scaled Agile Framework (Reinertsen, coste del retraso); fórmula citada, sin copiar texto.
- RICE según Intercom (Sean McBride); escalas tomadas de `alirezarezvani/claude-skills` (MIT), product-manager-toolkit.
- Adaptado de `phuryn/pm-skills` (MIT), prioritization-frameworks: votación independiente y comparación de métodos.
- Contrastado con `anthropics/knowledge-work-plugins` (Apache-2.0), product-management.
- Texto redactado de nuevo en español.
