---
name: world-bible
description: Úsala cuando haya que construir o mantener el canon de un mundo de ficción o de juego: reglas del mundo, facciones, cronología, glosario y registro de continuidad, y cuando haya que detectar contradicciones entre episodios, misiones o assets.
title: "Biblia de mundo y control de continuidad"
category: creative
level: Principal
status: active
tags: ["AgileForge","creative","narrativa","worldbuilding"]
---
<!-- af-audit: familia-10 -->

# Biblia de mundo y control de continuidad

## Cuándo usarla
- Crear el mundo de una historia, serie o juego antes de escribir escenas o niveles.
- Añadir lugares, facciones o hechos al canon existente.
- Revisar un guion, misión o asset buscando contradicciones con lo ya establecido.

Para la trama y los personajes usa `story-structure`; para mecánicas, `game-design-doc`.

## 1. Principios
- **Construye solo lo que la historia o el juego usan**, más una capa de profundidad. El resto es "por definir", no relleno.
- Cada elemento del mundo debe generar conflicto o elecciones; si no afecta a nadie, sobra.
- **Reglas con coste**: toda capacidad especial (magia, tecnología, poder) tiene límite, precio y consecuencia. Sin coste no hay tensión.
- Coherencia interna antes que realismo.

## 2. Estructura de la biblia
Un documento raíz y archivos por tema (plantillas en `references/plantillas-canon.md`):
1. **Premisa del mundo** (3 frases) y tono.
2. **Reglas del mundo**: numeradas, con límite y coste. Marca cada una como *fija* o *negociable*.
3. **Geografía y lugares**: qué pasa en cada uno y por qué importa a la historia o al jugador.
4. **Facciones**: objetivo, recursos, método, líder, relación con las demás (aliada / rival / enemiga) y qué ofrece al jugador.
5. **Cronología**: eventos con fecha interna, causa y consecuencia visible hoy.
6. **Glosario**: término, definición, quién lo usa, término prohibido equivalente (para evitar sinónimos que confunden).
7. **Personajes canónicos**: enlace a sus fichas, no duplicar.

## 3. Canon y niveles de verdad
Etiqueta cada hecho:
- **Canon**: publicado o aprobado. Cambiarlo requiere decisión registrada.
- **Provisional**: en uso en borradores.
- **Leyenda**: lo que los personajes creen, puede ser falso.
- **Por definir**: hueco consciente.

## 4. Control de continuidad
- Mantén un **registro de continuidad**: hecho, fuente (episodio/misión/escena), fecha de alta, estado.
- Al revisar un texto nuevo, extrae nombres propios, fechas, distancias, edades, reglas usadas y compáralos con el registro.
- Cada contradicción se informa como `hecho nuevo | hecho canónico | fuente de ambos | propuesta (corregir texto / retcon con decisión)`.
- Los retcon (cambios de canon) se registran con `record_decision`, con su motivo y lo que afecta.
- En juegos: nombres de lugares y objetos idénticos en texto, UI, audio y archivos de localización.

## Cómo verificar
| Comprobación | Evidencia |
|---|---|
| Toda regla especial con límite y coste | Sección Reglas |
| Facciones con objetivo y relaciones | Tabla de facciones |
| Cronología con causa y consecuencia | Tabla de cronología |
| Glosario sin sinónimos en conflicto | Búsqueda de términos prohibidos = 0 |
| Texto nuevo contrastado con el registro | Lista de contradicciones (o "0 encontradas" con método) |

## Reglas AgileForge
1. **Originalidad y derechos.** No recrees mundos, facciones, nombres ni mitologías propietarias de obras existentes. Las mitologías y la historia de dominio público se pueden usar con respeto cultural y documentando la fuente; los mundos de franquicias, no. No imites el estilo de autores vivos ni bases personajes en personas reales identificables sin autorización; las figuras públicas solo en contexto factual y sin difamar.
2. Evita estereotipos dañinos al crear culturas; si una cultura se inspira en una real, documenta la inspiración y pide revisión.
3. La biblia vive en el repositorio o la memoria del proyecto; no dupliques canon en varias tareas.
4. Antes de `submit_for_review`, adjunta la tabla de "Cómo verificar" y el registro de continuidad actualizado.

## Fuentes y licencias
- Biblia de serie y motor de historia adaptados de `jtydhr88/screenwriting-skills` (MIT); sin citas de libros.
- Diseño de facciones y chequeo de coherencia adaptados de `Donchitos/Claude-Code-Game-Studios` (MIT).
- Manifiesto de universo de juego contrastado con `alirezarezvani/claude-skills` game-universe-studio (MIT).
- Texto redactado de nuevo en español.
