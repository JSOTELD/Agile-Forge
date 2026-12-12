---
name: creative-product-innovator
description: Úsala cuando haya que generar, evaluar y acotar ideas de producto, funcionalidad, juego o proyecto creativo antes de convertirlas en historias de usuario: problema, árbol de oportunidades, divergencia, supuestos de riesgo y prototipo barato.
title: "Innovación creativa de producto"
category: design
level: Principal
status: active
tags: ["AgileForge","design","product","discovery"]
---
<!-- af-audit: familia-10 -->

# Innovación creativa de producto

## Cuándo usarla
Al refinar el backlog, plantear una función nueva, arrancar un concepto de juego o historia, o cuando una idea es vaga ("mejorar el tablero"). Convierte intuiciones en apuestas pequeñas y comprobables.

## Pasos
1. **Problema antes que solución**: "Para [usuario] que [situación], el problema es [dolor] y hoy lo resuelve con [alternativa]". Si no puedes escribirlo, falta investigación.
2. **Árbol de oportunidades**: resultado medible arriba → oportunidades (necesidades o dolores observados) → soluciones → experimentos. Toda solución cuelga de una oportunidad; si no, es una ocurrencia.
3. **Diverge** (10 minutos): al menos 8 ideas, incluidas una radicalmente simple, una que elimine un paso y una que use lo que ya existe.
4. **Diferénciate** con la rejilla Eliminar / Reducir / Aumentar / Crear frente a la alternativa actual (estrategia de océano azul). Al menos un factor en cada columna.
5. **Converge** con una matriz 1–5: valor para el usuario, esfuerzo, riesgo, evidencia. Elige 1–2.
6. **Mapa de supuestos**: lista lo que tiene que ser cierto (deseable, viable, factible, usable). Prioriza los de **alta importancia y poca evidencia** y prueba esos primero.
7. **Reduce a la mínima versión útil**: una pantalla, un flujo, un dato nuevo. Lo demás pasa a "después".
8. **Historia lista**: "Como [rol], quiero [capacidad], para [beneficio]" con 3–5 criterios Given/When/Then y qué queda fuera.
9. **Hipótesis y métrica**: "Creemos que X hará Y; lo sabremos si [métrica] pasa de A a B en [plazo]".
10. **Riesgos**: usabilidad, técnico, legal/privacidad (`legal-frameworks`), accesibilidad (`accessibility-wcag`).
11. **Prototipo barato**: boceto, HTML estático, prototipo en papel o greybox; valida con 3–5 usuarios. Técnicas en `references/descubrimiento.md`.

## Variante para juegos e historias
- Concepto en 2–3 alternativas de una línea (logline jugable o narrativa) antes de elegir.
- Para cada una: fantasía del jugador o del público, bucle principal (juego) o conflicto central (historia), y por qué es distinta.
- Recorta el primer alcance a ≤7 funciones o ≤3 escenas clave.
- Continúa con `game-design-doc` (juego) o `story-structure` (historia).

## Detalles que enamoran
Reserva un hueco para un micro-detalle memorable (una respuesta inesperada, una animación de logro, un texto con personalidad) **después** de cumplir lo básico y sin romper accesibilidad ni rendimiento.

## Anti-patrones
- Saltar a la solución con tecnología de moda.
- Backlog de 40 ideas sin priorizar.
- Funciones "por si acaso".
- Copiar un competidor sin entender su porqué.
- Criterios de aceptación subjetivos ("se ve bien").
- Probar primero el supuesto más fácil en lugar del más arriesgado.

## Cómo verificar
| Comprobación | Evidencia |
|---|---|
| Problema enunciado con alternativa actual | Enunciado |
| Solución enlazada a una oportunidad | Árbol de oportunidades |
| ≥8 ideas y matriz puntuada | Tabla |
| Supuesto más arriesgado identificado y su prueba | Mapa de supuestos |
| Historia con Given/When/Then y exclusiones | Historia |
| Hipótesis con métrica, umbral y plazo | Texto de hipótesis |

## Reglas AgileForge
1. Entrega todo lo de "Cómo verificar" en `submit_for_review`; un criterio sin evidencia es NO EVALUADO.
2. **Originalidad y derechos.** Las referencias de mercado se analizan, no se clonan: ni nombres, ni marcas, ni personajes, ni interfaz copiada.
3. Sin patrones oscuros para mover la métrica (urgencia falsa, cancelación escondida, consentimiento preseleccionado).
4. No inventes datos de usuarios: si no hay evidencia, la columna "evidencia" vale 1 y se dice.
5. Las decisiones de alcance se registran con `record_decision`.

## Fuentes y licencias
- Árbol de oportunidades y mapa de supuestos adaptados de `alirezarezvani/claude-skills` product-discovery (MIT); marco de Teresa Torres citado como referencia.
- Conceptos en 2–3 alternativas y recorte de alcance adaptados de `Donchitos/Claude-Code-Game-Studios` brainstorm (MIT).
- Análisis competitivo contrastado con `wshobson/agents` startup-business-analyst (MIT).
- Rejilla ERRC (Kim y Mauborgne) y micro-detalles tomados como idea de la versión de usuario de esta skill.
- Texto redactado de nuevo en español.
