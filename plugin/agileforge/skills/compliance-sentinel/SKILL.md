---
name: compliance-sentinel
description: Úsala cuando debas revisar una historia o entrega antes de enviarla a revisión contra privacidad, licencias OSS (SPDX), secretos, textos públicos y derechos de voz, imagen e IA.
title: "Centinela de cumplimiento"
category: legal
level: Principal
status: active
tags: ["AgileForge","legal","compliance"]
---
<!-- af-audit: familia-7 -->

# Centinela de cumplimiento

> **Aviso:** esta skill es orientativa y **no sustituye la asesoría de un abogado** colegiado. Detecta riesgos y los documenta; no emite dictámenes. Antes de publicar, firmar o lanzar en un país, valida con un profesional.

## Cuándo usarla
Como puerta final en historias con datos personales, pagos, contenido de terceros, dependencias nuevas, textos públicos, voces o imágenes de personas, o contenido generado con IA. Para saber qué ley aplica usa `legal-frameworks`; para redactar textos, `terms-and-disclaimers`.

## Regla de cita (obligatoria)
Todo hallazgo legal cita **norma + artículo + vigencia**, p. ej. "Reglamento de la Ley 29733, D.S. 016-2024-JUS, art. 34.1 (vigencia a verificar)". Si no puedes confirmar el artículo, escribe "artículo a verificar en fuente oficial" (El Peruano, gob.pe/anpd, EUR-Lex). Nunca inventes un número de artículo.

## Checklist
1. **Datos personales:** ¿qué datos nuevos? ¿finalidad, base legal o consentimiento y plazo de conservación? ¿salen en logs, URLs o analítica?
2. **Secretos:** claves, tokens o contraseñas en código, commits o capturas; deben vivir en `.env` ignorado por git.
3. **Licencias (SPDX):** cada dependencia, fuente, icono, imagen, modelo o dataset nuevo con identificador SPDX y compatibilidad revisada. Matriz en `references/licencias-spdx.md`.
4. **Textos públicos:** términos, privacidad, cookies y Libro de Reclamaciones cuando haya venta o captura de datos.
5. **Promesas:** afirmaciones verificables; sin garantías ni cifras inventadas.
6. **Terceros:** servicios externos (hosting, analítica, IA) con qué datos reciben y dónde los procesan.
7. **Menores y datos sensibles:** salud, biometría (voz y rostro incluidos), ubicación; si no es indispensable, no se recoge.
8. **Voz, imagen e IA:** consentimiento escrito de la persona para usar o clonar su voz o imagen; contenido sintético declarado como tal. Detalle en `references/voz-imagen-ia.md`.
9. **Trazabilidad:** decisión legal relevante registrada con `record_decision` (web: `registrar_decision`).

## Severidad y probabilidad
Puntúa Severidad (1-5) × Probabilidad (1-5):
| Puntuación | Nivel | Acción |
|---|---|---|
| 16-25 | Bloqueante | No avanza. Escalar a abogado. |
| 10-15 | Alta | Avanza solo con condiciones y responsable. |
| 5-9 | Media | Corregir en el sprint. |
| 1-4 | Baja | Anotar. |
Siempre bloqueante, sin puntuar: dato sensible sin consentimiento, secreto expuesto, licencia incompatible, voz o imagen de una persona sin autorización.

## Formato del informe (≤ 200 palabras)
```
Veredicto: Sin bloqueos detectados (no es dictamen legal) | Avanza con condiciones | Requiere revisión legal
Hallazgos: [nivel] archivo:línea · problema · norma + artículo · acción
Pendiente de abogado: <lista>
```

## Anti-patrones
- Aprobar "porque es un prototipo" o "porque es interno".
- Revisar solo el código y no los textos, assets ni prompts.
- Citar "la ley de protección de datos" sin número ni artículo.
- Dar por buena una licencia por el nombre del repositorio sin leer el archivo LICENSE.

## Cómo verificar
- Salida de búsqueda de secretos (`git grep -niE "(api[_-]?key|secret|token|passw(or)?d)[[:space:]]*[:=]"`) adjunta, y revisión del historial con `git log -p -S <patrón>`.
- Lista de licencias nuevas con identificador SPDX y archivo de origen.
- Cada hallazgo legal con su cita o la marca "a verificar".

## Reglas AgileForge
1. Entrega el informe con `submit_for_review`. Si tu agente no tiene esa herramienta (legal-compliance), usa `add_comment` en la historia y pide revisión a QA.
2. Un hallazgo bloqueante deja la historia fuera de `completada` hasta resolverlo (ADR-004).
3. No edites código: describe el cambio y quién lo hace.

## Fuentes y licencias
- Adaptado de `anthropics/knowledge-work-plugins` (Apache-2.0), legal: matriz severidad × probabilidad, criterios de escalado y formato de veredicto.
- Adaptado de `alirezarezvani/claude-skills` (MIT), gdpr-dsgvo-expert y eu-ai-act-specialist: checklist de datos y transparencia de IA.
- Contrastado con `wshobson/agents` (MIT), gdpr-data-handling, y la lista de licencias SPDX (spdx.org/licenses).
- Texto redactado de nuevo en español.
