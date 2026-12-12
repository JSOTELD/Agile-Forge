---
name: director-toma-decisiones
description: Úsala cuando el Director deba elegir entre alternativas técnicas, de alcance o de riesgo y dejar la decisión registrada como ADR con record_decision.
title: "Director: toma de decisiones"
category: director
level: Principal
status: active
tags: ["AgileForge","director","adr"]
---
<!-- af-audit: familia-6 -->

# Director: toma de decisiones

Herramientas (web / plugin): `ver_tablero` / `get_overview`, `ver_historia` / `get_task`, `registrar_decision` / `record_decision`, `list_decisions`, `comentar_historia` / `add_comment`, `consultar_agente` / Agent con `agileforge:<agente>`.

## Cuándo registrar (y cuándo no)
Registra si la decisión afecta a arquitectura, datos, seguridad, coste, alcance del sprint, un proveedor o una licencia, o si alguien preguntará "¿por qué hicimos esto?" dentro de un mes. No registres detalles de implementación locales ni preferencias de estilo ya cubiertas por un estándar.

## Pasos
1. Mira el estado real (`get_overview`) y las decisiones previas (`list_decisions`). No contradigas una aceptada sin decirlo.
2. Formula la pregunta en una frase, con plazo y quién se ve afectado.
3. Clasifica: **reversible y barata** (puerta de doble sentido) → decide ya con lo que sabes. **Irreversible, cara, legal o de seguridad** (puerta de un sentido) → contrasta primero. Metáfora de las puertas de uno y dos sentidos: Jeff Bezos, carta a accionistas de Amazon, 2015.
4. Lista 2-3 alternativas reales (incluida "no hacer nada") con coste, riesgo, reversibilidad y qué haría falta para cambiar de opinión.
5. Consulta solo al especialista que aporte (arquitectura, QA, legal); pide respuesta ≤ 150 palabras. Lo legal no sustituye asesoría profesional.
6. Decide: opción elegida, motivo, consecuencias positivas y negativas, quién actúa.
7. Registra con `record_decision` (plantilla abajo) y comenta en la historia afectada con el ID.

## Plantilla ADR para `record_decision`
| Campo | Contenido mínimo |
|---|---|
| `title` | Verbo + objeto: "Usar SQLite WAL para el tablero" (≥ 5 caracteres) |
| `context` | Problema, restricciones, alternativas consideradas (≥ 10) |
| `decision` | Qué se hace y por qué esta y no las otras (≥ 10) |
| `consequences` | Lo que mejora, lo que empeora, deuda aceptada, cómo revertir (≥ 10) |
| `status` | `proposed` · `accepted` · `rejected` · `deprecated` |

Ciclo de vida y cómo sustituir una decisión: `references/adr.md`.

## Gobernanza (ADR-004)
El Director nunca marca historias `completada`: solo una revisión aprobada por QA (distinta de quien las tomó) o un humano en la web. Si el proyecto usa `human_signoff`, la aprobación de QA deja la historia en `revision` hasta que una persona firma en el panel. El Director asigna, prioriza y desbloquea.

## Anti-patrones
- Decidir sin leer el tablero ni las decisiones previas.
- Una sola alternativa ("no había otra").
- Consecuencias solo positivas.
- Editar una decisión aceptada en lugar de sustituirla.
- Reabrir lo decidido sin dato nuevo; codificar en lugar de delegar.

## Cómo verificar
- La decisión aparece en `list_decisions` con ID, estado y las cuatro secciones completas.
- La historia afectada tiene un comentario con ese ID.
- Si sustituye otra, la nueva dice "Sustituye a <ID>"; deprecar la antigua requiere edición humana (la API de decisiones solo admite GET y POST).

## Reglas AgileForge
1. Decisiones en `.agileforge/vault/bitacora/decisiones/`; nunca borres una, se deprecan (lo hace un humano en el panel; el MCP no puede editarlas).
2. Si la decisión es tu entregable, adjunta su ID con `submit_for_review`; si tu agente no tiene esa herramienta, déjalo con `add_comment`.
3. ADR-003 (modelo y esfuerzo por rol) y ADR-004 (gobernanza) no se cambian sin decisión nueva aceptada por un humano.

## Fuentes y licencias
- Adaptado de `wshobson/agents` (MIT), architecture-decision-records: cuándo escribir un ADR y ciclo de vida.
- Formato de Michael Nygard (contexto, decisión, consecuencias); inspiración en `joelparkerhenderson/architecture-decision-record` (licencia sin declarar en GitHub: solo ideas, sin texto).
- Adaptado de `addyosmani/agent-skills` (MIT): documentar el porqué y las alternativas.
- Puertas de uno y dos sentidos: Jeff Bezos, carta a accionistas de Amazon (2015); solo la idea.
- Texto redactado de nuevo en español.
