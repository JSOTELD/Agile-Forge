# 🚀 AgileForge v4.0 — Unified TypeScript Multi-Agent Workspace & MCP Server

> **Un solo runtime (Node.js 22+ / `node:sqlite`), cero PHP/XAMPP, latencia sub-milisegundo entre MCP y SQLite, y tablero Kanban en tiempo real vía SSE.**

## Características de v4.0 (Fase 1 — Núcleo Funcional)
- **Motor unificado en TypeScript estricto** sobre Node.js 22.13+ / 24 y `node:sqlite` nativo (WAL + `BEGIN IMMEDIATE`, 100% compatible con el esquema SQLite de v3.0.1).
- **Servidor único HTTP + SSE + Streamable HTTP MCP:**
  - Tablero Web Kanban en vivo (`GET /`) actualizado al instante mediante Server-Sent Events (`GET /api/events/stream`).
  - API REST segura con tokens separados (`AGILEFORGE_API_TOKEN` y `AGILEFORGE_VIEW_TOKEN`), protección Host/Origin contra DNS rebinding y límite de 1 MB.
  - Endpoint MCP Streamable HTTP (`POST /mcp`) y modo `stdio` (`npm run mcp` / `npm run mcp:vista`) ejecutando **in-process** contra SQLite.
- **Coordinación multi-agente completa:** dependencias (`depends_on` + `get_next_task`), *file leases* con expiración y detección de colisiones, `heartbeat_task`, traspasos estructurados (`handoff_task`), **Plan Approval Gate** (`submit_plan`/`approve_plan`), `import_prd`, `link_git`, `verify_git` (anti path-traversal), `search_board` y telemetría `report_usage`.
- **14 roles** (`packs/core` + `packs/software`) y **11 estándares ISO/marcos bajo demanda** (`standards/` — COBIT 2019, ITIL 4, ISO 27001/20000/25010/25012/29119/27701/42001, OWASP ASVS, WCAG 2.2, JTBD/AARRR).

## Inicio rápido
```bash
npm install
npm test          # Compila TypeScript y ejecuta la suite contra una BD temporal
npm start         # Arranca Web UI + API REST + SSE + Streamable HTTP (/mcp) en http://127.0.0.1:4000
npm run mcp       # Arranca el servidor MCP por stdio (Control)
npm run mcp:vista # Arranca el servidor MCP por stdio (Solo lectura)
npm run doctor    # Diagnóstico del entorno
```
