# Juez 3: auditoría de skills, familias 6 (gestión ágil y dirección) y 7 (legal y cumplimiento)

Fecha: 2026-12-12. Modo: solo lectura. No se editó nada ni se ejecutó código descargado.

## Resumen

| Skill | Nota declarada | Nota del juez | Veredicto |
|---|---|---|---|
| agile-project-manager | 21 | 20 | CON CAMBIOS (menores) |
| director-gestion-equipo | 20 | 20 | APROBADA |
| director-priorizacion-valor | 21 | 22 | APROBADA |
| director-toma-decisiones | 21 | 20 | CON CAMBIOS |
| compliance-sentinel | 21 | 22 | CON CAMBIOS (menores) |
| legal-frameworks | 21 | 21 (Correcta = 1) | CON CAMBIOS (obligatorios antes de uso real) |
| terms-and-disclaimers | 20 | 22 | APROBADA |

No hay inflaciones de más de 2 puntos. En legal-frameworks el total coincide con el declarado, pero el ítem "Correcta y al día" vale 1: los artículos del D.S. 016-2024-JUS salen de una traducción automática y el SKILL.md los presenta como firmes.

## Requisitos formales y skill-audit

| Skill | Marcador | Reglas AgileForge | Fuentes y licencias | submit_for_review | Líneas | scripts/ | skill-audit |
|---|---|---|---|---|---|---|---|
| agile-project-manager | familia-6 | sí | sí | sí | 64 | no hay | exit 3 REVIEW (solo SA-LICENSE) |
| director-gestion-equipo | familia-6 | sí | sí | sí | 71 | no hay | exit 3 REVIEW (solo SA-LICENSE) |
| director-priorizacion-valor | familia-6 | sí | sí | sí | 63 | no hay | exit 3 REVIEW (solo SA-LICENSE) |
| director-toma-decisiones | familia-6 | sí | sí | sí | 63 | no hay | exit 3 REVIEW (solo SA-LICENSE) |
| compliance-sentinel | familia-7 | sí | sí | sí | 70 | no hay | exit 3 REVIEW (solo SA-LICENSE) |
| legal-frameworks | familia-7 | sí | sí | sí | 58 | no hay | exit 3 REVIEW (solo SA-LICENSE) |
| terms-and-disclaimers | familia-7 | sí | sí | sí | 58 | no hay | exit 3 REVIEW (solo SA-LICENSE) |

Las 7 skills cumplen todos los requisitos formales. Ninguna tiene scripts, así que el ítem Riesgo vale 3 en todas.

## Puntuación detallada (rúbrica B)

Orden de los ítems: Disparo / Accionable / Verificable / Correcta / Segura / Coste / Encaje / Riesgo.

- agile-project-manager: 3/3/2/2/2/3/2/3 = 20
- director-gestion-equipo: 3/3/2/2/2/3/2/3 = 20
- director-priorizacion-valor: 3/3/2/2/3/3/3/3 = 22
- director-toma-decisiones: 3/3/2/2/2/3/2/3 = 20
- compliance-sentinel: 3/3/2/2/3/3/3/3 = 22
- legal-frameworks: 3/3/2/1/3/3/3/3 = 21
- terms-and-disclaimers: 3/3/2/2/3/3/3/3 = 22

## Hallazgos y recomendaciones: familia 6

### Transversal: firma humana (afecta a las 4 skills)
Las 4 skills dicen que se pasa a `completada` por "QA distinta o humano en la web". Eso coincide con ADR-004, pero omite el modo `human_signoff`. Con ese modo activo, `review_task approve` deja la historia en `revision` con `qa_approved`, y la API responde 409 "espera la firma humana en el panel" (ver `api/controllers/TaskController.php:115,443-444`).
- **Cambio:** en `agile-project-manager/SKILL.md:28`, `director-gestion-equipo/SKILL.md:49`, `director-toma-decisiones/SKILL.md:40` y `director-priorizacion-valor/SKILL.md:39`, añadir: "Si la firma humana (`human_signoff`) está activa, la aprobación de QA deja la historia en `revision` hasta que un humano firme en el panel web; ningún agente la completa."

### agile-project-manager
1. **`SKILL.md:28`, error Scrum 2020.** El texto convierte la Sprint Review en una inspección del Incremento contra la DoD. Según la guía, la DoD se cumple antes de que exista el Incremento. La Review inspecciona el resultado con los stakeholders y adapta el Product Backlog.
   - **Sustituir por:** "**Sprint Review:** el Scrum Team y los stakeholders inspeccionan el resultado del sprint y el avance hacia el Product Goal, y adaptan el Product Backlog. La DoD se comprueba antes, en `revision` con `review_task` y evidencia (prueba, captura, comando)."
2. **`SKILL.md:26`.** Margen, velocidad y DoR no forman parte de Scrum. La referencia lo dice, pero el paso no.
   - **Añadir** "(práctica complementaria, no Scrum)" después de "15-20% de margen".
3. **`SKILL.md:29`.** Registrar acuerdos de retro con `record_decision` mezcla un ADR con una acción de mejora.
   - **Opcional:** crear además una historia en `backlog` por cada acción, para que entre en el Sprint Backlog siguiente (la guía 2020 lo sugiere).

### director-gestion-equipo
1. **`SKILL.md:19-27`.** La tabla de roles omite agentes que existen: `tester`, `devops-release`, `data-performance`, `mcp-integrator`, `a11y-ux-auditor`, `graph-curator` y los de los packs de juego e historia.
   - **Añadir** una fila "Otros: ver `get_role_brief` o el pack del proyecto".
2. **`SKILL.md:24`.** Se dice `qa-security`, pero `review_task` espera `reviewer_role` = `qa_security_guard`.
   - **Añadir** "(role_key `qa_security_guard`)".

No hay errores de fondo. Veredicto: APROBADA.

### director-priorizacion-valor
1. **`SKILL.md:31` frente a `references/wsjf-rice.md:5`.** La escala no coincide: el SKILL usa Fibonacci hasta 13 y la referencia hasta 20, que es la escala SAFe. Además, "la historia más pequeña vale 1" solo vale para Tamaño.
   - **Sustituir por:** "Fibonacci 1, 2, 3, 5, 8, 13, 20 por columna; en cada columna, la historia con menor valor vale 1."

Fórmulas, escalas RICE (3/2/1/0,5/0,25 y 100/80/50) y el ejemplo numérico (3,2 frente a 4,0) son correctos.

### director-toma-decisiones
1. **Problema de encaje y verificabilidad.** La API de decisiones solo admite `GET` y `POST` (`api/index.php:297-303`). No hay forma de cambiar a `deprecated` una decisión ya existente. Por eso `SKILL.md:52` ("la anterior consta como `deprecated`") no se puede cumplir.
   - **Sustituir `SKILL.md:52` por:** "Si sustituye otra, la nueva dice 'Sustituye a <ID>' en `context` y la historia afectada lo comenta. Marcar la antigua como `deprecated` requiere edición humana en el vault."
   - **En `references/adr.md:7`:** quitar el condicional "si la herramienta no permite editar" y decir directamente que el MCP no puede editarla.
2. **`SKILL.md:55`.** "nunca borres una, se deprecan" debe recoger el mismo matiz: la depreca un humano.
3. **`SKILL.md:22`.** Las puertas de uno y dos sentidos son un concepto de Jeff Bezos (carta a accionistas de 2015).
   - **Añadir** la atribución en "Fuentes".

## Hallazgos y recomendaciones: familia 7 (criterio estricto)

### legal-frameworks (la de mayor riesgo)
1. **La skill incumple su propia regla de cita.** `SKILL.md:23-31` cita como firmes los arts. VI, VII, 2-6, 8, 18-21, 25, 28-33, 34.1, 34.3, 35, 37, 40, 42, 46-55, 69, 76 y 87 del D.S. 016-2024-JUS. Sin embargo, `SKILL.md:54` y el informe admiten que salen de una traducción automática, no del original. La regla de la línea 20 exige marcarlos "a verificar".
   - **Cambio mínimo:** añadir a `SKILL.md:14` esta frase: "La numeración del D.S. 016-2024-JUS de esta skill y de `references/peru-29733.md` está pendiente de cotejo con el texto oficial: cítala siempre con '(a verificar en fuente oficial)' hasta que se confirme."
   - **Cambio alternativo:** añadir "(a verificar)" en cada paso, del 1 al 9.
2. **Fecha de vigencia dudosa** en `SKILL.md:20`, `SKILL.md:54`, `references/peru-29733.md:3` y `compliance-sentinel/SKILL.md:20`. Si se cuentan 120 días calendario desde el 30-11-2024, el resultado es el 30-03-2025. Varias fuentes secundarias dan el 30-03-2025, no el 31-03-2025.
   - **Cambio:** "vigente desde el 30 o el 31-03-2025 (a verificar en la disposición complementaria final)".
3. **Incoherencia en el art. 34.**
   - `SKILL.md:28` dice "gran volumen, datos sensibles o a muchas personas".
   - `references/peru-29733.md:18` dice "gran volumen, datos sensibles o daño evidente" y añade el Centro Nacional de Seguridad Digital.
   - **Cambio:** igualar ambos textos con el de la referencia y marcarlos "(a verificar)".
4. **Faltan los plazos de adecuación.** El Oficial de Datos Personales y otras obligaciones nuevas tienen plazos escalonados por tamaño de empresa en las disposiciones complementarias transitorias. `SKILL.md:29` los presenta como si ya fueran exigibles a todos.
   - **Añadir:** "Revisa los plazos de adecuación de las disposiciones complementarias transitorias (a verificar)."
5. **`SKILL.md:31` (menores).** "Consienten por sí mismos" simplifica demasiado. Hay excepciones cuando la ley exige asistencia de los padres, y los avisos deben ser comprensibles para menores.
   - **Añadir:** "salvo los actos para los que la ley exija asistencia de los titulares de la patria potestad (a verificar)".
6. **Ley 31814.** En `compliance-sentinel/references/voz-imagen-ia.md:7` el reglamento aparece como "número a verificar". Hasta donde sabe este juez, se aprobó por D.S. 115-2025-PCM (septiembre de 2025).
   - **Cambio:** "Reglamento: D.S. 115-2025-PCM (a verificar en El Peruano)".
7. **ISO 27701 y 42001 no aparecen** en ninguna skill de la familia. Solo se mencionan NTP-ISO/IEC 27005 y NTP-ISO 31000.
   - **Añadir a `SKILL.md:29`:** "Marcos voluntarios, no obligatorios por ley: ISO/IEC 27701 (gestión de privacidad; edición 2025 independiente, a verificar) e ISO/IEC 42001:2023 (sistemas de gestión de IA). Sirven como evidencia de responsabilidad proactiva (art. IX), no como cumplimiento automático."
8. **Partes correctas tras contraste:** los artículos GDPR 3.2, 6, 8 (16 años, rebajable a 13), 9, 12.3, 27, 28, 30, 32, 33 (72 h), 35, 37 y 44-49; Ley 29733 arts. 2.5, 13.5, 13.6, 15, 16 y 18. La mención del D.S. 003-2013-JUS como derogado también es correcta.

### compliance-sentinel
1. **`SKILL.md:57`.** El comando para buscar secretos tiene dos fallos: no ignora mayúsculas (no encuentra `API_KEY` ni `PASSWORD`) y `\s` no es portable en ERE.
   - **Sustituir por:** `git grep -niE "(api[_-]?key|secret|token|passw(or)?d)[[:space:]]*[:=]"`
   - **Añadir también:** "y revisa el historial: `git log -p -S <patrón>`".
2. **`SKILL.md:45`.** El veredicto "Avanza" puede leerse como un visto bueno legal.
   - **Cambio:** "Sin bloqueos detectados (no es dictamen legal) | Avanza con condiciones | Requiere revisión legal".
3. **`SKILL.md:20`.** El ejemplo de cita ("art. 34.1 ... 31-03-2025") usa justo un artículo y una fecha sin confirmar.
   - **Cambio:** añadir "(a verificar)" al ejemplo, o usar GDPR art. 33.1, que está confirmado.
4. **`references/voz-imagen-ia.md:13`.** El art. 50 del Reglamento de IA distingue dos obligados: el proveedor (50.2, marcado legible por máquina) y el responsable del despliegue (50.4, declarar las ultrafalsificaciones o deepfakes).
   - **Sustituir** "quien genere" por esa distinción.
   - **Añadir:** "posibles prórrogas por el paquete Digital Omnibus (a verificar)".

La matriz SPDX es correcta: GPL-2.0 es incompatible con Apache-2.0, GPL-3.0 acepta Apache-2.0, y lo dicho sobre AGPL, OFL y NC está bien.

### terms-and-disclaimers
1. **`SKILL.md:25`.** El plazo de respuesta del Libro de Reclamaciones se puede concretar más sin perder la cautela.
   - **Cambio:** "15 días hábiles improrrogables según la modificación del D.S. 101-2022-PCM (a verificar)".
2. **`SKILL.md:28`.** "Consentimiento previo para cookies" y "rechazar tan fácil como aceptar" vienen de la Directiva 2002/58/CE art. 5.3 y de las guías del CEPD. En Perú no hay una regla de cookies tan explícita.
   - **Cambio:** "(UE: Directiva 2002/58/CE art. 5.3; Perú: aplicar el consentimiento del D.S. 016-2024-JUS si la cookie trata datos personales, a verificar)".
3. Las citas de la Ley 29571 son correctas: arts. 49-50 (cláusulas abusivas) y art. 150 (Libro de Reclamaciones). También lo es el art. 15 del Código Civil sobre imagen y voz. El aviso de borrador y el descargo están bien.

## Defectos fuera de alcance (confirmados, sin corregir)
- Los agentes `project-manager` y `legal-compliance` no tienen `submit_for_review`. Las skills lo resuelven con `add_comment`. Conviene decidir si darles esa herramienta, porque el pack declara `can_submit_evidence`.
- `packs/core/legal_counsel.md` no incluye `terms-and-disclaimers`.

## Conclusión
La familia 6 es sólida y fiel a la Scrum Guide 2020, con un error conceptual en la Sprint Review y un paso de ADR que la API no permite. La familia 7 tiene buena estructura y buenos descargos. Su riesgo principal es que legal-frameworks presenta como firme una numeración del reglamento peruano que no se ha cotejado con el original, y que la fecha de vigencia puede estar desfasada un día. Hay que aplicar las recomendaciones 1 y 2 de legal-frameworks antes de usar la skill en un entregable real.
