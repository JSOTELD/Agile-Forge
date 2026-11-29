---
id: data-iso25012-perf
title: "Calidad de Datos y Rendimiento (ISO/IEC 25012 · ISO/IEC 25023 · DAMA-DMBOK · USE/RED)"
frameworks: [ISO/IEC 25012, ISO/IEC 25023, DAMA-DMBOK, USE Method, RED Method]
roles: [data_performance, backend_architect]
when_to_use: "Al diseñar tablas, índices, migraciones de datos, consultas lentas, cachés o diagnósticos de latencia/memoria."
when_not_to_use: "No aplicar para cambios simples que no afectan consultas, volúmenes ni rutas calientes."
---

# Calidad de Datos y Rendimiento

## Principios operativos
1. **Calidad de datos (ISO/IEC 25012):** garantizar exactitud, completitud, consistencia, actualidad y trazabilidad; validar invariantes con constraints (`UNIQUE`, `NOT NULL`, transacciones ACID).
2. **Medir antes de optimizar (ISO/IEC 25023):** capturar línea base (latencia p50/p95/p99, plan de ejecución `EXPLAIN QUERY PLAN`, consumo de memoria) antes y después del cambio.
3. **Métodos USE y RED:** revisar Utilización, Saturación y Errores en recursos (CPU/disco/locks SQLite) y Rate, Errors y Duration en endpoints.
4. **Migraciones idempotentes:** toda migración de datos/esquema debe poder re-ejecutarse sin corromper ni duplicar registros, con respaldo previo sobre bases existentes.

## Antipatrones a rechazar
- Consultas N+1 dentro de bucles sobre listados.
- Optimizar código en frío sin evidencia de cuello de botella real.
- Mezclar pruebas destructivas con la base de datos de producción/desarrollo real.

## Checklist de datos y rendimiento
- [ ] Índices adecuados creados para filtros y ordenamientos frecuentes (sin sobre-indexar escrituras).
- [ ] Transacciones atómicas (`BEGIN IMMEDIATE` en SQLite) en operaciones de lectura-modificación-escritura.
- [ ] Sin consultas N+1 ni cargas sin `LIMIT` en endpoints de listado.
- [ ] Línea base y mejora medidas cuando la historia sea de rendimiento.
