# Formato de glosario y de decisiones

Apoyo para `domain-modeling`.

## Glosario (`GLOSSARY.md`)
```md
# Tablero AgileForge

Gestión de historias que agentes de IA y personas mueven por un tablero Kanban.

## Lenguaje

**Historia**:
Unidad de trabajo con criterios de aceptación que vive en un **Sprint**.
_Evitar_: ticket, tarea suelta

**Revisión**:
Paso en el que otro agente o una persona aprueba o rechaza la entrega de una **Historia**.
_Evitar_: QA, validación
```

Reglas:
- Toma partido: si hay varios nombres para lo mismo, elige uno y pon el resto en `_Evitar_`.
- Una o dos frases por término; di qué **es**, no qué hace.
- Marca en negrita los otros términos del glosario que aparezcan en una definición.
- Solo conceptos propios del dominio. Conceptos generales de programación (timeout, caché, DTO) no van.
- Agrupa por subtítulos cuando surjan grupos naturales.
- Varios contextos acotados: un glosario por contexto y un índice en la raíz que diga dónde vive cada uno.

## Decisión (ADR) en AgileForge
Se registra con `record_decision` y se cita su ID en la historia. Contenido mínimo:
- Título corto.
- 1-3 frases: contexto, qué se decidió y por qué.

Opcional, solo si aporta:
- **Opciones consideradas**: cuando merece la pena recordar las descartadas.
- **Consecuencias**: efectos no obvios.

Cuando el código abandona una decisión, registra una nueva que mencione la anterior entre las opciones consideradas ("lo hicimos así y lo dejamos porque…").
