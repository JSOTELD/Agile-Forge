# Changelog — AgileForge v4

## [4.0.0] - 2026-11-29

### Añadido (Unified TypeScript Platform)
- **Un solo runtime (Node.js 22.13+ / `node:sqlite` WAL):** cero PHP, cero XAMPP, cero compilación nativa C++. Esquema 100% compatible con bases `agileforge.sqlite` de v3.0.1.
- **Servidor único HTTP + SSE + Streamable HTTP MCP (`/mcp`):** tablero Kanban en vivo vía Server-Sent Events (`GET /api/events/stream`), API REST endurecida (`AUD-01..04` de fábrica) y MCP ejecutando **in-process** contra SQLite (<1 ms).
- **Paridad completa de 41 herramientas MCP Control / 17 Vista:** dependencias (`depends_on` + `get_next_task`), *file leases*, `heartbeat_task`, `handoff_task`, *Plan Approval Gate*, `import_prd`, `link_git`, `verify_git` (anti path-traversal), QA independiente, firma humana, ADRs, memorias nodulares, reuniones con `action_items`, sprints, búsqueda global, 5 Prompts nativos, 9 URI Resources + MCP App UI (`ui://agileforge/board`) y `AGILEFORGE_TOOLSETS`.
- **14 roles + 11 estándares ISO/marcos bajo demanda:** COBIT 2019, ITIL 4, ISO 27001/20000/25010/25012/29119/27701/42001/38500/21502/31000/9241/30401, OWASP ASVS, WCAG 2.2, JTBD/AARRR con validación referencial en `RoleRegistry`.
- **Hub Multi-LLM + Director General en TypeScript:** soporte nativo para Anthropic, Google Gemini, OpenAI, DeepSeek y Ollama local con registro automático de uso en `ai_token_usage`.
- **Bitácora / Obsidian Exporter nativo en TypeScript (`BitacoraService` + `npm run bitacora` + `/api/graph/sync`):** incremental, con manifiesto `.agileforge-bitacora.json`, respeto de notas editadas por humanos y neutralización de contenido hostil.
- **Bundles standalone (`esbuild`) y plugins v4:** `plugin/agileforge/server/agileforge-mcp.mjs` y `plugin/agileforge-vista/server/agileforge-vista-mcp.mjs` autocontenidos.
