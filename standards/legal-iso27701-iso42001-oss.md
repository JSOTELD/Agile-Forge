---
id: legal-iso27701-iso42001-oss
title: "Privacidad, Gobernanza de IA y Licencias OSS (ISO/IEC 27701 · ISO/IEC 42001 · OpenChain)"
frameworks: [ISO/IEC 27701, ISO/IEC 42001, ISO/IEC 5230 OpenChain, GDPR, Ley 29733 Perú, SPDX]
roles: [legal_counsel, director]
when_to_use: "Al tratar datos personales, integrar modelos de IA, redactar términos/privacidad o añadir dependencias Open Source."
when_not_to_use: "No sustituye asesoría legal formal; no aplicar en tareas internas sin datos personales, IA ni licencias nuevas."
---

# Privacidad, Gobernanza de IA y Licencias OSS

## Controles clave
1. **Privacidad desde el diseño (ISO/IEC 27701 · GDPR · Ley 29733):** minimización de datos (recolectar solo lo estrictamente necesario), base legal explícita, finalidad declarada, retención acotada y derechos ARCO/supresión.
2. **Gobernanza de sistemas de IA (ISO/IEC 42001):**
   - Transparencia: informar cuando una salida es generada por IA y conservar trazabilidad/procedencia.
   - Supervisión humana (*human-in-the-loop*): exigir aprobación humana en decisiones de alto impacto (legal, financiero, seguridad, producción).
   - No enviar datos personales sensibles ni secretos a proveedores de IA externos sin consentimiento y acuerdo de tratamiento.
3. **Cumplimiento Open Source (ISO/IEC 5230 OpenChain · SPDX):** verificar compatibilidad de licencias antes de agregar dependencias (MIT/Apache-2.0/BSD vs GPL/AGPL) y conservar avisos de atribución.

## Antipatrones a rechazar
- Almacenar PII en logs, caché sin cifrar o prompts enviados a terceros sin anonimizar.
- Copiar código o textos con licencia incompatible o sin atribución.
- Publicar funcionalidades de recolección de datos sin política de privacidad actualizada.

## Checklist legal y de cumplimiento
- [ ] Datos personales minimizados, con finalidad y retención definidas.
- [ ] Funciones de IA con transparencia, límites claros y supervisión humana donde corresponda.
- [ ] Dependencias nuevas revisadas por licencia (SPDX) y compatibilidad con la licencia del proyecto.
- [ ] Descargos de responsabilidad y términos consistentes con la jurisdicción activa.
