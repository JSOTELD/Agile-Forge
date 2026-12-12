# Scrum Guide 2020: chuleta y errores frecuentes

Resumen propio (no es copia) de la Guía Scrum 2020 de Ken Schwaber y Jeff Sutherland, publicada bajo CC BY-SA 4.0 en scrumguides.org.

## Lo que sí existe
| Tipo | Elemento | Nota |
|---|---|---|
| Responsabilidad | Product Owner | Maximiza el valor; ordena el Product Backlog. Una persona, no un comité. |
| Responsabilidad | Scrum Master | Responsable de la eficacia del Scrum Team. |
| Responsabilidad | Developers | Crean el Incremento y el plan del sprint. |
| Evento | Sprint | Duración fija de un mes o menos; contiene a los demás. |
| Evento | Sprint Planning | Máximo 8 h para un sprint de un mes. Responde por qué, qué y cómo. |
| Evento | Daily Scrum | 15 minutos, para los Developers. |
| Evento | Sprint Review | Máximo 4 h para un sprint de un mes. Es una sesión de trabajo, no una demo. |
| Evento | Sprint Retrospective | Máximo 3 h para un sprint de un mes. |
| Artefacto → compromiso | Product Backlog → Product Goal | |
| Artefacto → compromiso | Sprint Backlog → Sprint Goal | |
| Artefacto → compromiso | Incremento → Definition of Done | |

## Errores que la skill debe evitar
- Llamar "ceremonias" a los eventos (la guía 2020 no usa el término).
- Tratar el refinamiento como evento obligatorio con caja de tiempo: es una actividad continua.
- Hablar de "equipo de desarrollo" como subequipo: desde 2020 hay un solo Scrum Team.
- Las "tres preguntas" del Daily Scrum ya no son obligatorias.
- Definition of Ready, puntos de historia, velocidad y burndown son prácticas complementarias útiles, pero no forman parte de Scrum. Preséntalas como tales.

## Mapeo a AgileForge
- Sprint → `start_sprint`. Product Backlog → historias en `backlog`. Sprint Backlog → historias del sprint activo.
- Incremento terminado → historias `completada` tras revisión aprobada (ADR-004).
- Acuerdos de retro → `record_decision` con estado `accepted`.
