---
id: docs-diataxis-iso30401
title: "Documentación, Gestión del Conocimiento e Interoperabilidad MCP (ISO 30401 · Diátaxis · MCP Spec)"
frameworks: [ISO 30401, ISO/IEC/IEEE 26514, Diátaxis, Zettelkasten, MCP Spec 2025/2026, OAuth 2.1]
roles: [graph_curator, mcp_integrator]
when_to_use: "Al estructurar documentación técnica, curar el vault de Obsidian/grafo o diseñar herramientas, recursos y prompts MCP."
when_not_to_use: "No aplicar en código de negocio que no modifica documentación ni contratos MCP."
---

# Documentación, Conocimiento e Interoperabilidad MCP

## Principios operativos
1. **Documentación Diátaxis (ISO/IEC/IEEE 26514):** separar claramente 4 tipos de contenido sin mezclarlos:
   - *Tutorial* (aprender haciendo), *How-to* (resolver un problema paso a paso), *Referencia* (contratos/API exactos) y *Explicación* (por qué y arquitectura).
2. **Gestión del conocimiento vivo (ISO 30401 · Zettelkasten):** notas atómicas, enlazadas por concepto/ADR/historia, sin duplicar fuentes de verdad y con limpieza periódica de contenido obsoleto.
3. **Diseño de servidores MCP (MCP Spec 2025/2026):**
   - Esquemas de entrada estrictos (`zod`), respuestas compactas + `structuredContent`, anotaciones (`readOnlyHint`, `idempotentHint`, `destructiveHint`).
   - Carga selectiva (`AGILEFORGE_TOOLSETS`) para evitar *token bloat* en el contexto del agente.
   - Separar lectura de escritura (principio de mínimo privilegio), soportar `Stdio` local y `Streamable HTTP` con Bearer/OAuth 2.1 cuando sea remoto.

## Antipatrones a rechazar
- Documentación duplicada que diverge del código real o sin ejemplos ejecutables.
- Herramientas MCP que devuelven megabytes de JSON sin paginación ni modo compacto.
- Mezclar tutoriales largos dentro de una referencia rápida de API.

## Checklist de conocimiento / MCP
- [ ] Cada documento tiene propósito único (Diátaxis) y enlaza a la fuente real (código/ADR).
- [ ] Contratos MCP validados con pruebas automáticas de integración y anotaciones correctas.
- [ ] Sin enlaces rotos ni notas huérfanas tras actualizar el grafo/vault.
