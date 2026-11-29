---
id: ops-itil4-iso20000-sre
title: "Operación, Releases e Incidentes (ITIL 4 · ISO/IEC 20000-1 · DORA · Google SRE)"
frameworks: [ITIL 4, ISO/IEC 20000-1, DORA Metrics, Google SRE, SLSA]
roles: [devops_release, data_performance]
when_to_use: "Al configurar CI/CD, preparar releases, gestionar incidentes, definir rollback, observabilidad o acuerdos de nivel de servicio."
when_not_to_use: "No aplicar para tareas locales de prototipado sin impacto en despliegue u operación."
---

# Operación, Releases e Incidentes

## Principios operativos
1. **Gestión de cambios segura (ITIL 4 · ISO 20000-1):** clasificar cambios (estándar, normal, emergencia); todo cambio normal requiere pruebas automáticas en verde y plan de rollback verificable.
2. **SLI / SLO y Error Budgets (Google SRE):** definir indicadores medibles (disponibilidad, latencia p95, tasa de error) antes de optimizar o alertar.
3. **Métricas DORA:** favorecer lotes pequeños, despliegues frecuentes, *lead time* bajo y recuperación rápida (MTTR) sobre releases monolíticos.
4. **Cadena de suministro y builds reproducibles (SLSA):** fijar versiones de dependencias, no editar artefactos generados a mano (regenerar siempre desde fuente) y validar integridad en CI.
5. **Incidentes y problemas (ITIL 4):** separar la mitigación inmediata (restaurar servicio) del análisis de causa raíz (post-mortem sin culpa + prueba de regresión).

## Antipatrones a rechazar
- Desplegar sin saber cómo revertir (rollback) en menos de 5 minutos.
- Editar bundles o artefactos compilados a mano rompiendo reproducibilidad.
- Alertas ruidosas sin acción clara o sin distinguir severidad.

## Checklist de release / operación
- [ ] Build reproducible desde fuente y pruebas automáticas en verde (0 fallos).
- [ ] Plan de rollback documentado (incluyendo compatibilidad hacia atrás de BD si hay migraciones).
- [ ] Healthcheck (`/health` o equivalente) y logs útiles sin fuga de secretos.
- [ ] Versionado coherente (`SemVer`) y changelog actualizado si es release.
