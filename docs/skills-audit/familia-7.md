# Familia 7: Legal y cumplimiento

**Skills:** compliance-sentinel, legal-frameworks, terms-and-disclaimers.
**Agentes:** legal-compliance, voice-director.

Todas las skills dicen al inicio que no sustituyen asesoría legal y obligan a citar norma + artículo + vigencia, o a marcar "artículo a verificar en fuente oficial".

## Repositorios contrastados (5 + 2 descartados)

Clonados en cuarentena y solo leídos. Ningún script ejecutado. `skill-audit`: REVIEW (código 3) en todos, por SA-LICENSE (licencia en la raíz). wshobson gdpr-data-handling dio además SA-INJECT en `references/details.md:99`: falso positivo (comentario HTML dentro de un ejemplo de banner de cookies).

| Repositorio | Licencia | Estrellas (2026-12-12) | Último push | skill-audit | Uso |
|---|---|---|---|---|---|
| anthropics/knowledge-work-plugins (legal: compliance-check, legal-risk-assessment) | Apache-2.0 | 37 918 | 2026-12-11 | REVIEW (SA-LICENSE) | Matriz severidad × probabilidad, escalado, formato de veredicto |
| alirezarezvani/claude-skills (gdpr-dsgvo-expert, eu-ai-act-specialist) | MIT | 31 185 | 2026-12-05 | REVIEW (SA-LICENSE) | Inventario de datos, plazos de derechos, transparencia IA |
| wshobson/agents (gdpr-data-handling) | MIT | 43 473 | 2026-12-12 | REVIEW (SA-LICENSE, SA-INJECT falso positivo) | Contraste GDPR y cookies |
| phuryn/pm-skills (privacy-policy) | MIT | 28 698 | 2026-11-08 | REVIEW (SA-LICENSE) | Marcas de revisión legal, inventario previo |
| addyosmani/agent-skills | MIT | 124 249 | 2026-12-03 | REVIEW (SA-LICENSE) | Contraste (sin skill legal específica) |
| apiotrowski-afk/commercial-legal-pl | Apache-2.0 | 204 | 2026-12-06 | no clonado | Descartado: derecho polaco |
| garethmdowns/gdpr-skill | MIT | 2 | — | no clonado | Descartado: < 50 estrellas |

Fuentes normativas: Ley 29733; D.S. 016-2024-JUS (El Peruano 30-11-2024, vigente desde 31-03-2025, deroga el D.S. 003-2013-JUS); Reglamento (UE) 2016/679; Reglamento (UE) 2024/1689 (IA); Ley 29571; Código Civil peruano art. 15; lista SPDX.

## Matriz (rúbrica B, 0–24)

| Skill | Antes | Mejor externo | Después | Qué se ganó | Qué se corrigió |
|---|---|---|---|---|---|
| compliance-sentinel | 14 | 18 legal-risk-assessment (anthropics) | 21 | Regla de cita, matriz S×P, veredicto en 3 niveles, punto de voz/imagen/IA, `references/licencias-spdx.md` y `voz-imagen-ia.md` | Licencias sin SPDX ni copyleft/AGPL/NC; sin cobertura para voice-director |
| legal-frameworks | 11 | 17 gdpr-dsgvo-expert (alirezarezvani) | 21 | Tabla de artículos Perú y GDPR, ámbito extraterritorial, 48 h a la ANPD, Oficial de Datos, plazos ARCO en días hábiles, decisiones automatizadas, menores | **Citaba el reglamento derogado D.S. 003-2013-JUS**; sin artículos |
| terms-and-disclaimers | 13 | 16 privacy-policy (phuryn) | 20 | Regla de cita, marca de borrador, avisos de IA, cookies, esqueleto en `references/` | Sin citas; plazo del Libro de Reclamaciones ahora marcado "a verificar" |

## Pruebas

- `tests/skills-quality.test.mjs`: las 3 skills pasan. Agentes y packs no se tocaron.

## Riesgos y descartes

- **Artículos del D.S. 016-2024-JUS** (VI, VII, IX, 2-8, 18-21, 25, 26, 28-40, 42, 46-55, 69, 76, 87, 131-135) se leyeron en una traducción automática del texto publicado en El Peruano; el original en español no se pudo descargar (403/404). Hay que confirmarlos.
- **No verificados:** numeración de la Ley 29733 (2.5, 13.5, 13.6, 15, 16, 18, 19-24, 34), Ley 29571 arts. 49-50 y 150 y el plazo vigente del Libro de Reclamaciones, Código Civil art. 15, reglamento de la Ley 31814 (IA), calendario del art. 50 del Reglamento de IA de la UE. Todos van marcados "a verificar".
- No se copiaron los scripts Python de alirezarezvani ni el `.mcp.json` de conectores del plugin legal de anthropics.
- Defectos en agentes y packs (no corregidos, fuera de alcance):
  - `legal-compliance` no tiene `submit_for_review`; las skills indican usar `add_comment`.
  - El pack `packs/core/legal_counsel.md` no incluye `terms-and-disclaimers`, aunque el agente sí.
  - `voice-director` depende de `compliance-sentinel` para el consentimiento de voz; ahora está cubierto.

## Propuesta A/B

- **Entrada:** fixture con 10 problemas sembrados: secreto en código, dependencia AGPL, fuente CC-BY-NC, casilla premarcada, falta Libro de Reclamaciones, envío de datos a IA sin informar, voz clonada sin consentimiento, retención indefinida, cita al D.S. 003-2013-JUS y precio sin impuestos.
- **A:** skills anteriores. **B:** skills nuevas.
- **Métricas:** recall de problemas detectados; porcentaje de hallazgos con norma + artículo (o marca "a verificar"); citas inventadas (artículo inexistente).
- **Umbral:** B gana si recall ≥ 90%, citas con artículo o marca ≥ 95% y 0 citas inventadas, en 3 ejecuciones.
