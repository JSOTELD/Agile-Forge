---
id: gov-cobit-iso38500
title: "Gobernanza TI, Valor y RACI (COBIT 2019 · ISO/IEC 38500 · WSJF/RICE)"
frameworks: [COBIT 2019, ISO/IEC 38500, WSJF, RICE, OKRs]
roles: [director, project_manager]
when_to_use: "Al priorizar backlog, aprobar inversiones técnicas, definir responsabilidades entre agentes o resolver conflictos de alcance/riesgo."
when_not_to_use: "No aplicar en correcciones menores de código, typos o tareas ya aprobadas sin impacto estratégico."
---

# Gobernanza TI, Valor y RACI

## Principios operativos
1. **Alineación valor–riesgo–recursos (COBIT / ISO 38500):** toda iniciativa debe declarar qué objetivo de negocio mueve, qué riesgo mitiga o introduce y cuál es su costo/esfuerzo estimado.
2. **Separación de deberes:** quien diseña o implementa no aprueba su propia entrega crítica (en AgileForge: autor ≠ revisor QA ≠ firma humana).
3. **Priorización cuantificable:** usar **WSJF** (`(Valor + Urgencia + Reducción de Riesgo) / Esfuerzo`) o **RICE** cuando haya empate entre historias de misma prioridad.
4. **RACI explícito:** cada entrega relevante define un único **A**ccountable (responsable final), uno o más **R**esponsible (ejecutores), **C**onsulted y **I**nformed.

## Antipatrones a rechazar
- Abrir trabajo en paralelo sin dueño claro ni criterio de éxito medible.
- Aceptar deuda técnica o riesgos de seguridad sin registrar un ADR con responsable y fecha de revisión.
- Priorizar por urgencia percibida ignorando dependencias bloqueantes (`depends_on`).

## Checklist de decisión (DoD de gobernanza)
- [ ] Objetivo de valor y métrica de éxito claros en 1–2 frases.
- [ ] Riesgos principales identificados con mitigación o aceptación documentada en ADR.
- [ ] Rol ejecutor (`assigned_to`) y revisor independiente definidos sin conflicto de interés.
- [ ] Dependencias bloqueantes declaradas antes de comprometer la historia al sprint.
