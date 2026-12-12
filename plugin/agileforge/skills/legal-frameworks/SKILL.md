---
name: legal-frameworks
description: Úsala cuando un producto trate datos personales o vaya a lanzarse en un país y necesites saber qué norma aplica (Perú Ley 29733 y D.S. 016-2024-JUS, GDPR, LATAM) y qué artículos citar.
title: "Marcos legales y datos personales"
category: legal
level: Principal
status: active
tags: ["AgileForge","legal","privacidad"]
---
<!-- af-audit: familia-7 -->

# Marcos legales y datos personales

> **Aviso:** esta skill es orientativa y **no sustituye la asesoría de un abogado** colegiado. Las normas cambian: confirma vigencia y texto en la fuente oficial (El Peruano, gob.pe/anpd, EUR-Lex) antes de publicar o firmar. La numeración del D.S. 016-2024-JUS de esta skill y de `references/peru-29733.md` está pendiente de cotejo con el texto oficial: cítala siempre con "(a verificar en fuente oficial)".

## Cuándo usarla
Al recoger, almacenar, perfilar o transferir datos de personas (formularios, cuentas, correos, pagos, ubicación, voz, IA) o al lanzar en un país nuevo.

## Regla de cita (obligatoria)
Cada obligación que menciones lleva **norma + artículo + vigencia**: "D.S. 016-2024-JUS, art. 34.1 (vigencia a los 120 días calendario de su publicación, a verificar)". Si no lo has confirmado, escribe "artículo a verificar en fuente oficial". No cites el reglamento antiguo D.S. 003-2013-JUS: está derogado.

## Pasos
1. **Ámbito:** país de los usuarios y del responsable. La norma peruana alcanza también a quien, sin estar en Perú, ofrece bienes o servicios a personas en Perú o perfila su comportamiento (D.S. 016-2024-JUS, art. VI); en ese caso designa un representante (art. VII). El GDPR tiene una regla equivalente (art. 3.2 y art. 27).
2. **Inventario:** por cada dato, finalidad, base legal, dónde se guarda, quién accede, plazo de conservación y si sale del país.
3. **Base legal / consentimiento:** Perú exige consentimiento libre, previo, expreso, informado e inequívoco (D.S. 016-2024-JUS, arts. 2-6), por escrito para datos sensibles (art. 8). En la UE elige una base del art. 6 GDPR y, para categorías especiales, una excepción del art. 9.
4. **Minimización y seguridad:** no pidas lo que no uses; cifra lo sensible; documento de seguridad y controles (D.S. 016-2024-JUS, arts. 46-55; GDPR art. 32).
5. **Derechos del titular:** canal visible y plazos. Perú, en días hábiles: información 8, acceso 20, rectificación, cancelación u oposición 10 (D.S. 016-2024-JUS, art. 69); portabilidad como parte del acceso (art. 76); derecho a no ser objeto de decisiones automatizadas con efectos significativos (art. 87). UE: un mes, ampliable dos (GDPR art. 12.3).
6. **Incidentes:** Perú, notificar a la ANPD en **48 horas** si el incidente es de gran volumen, afecta a datos sensibles o causa daño evidente a los titulares (art. 34.1, a verificar) y al titular si le afecta (art. 34.3); documentar todo incidente (art. 35). UE: 72 horas a la autoridad (GDPR art. 33).
7. **Gobierno:** Oficial de Datos Personales obligatorio en entidades públicas, tratamiento a gran escala o de datos sensibles como actividad principal (art. 37). Evaluación de impacto recomendada para datos sensibles, perfiles, menores o gran volumen (art. 40). Inscripción de bancos de datos en el Registro Nacional (art. 42). Revisa los plazos de adecuación escalonados por tamaño de empresa en las disposiciones complementarias transitorias (a verificar). Marcos voluntarios, no obligatorios por ley: ISO/IEC 27701 (privacidad; edición 2025 independiente, a verificar) e ISO/IEC 42001:2023 (gestión de IA); sirven como evidencia de responsabilidad proactiva (art. IX), no como cumplimiento automático. UE: DPO (art. 37), EIPD (art. 35), registro de actividades (art. 30).
8. **Terceros y transferencias:** contrato de encargo con proveedores (Perú arts. 28-33; UE art. 28). Flujo transfronterizo con nivel adecuado o cláusulas contractuales (Perú arts. 18-21; UE arts. 44-49).
9. **Menores:** en Perú, mayores de 14 y menores de 18 consienten por sí mismos en servicios digitales; salvo los actos para los que la ley exija asistencia de los titulares de la patria potestad (a verificar); menores de 14, quien ejerza la patria potestad (art. 25). Los avisos dirigidos a menores deben ser comprensibles para ellos.

Detalle y tabla de artículos: `references/peru-29733.md`, `references/gdpr.md`. Otras leyes LATAM (LGPD Brasil, Ley 25.326 Argentina, Ley 1581 Colombia, LFPDPPP México): mismo patrón; cita cada una por separado.

## Anti-patrones
- Casillas premarcadas o consentimiento "por usar el sitio".
- Copiar una política de otra empresa sin adaptarla.
- Guardar datos indefinidamente "por si acaso".
- Enviar datos a un servicio de IA o analítica sin informarlo.
- Citar la ley sin artículo, o un reglamento derogado.
- Presentar ISO/IEC 27701 (privacidad) o ISO/IEC 42001 (gestión de IA) como obligación legal: son marcos voluntarios y certificables.
- Usar IA en Perú sin revisar la Ley 31814 y su reglamento (D.S. 115-2025-PCM, a verificar en fuente oficial).

## Cómo verificar
- Tabla de inventario (dato, finalidad, base, retención, transferencia) adjunta.
- Rutas o capturas del consentimiento y del canal de derechos.
- Cada obligación citada con norma y artículo, o marcada "a verificar".
- Lista de supuestos pendientes para el abogado.

## Reglas AgileForge
1. Entrega el análisis con `submit_for_review`; si tu agente no tiene esa herramienta (legal-compliance), usa `add_comment` y pide revisión a QA.
2. Registra con `record_decision` las decisiones de base legal, retención y transferencias.
3. Ningún dato personal real en fixtures, logs ni capturas del tablero.

## Fuentes y licencias
- Normas: Ley 29733; D.S. 016-2024-JUS (El Peruano, 30-11-2024; vigencia a los 120 días calendario, a verificar); Reglamento (UE) 2016/679. Artículos del D.S. 016-2024-JUS leídos en una traducción automática del texto publicado: confirmar en el original.
- Adaptado de `alirezarezvani/claude-skills` (MIT), gdpr-dsgvo-expert: inventario y plazos de derechos.
- Adaptado de `anthropics/knowledge-work-plugins` (Apache-2.0), legal compliance-check: tabla de normas y requisitos.
- Contrastado con `wshobson/agents` (MIT), gdpr-data-handling.
- Texto redactado de nuevo en español.
