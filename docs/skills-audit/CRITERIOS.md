# Criterios aprobados para mejorar las skills de AgileForge

Aprobados por el usuario el 2026-12-12. Aplican a las 10 familias de skills del plugin (`plugin/agileforge/skills/`).

## A. Filtro de entrada de un repositorio externo

1. **Licencia permisiva:** MIT, Apache-2.0, BSD o CC-BY. Sin licencia = solo inspiración; no se copia texto.
2. **Actividad:** commit en los últimos 12 meses y unas 50 estrellas o más (o autor reconocido).
3. **Seguridad (obligatoria):**
   - Clonar en cuarentena: `git -c core.symlinks=true clone --depth 1 --filter=blob:limit=2m <url> <scratchpad>/quarantine/<owner>__<repo>`.
   - **Nunca ejecutar** código del repo. Solo `node bin/skill-audit.mjs <carpeta-skill>`, con la ruta como argumento.
   - Leer a mano todo script y hook. Rechazar lo que use red, envíe telemetría, borre fuera del proyecto o lea secretos.
   - Buscar malware e inyección de prompt o de datos. Un `BLOCK` se revisa a mano antes de descartar o aceptar.
4. **Tamaño:** unos 5 MB o menos, salvo justificación.

## B. Rúbrica (0–3 por ítem, máximo 24)

| Ítem | 0 | 3 |
|---|---|---|
| Disparo | No dice cuándo usarla | Disparadores claros en `description` |
| Accionable | Generalidades | Pasos concretos con valores |
| Verificable | Sin comprobación | Comando, prueba o captura que demuestra el resultado |
| Correcta y al día | Datos obsoletos | Contrastada con Context7 o con la norma vigente |
| Segura por defecto | Sugiere prácticas inseguras | Seguridad explícita |
| Coste de contexto | Enorme o con dependencias pesadas | Breve; detalle en `references/` |
| Encaje con AgileForge | Ajena al flujo | Usa `submit_for_review`, DoD y el stack del proyecto |
| Riesgo | Scripts con red o borrado | Solo texto |

Por cada skill de AgileForge se contrastan **al menos 3 repositorios** distintos.

## C. Integración

1. La skill actual es la base. Se suma lo que los externos hacen mejor y se corrigen sus errores.
2. Cada skill integrada lleva la sección `## Reglas AgileForge` y la marca `<!-- af-audit: familia-N -->`.
3. `SKILL.md` con 120 líneas como máximo; el detalle va en `references/`.
4. Se conserva licencia y atribución del texto adaptado (sección `## Fuentes y licencias`). No se copian scripts externos.
5. `tests/skills-quality.test.mjs` valida cada skill marcada (`npm test`).
6. A/B práctico solo en skills con resultado medible.
7. Cada familia deja su informe en `docs/skills-audit/familia-N.md` con matriz de contraste, decisión y riesgos.
