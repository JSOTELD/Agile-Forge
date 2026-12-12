---
name: game-design-doc
description: Úsala cuando haya que definir o revisar el diseño de un videojuego o de uno de sus sistemas: pilares, bucle principal, GDD por sistema con fórmulas y parámetros, balance contra objetivos, curva de dificultad y diseño de niveles con ritmo.
title: "Documento de diseño de juego (GDD), balance y niveles"
category: creative
level: Principal
status: active
tags: ["AgileForge","creative","videojuegos","game-design"]
---
<!-- af-audit: familia-10 -->

# Documento de diseño de juego (GDD), balance y niveles

## Cuándo usarla
- Arrancar un concepto de juego o una mecánica nueva.
- Escribir o revisar la especificación de un sistema (combate, economía, progresión, crafteo).
- Diseñar un nivel o revisar su ritmo y dificultad.
- Comprobar el balance de valores antes de un playtest.

No la uses para implementar código (usa `gameplay-engineering`) ni para la trama (usa `story-structure`).

## 1. Pilares y bucle
- **3–5 pilares**, cada uno falsable y que obligue a descartar algo: "el combate se decide en ≤3 golpes" sirve; "divertido" no.
- Para cada pilar anota una función que el juego **no** tendrá por culpa de ese pilar.
- **Fantasía del jugador** en una frase: qué siente y hace, no qué ve.
- **Bucle principal** de 2–4 pasos (p. ej. explorar → luchar → mejorar → explorar). Añade bucle de sesión y de metaprogresión.
- Analiza con MDA: mecánicas (reglas) → dinámicas (lo que emerge al jugar) → estéticas (emoción buscada). Diseña desde la estética hacia la regla.

## 2. GDD por sistema
Un documento por sistema con estas secciones (plantilla en `references/plantilla-gdd.md`):
Resumen · Fantasía · Reglas · Estados · Interacciones con otros sistemas · Fórmulas · Casos límite · Dependencias · Parámetros ajustables · Sensación de juego (*game feel*) · UI/feedback · Criterios de aceptación.
- Toda fórmula lleva variables con unidades, rango válido y un ejemplo numérico resuelto.
- Todo valor ajustable vive en datos (tabla/JSON), no en código, con su valor por defecto y rango seguro.
- Casos límite obligatorios: valor 0, máximo, negativo, empate, desconexión o pausa a mitad.

## 3. Balance contra objetivos
- Define primero el **objetivo**: TTK (tiempo para derrotar), DPS esperado, minutos por nivel, ratio ganancia/gasto.
- Compara cada valor real con su objetivo y marca la desviación (±%). Una métrica sin objetivo se informa como **NO EVALUADA**, nunca como correcta.
- Economía: lista **fuentes** (faucets) y **sumideros** (sinks) de cada recurso; si las fuentes superan a los sumideros sin techo, hay inflación.
- Curva de XP: busca zonas muertas (nada nuevo en N minutos) y picos (subida que duplica el tiempo del nivel anterior).
- Aleatoriedad: declara probabilidades, protección contra rachas (*pity*) y valor esperado. Sin cajas de pago opacas.
- Detalle y tabla de chequeo: `references/balance-y-niveles.md`.

## 4. Curva de dificultad
Marca en el plan: incorporación (enseñar sin texto si es posible), primer fallo esperado, primera sensación de dominio, introducción de cada mecánica (una a la vez: enseñar → practicar → combinar → poner a prueba) y opciones de accesibilidad (asistencias, dificultad ajustable).

## 5. Diseño de niveles
- Documento de nivel: objetivo, mecánicas que enseña o pone a prueba, ruta crítica, rutas opcionales, encuentros, recompensas, puntos de guardado.
- **Gráfica de ritmo**: intensidad 1–5 por tramo; alterna tensión y respiro. Tres tramos seguidos a 5 agotan; tres a 1 aburren.
- Legibilidad: el jugador debe ver el objetivo o una pista de él desde la entrada de cada zona.
- Bloqueo en gris (*greybox*) y prueba antes de arte final.

## Cómo verificar
| Comprobación | Evidencia |
|---|---|
| Pilares falsables con su "no haremos" | Lista de pilares |
| Cada sistema con las 12 secciones | GDD por sistema |
| Fórmulas con ejemplo numérico resuelto | Sección Fórmulas |
| Métricas con objetivo y desviación; sin objetivo = NO EVALUADA | Tabla de balance |
| Gráfica de ritmo por nivel | Tabla tramo/intensidad |
| Criterios de aceptación comprobables en playtest | Lista Given/When/Then |

## Reglas AgileForge
1. **Originalidad y derechos.** No clones juegos existentes ni sus personajes, niveles, nombres o arte. Las técnicas (pilares, MDA, bucles, curvas) son conocimiento común; las obras, no. Las referencias de mercado se citan como comparación, no como copia.
2. **Ética de monetización.** Sin patrones oscuros: nada de presión temporal artificial para pagar, probabilidades ocultas ni mecánicas de azar con dinero real dirigidas a menores. Consulta `legal-frameworks` si hay pagos.
3. La accesibilidad es requisito del diseño, no extra (`accessibility-wcag` para la UI).
4. Antes de `submit_for_review`, adjunta la tabla de "Cómo verificar"; los valores no medidos se declaran NO EVALUADOS.
5. Las decisiones de pilares y alcance se registran con `record_decision`.

## Fuentes y licencias
- Plantillas de GDD por sistema, pilares, curva de dificultad, documento de nivel y chequeo de balance adaptados de `Donchitos/Claude-Code-Game-Studios` (MIT).
- Manifiesto y coherencia de universo de juego contrastados con `alirezarezvani/claude-skills` game-universe-studio (MIT).
- Balanceo por simulación contrastado con `thedivergentai/Game-Dev-Agentic-Skills` (LGPL-3.0): solo inspiración, sin texto copiado.
- MDA (Hunicke, LeBlanc y Zubek, 2004) citado como marco; texto redactado de nuevo en español.
