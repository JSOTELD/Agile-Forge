# WSJF y RICE: escalas, ejemplo y trampas

## WSJF (Weighted Shortest Job First)
- Coste del retraso (CoD) = Valor para usuario o negocio + Criticidad temporal + Reducción de riesgo / habilitación de oportunidad.
- WSJF = CoD ÷ Tamaño del trabajo.
- Escala relativa Fibonacci (1, 2, 3, 5, 8, 13, 20). Puntúa columna por columna: en cada columna, la historia más baja vale 1.
- Ejemplo: historia A (valor 8, criticidad 5, riesgo 3, tamaño 5) → 16 ÷ 5 = 3,2. Historia B (valor 5, criticidad 2, riesgo 1, tamaño 2) → 8 ÷ 2 = 4,0. B va antes aunque A "valga más".

## RICE
- Alcance (Reach): personas o eventos por periodo (p. ej. usuarios al trimestre).
- Impacto: 3 masivo, 2 alto, 1 medio, 0,5 bajo, 0,25 mínimo.
- Confianza: 100% alta (datos), 80% media (algo de evidencia), 50% baja (intuición). Por debajo de 50%, investiga antes de puntuar.
- Esfuerzo: personas-mes (o días-agente en AgileForge, siempre la misma unidad).
- RICE = (Alcance × Impacto × Confianza) ÷ Esfuerzo.

## Trampas
- Mezclar métodos en el mismo corte: los números no son comparables.
- Usar puntuaciones absolutas en WSJF: debe ser relativa dentro del lote.
- Alcance inventado: si no hay dato, dilo y baja la confianza.
- Ancla del primero que habla: puntuación independiente antes de discutir.

## Plantilla para `record_decision`
```
title: Priorización sprint <n> por WSJF
context: tabla | historia | valor | criticidad | riesgo | tamaño | WSJF |
decision: orden final y cortes (imprescindible / deseable / después)
consequences: qué sale del sprint, qué riesgo se acepta
status: accepted
```
