---
id: qa-iso29119-istqb
title: "Ingeniería de Pruebas y Calidad (ISO/IEC/IEEE 29119 · ISTQB · Pirámide y Mutación)"
frameworks: [ISO/IEC/IEEE 29119, ISTQB, Test Pyramid, Mutation Testing]
roles: [tester, qa_security_guard]
when_to_use: "Al diseñar planes de prueba, casos borde, pruebas unitarias/contrato/E2E o auditar cobertura efectiva."
when_not_to_use: "No aplicar para cambios de documentación pura sin comportamiento ejecutable."
---

# Ingeniería de Pruebas y Calidad

## Principios operativos
1. **Diseño sistemático (ISO 29119 · ISTQB):** no probar solo el *happy path*; cubrir particiones de equivalencia, valores límite (0, 1, máx, máx+1, vacío, nulo), transiciones de estado inválidas y permisos insuficientes.
2. **Pirámide pragmática:** mayoría de pruebas rápidas y deterministas (unitarias y de contrato API/MCP), y pocos E2E estables para los flujos críticos de usuario.
3. **Aislamiento total:** cada prueba debe correr contra bases temporales (`AGILEFORGE_DB_PATH` temporal), sin depender de orden de ejecución ni de red externa.
4. **Verificación real de aserciones:** una prueba que nunca falla si rompes la lógica bajo prueba no aporta valor (aplicar verificación por mutación en reglas críticas).

## Antipatrones a rechazar
- Pruebas que mockean el módulo entero bajo prueba y solo verifican el mock.
- `sleep` arbitrarios largos cuando se puede esperar un evento o condición determinista.
- Omitir pruebas de regresión al corregir un bug reportado.

## Checklist de pruebas (DoD)
- [ ] Al menos un caso positivo y un caso negativo/borde por cada nueva regla o endpoint.
- [ ] Todo bug corregido incluye una prueba de regresión que fallaba antes del fix.
- [ ] Pruebas 100% aisladas (BD temporal, sin tocar `data/agileforge.sqlite`).
- [ ] Suite completa en verde (`npm test`, 0 fallos) antes de entregar a revisión.
