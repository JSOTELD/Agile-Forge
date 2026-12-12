---
description: Muestra el equipo de agentes de AgileForge con su modelo, esfuerzo y especialidad.
argument-hint: "[agente]"
---

Muestra esta tabla tal cual (si `$ARGUMENTS` nombra un agente, solo su fila y su descripción). No llames a herramientas.

| agente | role_key | modelo | esfuerzo | especialidad |
|---|---|---|---|---|
| director | — | gemini-4-argon | high | Decide, prioriza y delega (`agileforge:director` o `/agileforge:director`) |
| chief-architect | lead_architect | gemini-4-argon | high | Arquitectura, dependencias, refactors, ADR técnicos |
| qa-security | qa_security_guard | gemini-4-hydrogen | high | Audita la DoD y dictamina; único que aprueba |
| backend | backend_architect | gemini-4-hydrogen | medium | API REST, SQL/PDO, seguridad del servidor |
| frontend | frontend_master | gemini-4-hydrogen | medium | UI, responsive, accesibilidad |
| creative-director | creative_director | gemini-3.8-flash | medium | Ideas de producto y dirección visual |
| legal-compliance | legal_counsel | gemini-3.8-flash | low | Privacidad y términos (orientativo, no asesoría profesional) |
| project-manager | project_manager | gemini-3.8-flash | low | Sprint, daily, historias, reuniones |
| tester | — | gemini-4-argon | high | Tester (v0, experimental): encuentra fallos y los demuestra con pruebas en un entorno desechable; no arregla ni aprueba (`/agileforge:probar`) |
| graph-curator | — | gemini-4-hydrogen | medium | Curador de grafos (v0, experimental): con graphify mantiene el grafo que consultan los agentes y un vault de Obsidian como bibliografía; no edita código ni toca historias (`/agileforge:grafo`) |

**Equipo de videojuegos** (se llaman igual, con `agileforge:<agente>`; el equipo activo del proyecto se elige en el panel, en Opciones → Equipo de trabajo):

| agente | role_key | modelo | esfuerzo | especialidad |
|---|---|---|---|---|
| game-tech-lead | game_tech_lead | gemini-4-argon | high | Arquitectura del juego, motor, presupuesto de rendimiento y ADR técnicos |
| game-designer | game_designer | gemini-4-hydrogen | high | Mecánicas, bucle de juego, economía y balance (GDD) |
| gameplay-programmer | gameplay_programmer | gemini-4-hydrogen | high | Controles, físicas, cámaras y sistemas jugables |
| graphics-programmer | graphics_programmer | gemini-4-hydrogen | high | Render, shaders y rendimiento de GPU |
| game-ai-programmer | game_ai_programmer | gemini-4-hydrogen | high | Comportamiento de enemigos y NPC, navegación |
| network-programmer | network_programmer | gemini-4-hydrogen | high | Multijugador, sincronización y autoridad del servidor |
| level-designer | level_designer | gemini-4-hydrogen | medium | Niveles, ritmo y curva de dificultad |
| narrative-designer | narrative_designer | gemini-3.8-flash | medium | Historia, diálogos y misiones |
| technical-artist | technical_artist | gemini-4-hydrogen | medium | Flujo de assets, materiales, animación y VFX |
| audio-designer | audio_designer | gemini-3.8-flash | medium | Efectos, música adaptativa y mezcla |
| game-ui-programmer | game_ui_programmer | gemini-4-hydrogen | medium | HUD, menús, mando y accesibilidad del juego |
| game-tester | game_tester | gemini-4-hydrogen | high | Pruebas de juego, regresiones y fallos reproducibles |

**Producción de historias e imagen** (equipo propio y parte del estudio de videojuegos):

| agente | role_key | modelo | esfuerzo | especialidad |
|---|---|---|---|---|
| story-producer | story_producer | gemini-4-hydrogen | high | Plan de la historia, entregas, dependencias y coherencia entre áreas |
| screenwriter | screenwriter | gemini-4-hydrogen | high | Guion de escenas, cinemáticas, cómics y vídeos |
| worldbuilder | worldbuilder | gemini-3.8-flash | medium | Biblia del mundo: lugares, culturas, reglas y cronología |
| character-writer | character_writer | gemini-3.8-flash | medium | Fichas, motivaciones, arcos y relaciones de personajes |
| dialogue-writer | dialogue_writer | gemini-3.8-flash | medium | Diálogos naturales, con subtexto y listos para voz |
| script-editor | script_editor | gemini-4-hydrogen | high | Continuidad, ritmo, estilo y corrección de textos |
| image-designer | image_designer | gemini-4-hydrogen | high | Ilustraciones, portadas, iconos, SVG y prompts de imagen |
| concept-artist | concept_artist | gemini-4-hydrogen | medium | Guía visual de personajes, entornos y objetos |
| storyboard-artist | storyboard_artist | gemini-4-hydrogen | medium | Planos, encuadres, viñetas y lista de tomas |
| motion-designer | motion_designer | gemini-4-hydrogen | medium | Animación 2D, títulos, transiciones y montaje |
| voice-director | voice_director | gemini-3.8-flash | medium | Casting, guion de grabación, narración y subtítulos |
| localization-specialist | localization_specialist | gemini-4-hydrogen | medium | Traducción, adaptación cultural y glosario |

Añade una línea: para cambiar modelo o esfuerzo, ver la sección "Agentes" del README del plugin (por delegación, variables `CLAUDE_CODE_SUBAGENT_MODEL` / `CLAUDE_CODE_EFFORT_LEVEL`, o editando el frontmatter en un clon local).
