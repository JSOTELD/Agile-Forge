---
name: story-structure
description: Úsala cuando haya que escribir, estructurar o revisar una historia (guion, episodio, cutscene, misión narrativa): premisa, actos y beats, escenas con cambio de valor, arcos de personaje y diagnóstico de diálogo con criterios comprobables.
title: "Estructura de historia, escena, personaje y diálogo"
category: creative
level: Principal
status: active
tags: ["AgileForge","creative","narrativa","guion"]
---
<!-- af-audit: familia-10 -->

# Estructura de historia, escena, personaje y diálogo

## Cuándo usarla
- Escribir o reescribir un guion, episodio, cinemática o misión con historia.
- Revisar un borrador (script-editor): detectar escenas que no cambian nada, arcos planos o diálogo explicativo.
- Diseñar personajes o un reparto antes de escribir escenas.

No la uses para el canon del mundo (usa `world-bible`) ni para mecánicas (usa `game-design-doc`).

## 1. Premisa antes que páginas
Antes de escribir, deja por escrito y en este orden:
1. **Logline** (1 frase, ≤35 palabras): protagonista con rasgo + objetivo concreto + obstáculo + lo que está en juego.
2. **Tema** como pregunta abierta, no como moraleja ("¿vale la lealtad más que la verdad?").
3. **Conflicto central**: quién o qué se opone y por qué tiene razón desde su punto de vista.
4. **Final** decidido (aunque cambie): sin final no se puede plantar nada.

## 2. Estructura en actos y beats
- Usa tres actos como armazón: planteamiento (~25 %), confrontación (~50 %), resolución (~25 %). Los porcentajes son guía, no ley.
- Marca como mínimo estos beats y su página o minuto: detonante, primer punto de giro (el protagonista se compromete), punto medio (cambia la naturaleza del objetivo), crisis (peor momento / dilema), clímax, nueva normalidad.
- Cada beat debe ser un **acontecimiento visible**, no un estado de ánimo.
- Complicaciones progresivas: cada obstáculo cuesta más que el anterior. Si dos escenas seguidas tienen la misma intensidad y el mismo valor, sobra una.
- Plantilla de hoja de beats: `references/beats-y-escenas.md`.

## 3. La escena como unidad
Toda escena declara en una línea: **quién quiere qué, qué se lo impide, qué valor cambia** (p. ej. confianza +→−) y **qué sabe el público al salir que no sabía al entrar**.
- Si el valor de entrada y salida es igual, la escena no funciona: córtala, fusiónala o dale un giro.
- Entra tarde, sal pronto. Termina en pregunta o en consecuencia, no en resumen.
- En juegos: la escena interactiva cambia también el estado del jugador (objetivo, recurso, relación).

## 4. Personaje
Ficha mínima (plantilla en `references/personaje-y-dialogo.md`):
- **Deseo** (externo, medible) vs. **necesidad** (interna, la que el arco revela).
- **Defecto o herida** que le impide lograr la necesidad.
- **Arco**: estado inicial → elección clave → estado final. Arco plano válido solo si el personaje cambia a los demás.
- **Voz**: 3 rasgos de habla (registro, longitud de frase, muletilla o tabú).
- Relaciones: cada secundario presiona un lado distinto del protagonista; si dos cumplen la misma función, fusiónalos.

## 5. Diagnóstico de diálogo
Pasa estas pruebas a cada escena con diálogo:
1. **Tapa los nombres**: ¿se sabe quién habla? Si no, la voz no está diferenciada.
2. **Acción bajo la frase**: cada réplica hace algo (pide, esquiva, amenaza, seduce). Si solo informa, reescribe.
3. **Subtexto**: los personajes rara vez dicen lo que quieren de forma literal.
4. **Sin "como ya sabes"**: nadie cuenta a otro lo que ambos saben para informar al público.
5. **Longitud**: réplicas largas solo si el personaje gana o pierde algo al decirlas.
6. **Lectura en voz alta**: lo que no se puede decir de un tirón, se corta.
7. En juegos: líneas de ladrido (*barks*) ≤ 8 palabras y no repetibles en menos de N minutos (fíjalo).

## 6. Revisión de guion (script-editor)
Orden de revisión: estructura → escenas → personajes → diálogo → formato. No pules diálogo de una escena que vas a cortar.
Entrega notas como tabla `ubicación | problema | por qué importa | propuesta`, priorizadas (bloqueante / importante / menor).

## Cómo verificar
| Comprobación | Evidencia |
|---|---|
| Logline ≤35 palabras con los 4 elementos | Texto de la logline |
| Beats marcados con página/minuto | Hoja de beats |
| 100 % de escenas con valor de entrada ≠ salida | Tabla de escenas |
| Prueba de tapar nombres superada | Nota del revisor por personaje |
| 0 casos de "como ya sabes" | Búsqueda en el borrador |

## Reglas AgileForge
1. **Originalidad y derechos.** No recrees tramas, personajes, mundos ni diálogos de obras existentes, ni imites el estilo reconocible de un autor vivo, aunque no copies su texto. No uses personas reales identificables como personajes sin autorización escrita (escala a `legal_counsel`); las figuras públicas solo en contexto factual y sin difamar. Las técnicas (actos, beats, arco, subtexto) son conocimiento común; las obras, no.
2. No cites pasajes de libros de guion: parafrasea la técnica.
3. Documenta logline, hoja de beats y tabla de escenas como artefactos de la tarea.
4. Antes de `submit_for_review`, adjunta la tabla de "Cómo verificar" con evidencia; un criterio sin evidencia es NO EVALUADO, no aprobado.
5. Si falta un dato del brief (público, duración, clasificación por edad), pregúntalo antes de escribir.

## Fuentes y licencias
- Diagnóstico de diálogo, escena y biblia de serie adaptados de `jtydhr88/screenwriting-skills` (MIT). Su NOTICE excluye las citas de libros: no se copian.
- Ficha de personaje y flujo de equipo narrativo contrastados con `Donchitos/Claude-Code-Game-Studios` (MIT).
- Sistema de diálogo contrastado con `thedivergentai/Game-Dev-Agentic-Skills` (LGPL-3.0): solo inspiración, sin texto copiado.
- Técnicas de dominio público del oficio: estructura en tres actos, puntos de giro, escena como cambio de valor.
- Texto redactado de nuevo en español.
