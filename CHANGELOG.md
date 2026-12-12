# Changelog

Todas las notas notables de cambios en este proyecto se documentarán en este archivo.
El formato se basa en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y este proyecto se adhiere a [Semantic Versioning](https://semver.org/lang/es/).

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

---

## [3.0.3] - 2026-12-12

### Español

#### Añadido
- **`/agileforge:start`:** comando de arranque. Comprueba la conexión con el panel y, si falla, explica qué ejecutar. Si conecta, muestra el sprint y la siguiente historia.
- **`npm run connect`** (`bin/conectar-claude.mjs`): busca la URL de la API que responde con el token del panel (Apache/XAMPP o `npm start`). Escribe `~/.agileforge/config.json` sin BOM, conserva otras claves y nunca muestra el token.

#### Corregido
- El servidor MCP ignoraba `~/.agileforge/config.json` cuando el archivo tenía BOM UTF-8, como el que escriben PowerShell 5.1 (`Set-Content -Encoding utf8`) y el Bloc de notas. Ahora se quita el BOM al leer `config.json` y los `.env`.
- Un `config.json` inválido ya no se ignora en silencio. Se avisa por stderr y `connection_info` lo muestra en `aviso_config`.
- `connection_info` añade `como_arreglar` cuando la API no responde.

### English

#### Added
- **`/agileforge:start`:** startup command. It checks the panel connection and, if it fails, says what to run. When connected, it shows the sprint and the next story.
- **`npm run connect`** (`bin/conectar-claude.mjs`): finds the API URL that answers with the panel token (Apache/XAMPP or `npm start`). It writes `~/.agileforge/config.json` without a BOM, keeps other keys and never prints the token.

#### Fixed
- The MCP server ignored `~/.agileforge/config.json` when the file had a UTF-8 BOM, as written by PowerShell 5.1 (`Set-Content -Encoding utf8`) and Notepad. The BOM is now stripped when reading `config.json` and `.env` files.
- An invalid `config.json` is no longer ignored silently. It is reported on stderr and by `connection_info` as `aviso_config`.
- `connection_info` adds `como_arreglar` when the API does not answer.

---

## [3.0.2] - 2026-12-12

### Español

#### Añadido
- **Equipo de videojuegos:** 12 roles nuevos en el pack `videojuegos` (diseño, liderazgo técnico, gameplay, gráficos, IA, red, niveles, narrativa, arte técnico, audio, UI y pruebas), cada uno con su agente invocable en el plugin.
- **Producción de historias e imagen:** 12 roles nuevos en el pack `historias` (producción, guion, mundo, personajes, diálogos, edición, diseño de imágenes, concept art, storyboard, animación, voces y localización), con sus agentes. Forman el equipo `historias` y se suman al estudio de videojuegos.
- **Equipos de trabajo predefinidos:** catálogo `plugin/agileforge/teams.json` (`software`, `esencial`, `videojuegos`, `videojuegos_indie`, `historias`) y selector por proyecto en Opciones → Equipo de trabajo. Los roles con historias en el proyecto siguen visibles.
- **API `update_team`** (solo panel web) y `bin/roles.php --pack=videojuegos|historias`.

#### Corregido
- **`ask_agent` sin motor de IA:** si la app no tiene clave de API ni IA local, devuelve la ficha oficial del rol para que el agente que llama responda en su nombre y lo registre con `add_meeting_turn`, en lugar de fallar.
- **Coordinación entre agentes:** la identidad del agente exige su clave, cada puerta exige un lock vigente y una historia en revisión no se revierte con el lock vencido. El `agent_id` se oculta en las lecturas anónimas.

### English

#### Added
- **Video game team:** 12 new roles in the `videojuegos` pack (design, tech lead, gameplay, graphics, AI, network, levels, narrative, technical art, audio, UI and testing), each with a callable plugin agent.
- **Story and image production:** 12 new roles in the `historias` pack (production, script, world, characters, dialogue, editing, image design, concept art, storyboard, motion, voice and localization), with their agents. They form the `historias` team and join the game studio.
- **Ready-made work teams:** `plugin/agileforge/teams.json` catalog (`software`, `esencial`, `videojuegos`, `videojuegos_indie`, `historias`) and a per-project selector in Settings → Work team. Roles with stories in the project stay visible.
- **`update_team` API** (web panel only) and `bin/roles.php --pack=videojuegos|historias`.

#### Fixed
- **`ask_agent` without an AI engine:** when the app has no API key or local AI, it returns the official role brief so the calling agent answers in that role and records it with `add_meeting_turn`, instead of failing.
- **Agent coordination:** agent identity requires its key, every gate requires a live lock, and a story under review is not reverted by an expired lock. `agent_id` is hidden from anonymous reads.

---

## [3.0.1] - 2026-11-29

### Español

#### Seguridad y Endurecimiento (Auto-Auditoría v3)
- **Anti-IDOR entre proyectos (`AUD-01`):** `approvePlan()`, `linkGit()` y `releaseLeases()` en `TaskController` ahora verifican existencia de historia (`404`) y pertenencia al proyecto activo (`409`) para clientes no web.
- **Anti Path-Traversal en `verify_git` (`AUD-02`):** `submitForReview()` valida con `realpath()` que las rutas declaradas permanezcan dentro del workspace del proyecto y reporta `outside_workspace[]` sin sondear archivos del host.
- **Validación de URLs en `link_git` (`AUD-03`):** `pr_url` e `issue_url` exigen esquema `http://` o `https://` y límite de longitud (`422` ante esquemas `javascript:` o inválidos).
- **Endurecimiento Streamable HTTP (`AUD-04`):** límite de 1 MB por cuerpo JSON (`413 Payload Too Large`) y validación de cabeceras `Host`/`Origin` en modo loopback contra *DNS rebinding* (`403`).
- **Integridad de estándares en `RoleRegistry::validate()` (`AUD-06`):** comprueba que cada ID declarado en `standards:` exista en `plugin/agileforge/standards/`.

### English

#### Security & Hardening (v3 Self-Audit)
- Enforced active-project isolation (`409`) on `approvePlan`, `linkGit`, and `releaseLeases`; blocked path traversal in `verify_git`; restricted `link_git` URLs to `http(s)://`; added 1 MB body limit (`413`) and loopback `Host`/`Origin` DNS-rebinding checks (`403`) to Streamable HTTP; validated `standards:` IDs against `plugin/agileforge/standards/` in `RoleRegistry::validate()`.

---

## [3.0.0] - 2026-11-29

### Español

#### Añadido
- **Coordinación multi-agente de nueva generación (MCP Control 41 herramientas / Vista 17 herramientas):**
  - Dependencias entre historias (`depends_on` en `create_task` y bloqueo `409` en `claim_task`) y `get_next_task` (`GET /api/tasks/next`).
  - Reservas de archivos con expiración automática (*file leases*: tabla `file_leases`, `reserve_files`, `release_files`, `list_file_leases`) y renovación de locks con `heartbeat_task`.
  - Contratos estructurados de traspaso (`handoff_task` / `POST /api/tasks/{id}/handoff`) con liberación automática de locks y leases.
  - **Plan Approval Gate** (`submit_plan` / `approve_plan`), importación por lotes de PRD con dependencias relativas (`import_prd`), enlaces Git/GitHub (`link_git`), verificación de archivos reales (`verify_git`) y telemetría de uso externa (`report_usage`).
  - Búsqueda transversal en historias, memorias, ADRs y reuniones (`search_board` / `GET /api/search`).
- **Protocolo MCP 2025/2026:**
  - **Toolsets selectivos (`AGILEFORGE_TOOLSETS`)** con perfiles por rol (`dev`, `qa`, `pm`, `observer`, `full`) para reducir consumo de tokens.
  - **5 Prompts MCP nativos** (`pick-next-task`, `qa-review`, `handoff`, `plan-sprint`, `triage-bug`).
  - **Transporte Streamable HTTP stateless opcional** (`--http` / `AGILEFORGE_MCP_TRANSPORT=http`) con `/health` y autenticación Bearer (`AGILEFORGE_MCP_HTTP_TOKEN`).
  - **`structuredContent`** en respuestas de herramientas e `idempotentHint`, más el recurso interactivo **MCP App UI** (`ui://agileforge/board`) y 9 recursos URI.
- **Catálogo de 11 estándares ISO y marcos bajo demanda (`plugin/agileforge/standards/`):** `COBIT 2019`, `ISO/IEC 38500`, `ISO 21502`, `ISO 31000`, `ISO/IEC 25010/42010`, `ISO/IEC 27001`, `OWASP ASVS`, `NIST SSDF`, `ITIL 4`, `ISO/IEC 20000-1`, `SRE/DORA`, `ISO/IEC 25012`, `ISO/IEC/IEEE 29119/ISTQB`, `ISO 9241/WCAG 2.2`, `JTBD/AARRR`, `ISO/IEC 27701/42001/OpenChain` y `Diátaxis/ISO 30401`, expuestos vía `list_standards`, `get_standard`, `agileforge://standards[/{id}]` y referenciados en los 14 roles sin inflar prompts.

### English

#### Added
- **AgileForge v3 Multi-Agent MCP & Standards Release:** 41 Control / 17 View MCP tools with `structuredContent`, selective `AGILEFORGE_TOOLSETS`, 5 native MCP Prompts, stateless **Streamable HTTP** (`--http`), interactive Kanban **MCP App UI** (`ui://agileforge/board`), task dependencies (`depends_on` + `get_next_task`), advisory `file_leases`, `heartbeat_task`, structured `handoff_task`, Plan Approval Gate (`submit_plan`/`approve_plan`), `import_prd`, `link_git`, `report_usage`, `search_board`, and 11 on-demand ISO/framework standard modules (`list_standards`, `get_standard`, `agileforge://standards`) wired across all 14 roles.

---

### Español (notas acumuladas previas)

#### Añadido
- **Pack `software` y nuevos especialistas de ingeniería (`MEET-814` / `ADR-026`):** nuevo pack oficial `plugin/agileforge/packs/software/` con 6 fichas validables por `RoleRegistry::validate()` (`devops_release`, `data_performance`, `mcp_integrator`, `a11y_ux_auditor`, `tester` y `graph_curator`) más 4 subagentes en `plugin/agileforge/agents/` (`devops-release.md`, `data-performance.md`, `mcp-integrator.md`, `a11y-ux-auditor.md`) sincronizados con el plugin de Antigravity. Soporte `--pack=core|software|all` (default `core`) en `bin/roles.php` y `RoleRegistry::packDir($pack)`, además de aliases multi-host en `BoardService`, `MeetingController` y `bitacora.mjs`.
- **Avatares adaptativos claro/oscuro (14 agentes × 2 variantes = 28 PNG):** añadidos los 5 nuevos iconos en modo oscuro (`graph_curator.png`, `devops_release.png`, `data_performance.png`, `mcp_integrator.png`, `a11y_ux_auditor.png`) y las 14 variantes para modo claro (`<id>-light.png`) en `assets/brand/avatars/` generadas con Nano Banana, con conmutación en vivo por tema en `assets/js/roles.js` (`data-avatar-id`, `SHORT_LABELS`, fallback en 2 pasos), `assets/js/ui.js` (`updateThemeIndicators()`) e `index.php`.
- **Índices secundarios SQLite y telemetría de modelos:** añadidos en `api/Database.php` los 5 índices `idx_tasks_project_status`, `idx_comments_task`, `idx_token_usage_sprint_role`, `idx_meetings_project` e `idx_decisions_project`, junto con `MAX(model) as model` en `LlmService::getUsageSummary()`.
- **Modo `--code-only` permanente y `-NoPause` en `bin/grafo-instalar.ps1`:** el instalador ejecuta siempre `G extract . --code-only` (con `GRAPHIFY_BACKEND=none`) para no indexar archivos `.md` y admite `-NoPause` para ejecución desatendida sin bloqueo en `Read-Host`.
- **Salud y sincronización ligera de grafos (M5 / M4):** endpoints `GET /api/graph/health` (`tasks.php?action=graph_health`, permitido con `VIEW_TOKEN`) y `POST /api/graph/sync` (`action=sync_bitacora`), más el indicador ligero `#graph-health-pill` y popover `#graph-health-popover` en `index.php` para consultar `graphify-out/GRAPH_REPORT.md` vs `HEAD` y la bóveda `.agileforge/vault/` con cero overhead de LLM. Poda M4 de ruido en `.agileforge/grafos.md` y `.graphifyignore`.
- **Tool calling nativo para Google Gemini y costos reales (M2a):** `LlmService` (`googleRaw`/`googleText`/`googleFunctionCalls`, `thinkingConfig` en `gemini-3*` y `gemini-4*`, conteo de `thoughtsTokenCount` y soporte retrocompatible de `gemini-2.5-pro`/`gemini-2.5-flash` en `config/models.json`) y `DirectorService::runWithGoogleTools()` (`functionDeclarations` / `functionCall` / `functionResponse` preservando `thoughtSignature`), acumulando `cost_usd` real también en `runWithJsonProtocol()`. Selector enriquecido de modelos Gemini (`gemini-4-argon`, `gemini-4-hydrogen`, `gemini-3.8-flash`) y desglose por modelo en el modal de costos.
- **Subagentes multi-cliente en `bin/roles.php agents` (M2b):** soporte aditivo `--target=claude|antigravity|gemini|all` (default `claude`), generando `.gemini/agents/<id>.md` y skills progresivas `.agents/skills/af-<id>/SKILL.md` sin alterar `.claude/agents/<id>.md`.
- **Filtros multi-proyecto en MCP (`mcp-server`):** parámetros opcionales `project` en `list_meetings`/`list_decisions` y `project_id` en `record_decision` (bundles reconstruidos).
- **Curador de grafos (v0, experimental):** agente `graph-curator` (sonnet/medium) y comando `/agileforge:grafo [estado | construir | actualizar | bitacora | consultar "<pregunta>" | fuente <url>]`. Con [graphify](https://github.com/Graphify-Labs/graphify) mantiene dos grafos del proyecto abierto: el **grafo de la IA** (`graphify-out/`: `graph.json`, `GRAPH_REPORT.md`, `wiki/index.md`), que los agentes consultan en vez de leer archivos, y el **grafo bibliográfico**, un vault de Obsidian (`.agileforge/vault/`) con el mapa del código (`codigo/`), la bitácora del tablero (`bitacora/`), fichas de fuentes (`fuentes/`) y notas propias (`notas/`). Cero tokens por defecto (`GRAPHIFY_BACKEND=none`, solo código con AST local); los documentos entran solo si la receta elige un motor (`ollama`, `claude-cli` o una API). No es un rol del tablero: no toma, entrega ni aprueba historias, no instala nada y no toca código, configuración ni git. Deja en la memoria del equipo una nota "Mapa del grafo (graphify)".
- **Receta de grafos por proyecto:** plantilla `plugin/agileforge/templates/grafos.md` para `.agileforge/grafos.md` (exclusiones, motor semántico, carpeta del vault, si se versiona, cuándo actualizar, fuentes permitidas). Sin receta aprobada el curador no construye: propone un borrador y se detiene. Receta del propio AgileForge en borrador.
- **`plugin/agileforge/scripts/bitacora.mjs`:** vuelca el tablero al vault (una nota por historia, ADR, reunión, memoria, rol y sprint, con `[[wikilinks]]` entre ellas y con las notas del código de cada entrega). Solo GET (basta el token de vista), sin dependencias, incremental, respeta el límite de peticiones, no incluye prompts ni rutas del workspace, neutraliza HTML y wikilinks del contenido y nunca sobrescribe archivos que no generó o que alguien editó (manifiesto `.agileforge-bitacora.json`). Genera también `Inicio.md`, el índice de la bitácora y la bibliografía de `fuentes/`.
- **Skills `knowledge-graph` y `obsidian-vault`:** consultar el grafo antes de buscar con grep (la usan chief-architect, backend, frontend, qa-security y el Tester) y convenciones del vault (fichas bibliográficas, enlaces con ruta, qué carpetas no se editan). `dependency-mapping` empieza por el grafo si existe.
- **`bin\grafo-instalar.cmd` (Windows):** instala graphify si falta (uv, pipx o pip `--user`) y añade su carpeta al PATH del usuario para que los agentes lo encuentren; si la receta está en borrador te la muestra y solo sigue si escribes `s` (queda aprobada con tu nombre y la fecha); luego construye el grafo de la IA, el mapa del código y la bitácora en el vault con `GRAPHIFY_BACKEND=none`. Registro en `data\logs\grafo-instalar.log`.
- **Pruebas** `tests/grafo.test.mjs`: bitácora con el token de vista, enlaces, contenido hostil, modo incremental, notas ajenas o editadas, limpieza, `--dry-run`, rutas peligrosas y sin token; y que el curador no tenga herramientas para tocar historias.
- **Skills para apps de escritorio nativas y portátiles:** `csharp-dotnet` (C# y .NET 10), `avalonia-ui` (interfaces nativas con Avalonia/XAML), `app-portable` (apps que corren desde un USB o disco externo, con SQLite, secretos portátiles y publicación con PowerShell) y `claude-dotnet` (agentes con Claude y MCP desde .NET). Se asignan por proyecto con `.agileforge/roles/`, así no cargan contexto en proyectos PHP o web.
- **Roles en archivos (RFC-001, fase 1):** pack core en `plugin/agileforge/packs/core/` y roles propios del proyecto en `.agileforge/roles/`. El tablero decide por capacidades (lista cerrada de 9) en vez de IDs fijos: tomar, entregar, dictaminar, aprobar, prompt legal, historias sin asignar, moderación de reuniones e importación.
- **`php bin/roles.php list | validate | agents`:** lista, valida y genera los subagentes de Claude Code (`.claude/agents/<id>.md`) de los roles del proyecto, siempre con lista explícita de herramientas.
- **Capacidades visibles:** en la pestaña Equipo, en el estado de la API y en el brief de cada rol.

#### Cambiado
- El Director ya no toma ni entrega historias por MCP (orquesta, no ejecuta) y pedir cambios exige poder dictaminar, como aprobar.
- **Director:** con una receta de grafos aprobada, pide `actualizar` al Curador de grafos tras aprobaciones que cambien código y antes de `start_sprint`, y `consultar` antes de refactors o decisiones de arquitectura.
- `graphify-out/` y `.agileforge/vault/` quedan fuera de git: se regeneran y la bitácora copia datos del tablero.
- La skill heredada `graphify` (alias de ADR-005) apunta ahora a `knowledge-graph`, `/agileforge:grafo` y `dependency-mapping`.

#### Corregido
- **Bloques de corrección BUG-01 a BUG-11 (seguridad, aislamiento multi-proyecto, SQLite, scripts, UI/WCAG AA y validación de tipos):**
  - Validación estricta de escalares/cadenas en `update_jurisdiction` (`SettingController`, BUG-01), `evidence.files_changed`/`tests_run` en `submit_for_review` (`TaskController`, BUG-02) y `action` en `api/tasks.php` (BUG-10); bloqueo con `flock` en `Bootstrap::checkRateLimit()`.
  - IDs correlativos dinámicos (`BoardService::nextId`) y unicidad de proyecto en `ProjectController::importWorkspace()` (BUG-03); detección `409` en `id` duplicado de reunión y `422` si `project_id` no existe en `MeetingController::start()`, más normalización de alias/slugs (`chief-architect` → `lead_architect`, etc.) en `MeetingController` y `BoardService::matchRoleId()` (BUG-04).
  - Gobernanza del Director en `DirectorService`/`BoardService` (aislamiento al proyecto activo, locks, bloqueo `qa_approved` y prohibición de salto directo a `revision`, BUG-05), verificación `review()` por proyecto activo y `verifyDoDGitFiles()` restringido al workspace/raíz del motor.
  - Aislamiento multi-proyecto en `decisions`/`meetings` (`DecisionController`, `MeetingController`, `Repository`, evitando sobrescritura de ADRs entre proyectos con `409`, BUG-06) y prohibición de escritura en directorios críticos del motor (`data/`, `api/`, `config/`, `.git/`) en `save_meeting_to_workspace` y `generate_legal_doc` (BUG-07).
  - Siembra de `Database::seedDirectorRole()` alineada con `director.md` (`google`/`gemini-4-argon`), `Database::resolveModelId()` y fallbacks de precios Gemini (BUG-08); normalización M1 de roles en `bitacora.mjs` (memorias, comentarios, turnos, acuerdos, wikilinks seguros para `unknown` y filtro `?project=`, BUG-09) + actualización de `tasks.updated_at` en `Repository::addComment()` y escape seguro de `dbPath` en `bin/doctor.mjs`.
  - UI/WCAG AA (BUG-11): eliminación de bloque CSS duplicado y actualización de selector en `index.php`, focus trap `Tab`/`Shift+Tab` en `initModalA11y()` (`ui.js`), `aria-label` multi-idioma y soporte `"Claude Code / Antigravity"` en `i18n.js`, refresco síncrono de filtros/skills en `kanban.js` y renderizado explícito de `cost_usd` cero en `director.js`.
- Historias antiguas con la prioridad en inglés (`high`, `medium`, `critical`, `low`) se veían en inglés, con el color de «Media», y el filtro de prioridad no las encontraba. Al abrir la base se pasan a `alta`, `media`, `critica` y `baja`; el panel también las normaliza.

### English

#### Added
- **`software` pack and engineering specialists (`MEET-814` / `ADR-026`):** new official `plugin/agileforge/packs/software/` pack with 6 `RoleRegistry::validate()`-compliant definitions (`devops_release`, `data_performance`, `mcp_integrator`, `a11y_ux_auditor`, `tester`, `graph_curator`) plus 4 new subagents in `plugin/agileforge/agents/` (`devops-release.md`, `data-performance.md`, `mcp-integrator.md`, `a11y-ux-auditor.md`) synced to the Antigravity plugin. Added `--pack=core|software|all` (default `core`) in `bin/roles.php`, `RoleRegistry::packDir($pack)`, and multi-host slug aliases across `BoardService`, `MeetingController`, and `bitacora.mjs`.
- **Dual-theme adaptive avatars (14 agents × 2 variants = 28 PNGs):** added the 5 new dark icons (`graph_curator.png`, `devops_release.png`, `data_performance.png`, `mcp_integrator.png`, `a11y_ux_auditor.png`) and all 14 light-mode variants (`<id>-light.png`) in `assets/brand/avatars/` generated with Nano Banana, with live theme switching in `assets/js/roles.js` (`data-avatar-id`, `SHORT_LABELS`, 2-step fallback), `assets/js/ui.js` (`updateThemeIndicators()`), and `index.php`.
- **SQLite secondary indexes and model telemetry:** added 5 indexes in `api/Database.php` (`idx_tasks_project_status`, `idx_comments_task`, `idx_token_usage_sprint_role`, `idx_meetings_project`, `idx_decisions_project`) and `MAX(model) as model` in `LlmService::getUsageSummary()`.
- **Consistent `--code-only` and `-NoPause` in `bin/grafo-instalar.ps1`:** always runs `G extract . --code-only` (under `GRAPHIFY_BACKEND=none`) so `.md` files are not indexed into the code graph, and supports `-NoPause` for unattended runs without blocking on `Read-Host`.
- **Lightweight graph health & sync (M5 / M4):** `GET /api/graph/health` (`tasks.php?action=graph_health`, allowed with `VIEW_TOKEN`) and `POST /api/graph/sync` (`action=sync_bitacora`) endpoints, plus the `#graph-health-pill` badge and `#graph-health-popover` in `index.php` exposing `graphify-out/GRAPH_REPORT.md` vs `HEAD` and `.agileforge/vault/` freshness with zero LLM overhead. M4 noise exclusions in `.agileforge/grafos.md` and `.graphifyignore`.
- **Native Gemini tool calling & real cost accounting (M2a):** `LlmService` (`googleRaw`/`googleText`/`googleFunctionCalls`, `thinkingConfig` for `gemini-3*` and `gemini-4*`, `thoughtsTokenCount` billing and backward-compatible `gemini-2.5-pro`/`gemini-2.5-flash` entries in `config/models.json`) and `DirectorService::runWithGoogleTools()` (`functionDeclarations` / `functionCall` / `functionResponse` preserving `thoughtSignature`), plus real `cost_usd` accumulation in `runWithJsonProtocol()`. Enriched Gemini model selector (`gemini-4-argon`, `gemini-4-hydrogen`, `gemini-3.8-flash`) and per-model cost breakdown in UI.
- **Additive multi-client subagent generation in `bin/roles.php agents` (M2b):** `--target=claude|antigravity|gemini|all` (default `claude`), emitting `.gemini/agents/<id>.md` and progressive `.agents/skills/af-<id>/SKILL.md` skills without altering `.claude/agents/<id>.md`.
- **MCP multi-project filters (`mcp-server`):** optional `project` in `list_meetings`/`list_decisions` and `project_id` in `record_decision` (bundles rebuilt).
- **Graph Curator (v0, experimental):** `graph-curator` agent (sonnet/medium) and `/agileforge:grafo [estado | construir | actualizar | bitacora | consultar "<question>" | fuente <url>]` command. With [graphify](https://github.com/Graphify-Labs/graphify) it keeps two graphs of the open project: the **AI graph** (`graphify-out/`: `graph.json`, `GRAPH_REPORT.md`, `wiki/index.md`), which the agents query instead of reading files, and the **bibliography graph**, an Obsidian vault (`.agileforge/vault/`) with the code map (`codigo/`), the board log (`bitacora/`), source cards (`fuentes/`) and personal notes (`notas/`). Zero tokens by default (`GRAPHIFY_BACKEND=none`, code only, local AST); docs enter only if the recipe picks an engine (`ollama`, `claude-cli` or an API). It is not a board role: it does not claim, submit or approve stories, installs nothing and does not touch code, configuration or git. It keeps a "Mapa del grafo (graphify)" note in the team memory.
- **Per-project graph recipe:** template `plugin/agileforge/templates/grafos.md` for `.agileforge/grafos.md` (exclusions, semantic engine, vault folder, versioning, when to update, allowed sources). Without an approved recipe the curator does not build: it proposes a draft and stops. AgileForge's own recipe is included as a draft.
- **`plugin/agileforge/scripts/bitacora.mjs`:** exports the board to the vault (one note per story, ADR, meeting, memory, role and sprint, with `[[wikilinks]]` between them and to the code notes of each delivery). GET only (the view token is enough), no dependencies, incremental, rate-limit aware, leaves out prompts and workspace paths, neutralizes HTML and wikilinks in the content, and never overwrites files it did not generate or that someone edited (`.agileforge-bitacora.json` manifest). It also writes `Inicio.md`, the log index and the `fuentes/` bibliography.
- **`knowledge-graph` and `obsidian-vault` skills:** query the graph before grepping (used by chief-architect, backend, frontend, qa-security and the Tester) and vault conventions (source cards, path links, folders that are not edited by hand). `dependency-mapping` starts from the graph when there is one.
- **`bin\grafo-instalar.cmd` (Windows):** installs graphify if missing (uv, pipx or pip `--user`) and adds it to the user PATH so the agents can find it; if the recipe is a draft it shows it and only continues if you type `s` (it is then approved with your name and the date); then it builds the AI graph, the code map and the board log in the vault with `GRAPHIFY_BACKEND=none`. Log in `data\logs\grafo-instalar.log`.
- **Tests** `tests/grafo.test.mjs`: log with the view token, links, hostile content, incremental mode, foreign or edited notes, cleanup, `--dry-run`, dangerous paths and no token; and the curator has no tools to change stories.
- **Skills for native, portable desktop apps:** `csharp-dotnet` (C# and .NET 10), `avalonia-ui` (native UIs with Avalonia/XAML), `app-portable` (apps that run from a USB stick or external drive, with SQLite, portable secrets and PowerShell publishing) and `claude-dotnet` (agents with Claude and MCP from .NET). They are assigned per project through `.agileforge/roles/`, so they add no context to PHP or web projects.
- **Roles in files (RFC-001, phase 1):** core pack in `plugin/agileforge/packs/core/` and project roles in `.agileforge/roles/`. The board decides by capabilities (closed list of 9) instead of fixed IDs: claim, submit, review, approve, legal prompt, unassigned stories, meeting moderation and import.
- **`php bin/roles.php list | validate | agents`:** lists, validates and generates Claude Code subagents (`.claude/agents/<id>.md`) for project roles, always with an explicit tool list.
- **Visible capabilities:** in the Team tab, in the API state and in each role's brief.

#### Changed
- The Director no longer claims or submits stories over MCP (it orchestrates, it does not execute), and requesting changes requires review capability, like approving.
- **Director:** with an approved graph recipe, it asks the Graph Curator to `actualizar` after approvals that change code and before `start_sprint`, and to `consultar` before refactors or architecture decisions.
- `graphify-out/` and `.agileforge/vault/` are kept out of git: they are regenerated and the log copies board data.
- The legacy `graphify` skill (ADR-005 alias) now points to `knowledge-graph`, `/agileforge:grafo` and `dependency-mapping`.

#### Fixed
- **BUG-01 to BUG-11 fix wave (security, multi-project isolation, SQLite, CLI scripts, UI/WCAG AA and type validation):**
  - Strict scalar/string validation in `SettingController::updateJurisdiction` (BUG-01), `submit_for_review` `evidence.files_changed`/`tests_run` (`TaskController`, BUG-02), and `action` in `api/tasks.php` (BUG-10); atomic `flock` in `Bootstrap::checkRateLimit()`.
  - Dynamic `BoardService::nextId` task IDs and unique project ID generation in `ProjectController::importWorkspace()` (BUG-03); `409` on duplicate meeting ID, `422` on nonexistent `project_id`, and canonical role-slug normalization (`chief-architect` → `lead_architect`, etc.) in `MeetingController` and `BoardService::matchRoleId()` (BUG-04).
  - Director board guardrails in `DirectorService`/`BoardService` (active-project isolation, locks, `qa_approved` freeze, blocking direct jump to `revision`, BUG-05), active-project enforcement in `TaskController::review()`, and workspace/app-root boundary checks in `verifyDoDGitFiles()`.
  - Multi-project ADR/meeting segregation (`DecisionController`, `MeetingController`, `Repository`, returning `409` on cross-project ADR overwrite, BUG-06) and blocking writes inside critical engine directories (`data/`, `api/`, `config/`, `.git/`) in `save_meeting_to_workspace` and `generate_legal_doc` (BUG-07).
  - `Database::seedDirectorRole()` aligned with `director.md` (`google`/`gemini-4-argon`), `Database::resolveModelId()`, and Gemini pricing fallbacks (BUG-08); M1 role normalization in `bitacora.mjs` (memories, comments, turns, action items, safe plain rendering for `unknown`, and `?project=` filtering, BUG-09) plus `tasks.updated_at` refresh in `Repository::addComment()` and safe `dbPath` env passing in `bin/doctor.mjs`.
  - UI/WCAG AA fixes (BUG-11): removed duplicate CSS block and updated Gemini provider option in `index.php`, `Tab`/`Shift+Tab` focus trap in `initModalA11y()` (`ui.js`), `aria-label` i18n and `"Claude Code / Antigravity"` strings in `i18n.js`, synchronous filter/skill refresh in `kanban.js`, and explicit zero-value rendering for `cost_usd` in `director.js`.
- Older stories with an English priority (`high`, `medium`, `critical`, `low`) showed in English with the "Medium" colour, and the priority filter missed them. They are migrated to `alta`, `media`, `critica` and `baja` when the database opens; the panel normalizes them too.

## [2.4.0] - 2026-11-10

### Español

#### Añadido
- **Tester (v0, experimental):** agente `tester` (opus) y comando `/agileforge:probar [alcance]`. Encuentra fallos y los demuestra con pruebas ejecutables en un entorno desechable; no arregla código, no aprueba y no prioriza. Método: reglas de negocio primero; cuatro ataques por regla (actor, estado, dueño y concurrencia); entradas hostiles; perfiles de la receta más "usuario nuevo" y "sin credenciales"; revisión de errores 500, log y `git status` tras cada tanda; interfaz al final. Cada bug confirmado se registra con `create_task` como `[BUG][critica|alta|media|baja] …`. Sin herramientas para tomar, entregar, dictaminar ni mover historias. No es un rol del tablero ni forma parte del pack core.
- **Receta de pruebas por proyecto:** plantilla `plugin/agileforge/templates/testing.md` para `.agileforge/testing.md` (entorno desechable, datos de ejemplo, perfiles con credenciales de prueba, log, límite de peticiones, reinicio y apagado, y carpeta donde puede escribir el tester). Sin receta aprobada el tester no prueba: propone un borrador y se detiene hasta que David lo apruebe.
- **Receta del propio AgileForge** (`.agileforge/testing.md`, en borrador): `npm test` con base temporal y carpeta temporal propia, y un entorno exploratorio en un clon limpio con tokens y log propios. Perfiles: token principal, token de vista, sin token y usuario nuevo.
- **Panel — identidad visual:** avatares de marca por rol (`assets/brand/avatars/`), ícono 1024 del plugin, portada social y tipografías servidas en local (`assets/fonts/`, sin peticiones externas).
- **Panel — detalle de historia:** bloque de revisión con el resumen de entrega, archivos, pruebas, datos de la aprobación de QA y el botón para firmar.
- **`npm run build:css`** para recompilar los estilos.

#### Cambiado
- **Director:** puede posponer un hallazgo del tester dejando el motivo con `add_comment`; no puede descartar ni cerrar hallazgos críticos o de seguridad (los decide David) y nunca borra historias de bug.
- **Panel — rediseño:** cabecera en una sola fila con panel de ajustes (tema, idioma, motor de IA, jurisdicción, carpeta, vista y manual), tablero visible sin desplazarse, Director plegable debajo del tablero, prioridad con icono además de color, nombres de rol únicos, feed de actividad en lenguaje llano y horas en hora local.
- **Panel — accesibilidad:** modales con `role="dialog"`, Escape cierra solo el de arriba y devuelve el foco; botones de mover con etiqueta y deshabilitados en los extremos; temas claros legibles.

#### Corregido
- El Laboratorio UX mostraba «5 de 10 (100%)»: ahora cuenta siempre las 10 heurísticas.
- La puntuación legal inventaba un 95% cuando no había dato; el pie mostraba «Versión 3.0.0».
- Se retiran del panel afirmaciones sin verificar («optimizaciones activas», insignias decorativas) y la inversión en IA muestra «No aplica» en modo plugin.
- `update_human_signoff` con `enabled` nulo o vacío apagaba la firma humana; ahora se rechaza con 422.
- Reuniones: horas de los turnos en UTC y turnos que mostraban el identificador del rol.
- Los modales más altos que la ventana (p. ej. Motor de IA) quedaban cortados y no se podían desplazar.

### English

#### Added
- **Tester (v0, experimental):** `tester` agent (opus) and `/agileforge:probar [scope]` command. It finds failures and proves them with executable tests in a disposable environment; it does not fix code, approve or prioritize. Method: business rules first; four attacks per rule (actor, state, owner and concurrency); hostile inputs; the recipe's profiles plus "new user" and "no credentials"; a check for 500 errors, the server log and `git status` after each round; the UI last. Each confirmed bug is logged with `create_task` as `[BUG][critica|alta|media|baja] …`. It has no tools to claim, submit, review or move stories. It is not a board role and is not part of the core pack.
- **Per-project test recipe:** template `plugin/agileforge/templates/testing.md` for `.agileforge/testing.md` (disposable environment, sample data, profiles with test credentials, log, rate limit, restart and shutdown, and the only folder the tester may write to). Without an approved recipe the tester does not test: it proposes a draft and stops until David approves it.
- **AgileForge's own recipe** (`.agileforge/testing.md`, draft): `npm test` with a temporary database and its own temporary folder, plus an exploratory environment in a clean clone with its own tokens and log. Profiles: main token, view token, no token and new user.
- **Panel — visual identity:** brand avatars per role (`assets/brand/avatars/`), 1024 plugin icon, social preview and locally served fonts (`assets/fonts/`, no external requests).
- **Panel — story detail:** review block with the delivery summary, files, tests, QA approval data and the sign-off button.
- **`npm run build:css`** to rebuild the styles.

#### Changed
- **Director:** may postpone a tester finding, leaving the reason with `add_comment`; cannot dismiss or close critical or security findings (David decides them) and never deletes bug stories.
- **Panel — redesign:** single-row header with a settings panel (theme, language, AI engine, jurisdiction, folder, view and manual), board visible without scrolling, collapsible Director below the board, priority with an icon as well as colour, unique role names, plain-language activity feed and local times.
- **Panel — accessibility:** modals with `role="dialog"`, Escape closes only the top one and restores focus; move buttons labelled and disabled at the ends; readable light themes.

#### Fixed
- The UX Lab showed "5 of 10 (100%)": it now always counts the 10 heuristics.
- The legal score invented 95% when there was no data; the footer showed "Version 3.0.0".
- Unverified claims removed from the panel ("active optimizations", decorative badges); AI spend shows "Not applicable" in plugin mode.
- `update_human_signoff` with a null or empty `enabled` turned human sign-off off; it is now rejected with 422.
- Meetings: turn times in UTC and turns showing the role identifier.
- Modals taller than the window (e.g. AI engine) were clipped and could not be scrolled.

---

## [2.3.0] - 2026-11-10

### Español

#### Añadido
- **Revisión independiente y firma humana (`human_signoff`):**
  - Ajuste configurable por proyecto (encendido por defecto) en la tabla `settings` (`{ "default": true, "projects": { "<project_id>": true|false } }`).
  - Con firma activa, `review_task approve` de QA no pasa la historia a `completada`: permanece en `revision` con la marca `qa_approved` (revisor, fecha, checklist, verificación y duración) dentro de `review_evidence` y registra el evento `qa_approved`. Solo la interfaz web (`client=web`) mediante el botón de firma humana pasa la historia a `completada`.
  - Con firma inactiva, `review_task approve` de QA completa la historia directamente.
  - Consolidación de memoria `MEM-TASK` activada únicamente al alcanzar el estado `completada`.
- **Barreras automáticas de entrega y revisión:**
  - `submit_for_review`: valida obligatoriamente que `evidence.tests_run` contenga al menos 1 prueba ejecutada y que `summary` tenga un mínimo de 20 caracteres (HTTP 422).
  - `review_task approve`: exige bloque `verification` con `commands_run` (mínimo 1 comando) y `notes` (mínimo 30 caracteres) (HTTP 422).
  - Tiempo mínimo de revisión: `review_task approve` rechaza revisiones prematuras si han transcurrido menos de `AGILEFORGE_MIN_REVIEW_SECONDS` (por defecto 60 segundos; configurable vía entorno o `.env`) desde el último evento `submitted_for_review` (HTTP 422).
  - Medición y registro de `review_duration_seconds` en eventos y evidencia.
- **Panel Web y UI:**
  - Insignia destacada "Aprobada por QA · falta tu firma" en las tarjetas de historias aprobadas técnicamente.
  - Botón de acción rápida "Firmar y Completar" para que el usuario registre la firma humana desde el tablero Kanban.
  - Insignia "Revisión rápida" si la revisión técnica duró menos de 300 segundos.
  - Modal e interruptor de gobernanza en los ajustes del proyecto para activar/desactivar la firma humana por proyecto.
- **Herramientas MCP y Agentes:**
  - Esquema de `submit_for_review` y `review_task` actualizado en el servidor MCP con tipado estricto en Zod.
  - Actualización de instrucciones y prompts para `qa-security` y `director`.

#### Corregido
- **Correcciones integrales de estabilidad y gobernanza (testeo 2.2.0):**
  - **Locks vigentes:** `update_task_status` y `update_task` desde clientes externos rechazan con HTTP 409 si la historia tiene un lock activo de otro rol; solo el rol dueño del lock o el panel web pueden moverla o editarla.
  - **Validación de rol en claim:** `claim_task` valida de forma temprana que `role_key` exista antes de cualquier otra comprobación (HTTP 422 si no existe).
  - **Roles en salas de reunión:** `start_meeting`, `add_meeting_turn` y `close_meeting` rechazan roles inexistentes con HTTP 422 (participantes, turnos y `assigned_to` en acuerdos). `convert_meeting_to_tasks` reasigna acuerdos con roles inválidos a `project_manager` sin arrojar error 500 y reporta el ajuste en la respuesta.
  - **Guardado de actas en workspace:** `save_meeting_to_workspace` guarda el acta en el workspace del proyecto de la reunión (resolviendo rutas relativas contra la raíz de la app igual que la DoD), impidiendo que se guarde en la raíz de AgileForge cuando el proyecto tiene su propio workspace.
  - **Aislamiento multi-proyecto:** `claim_task`, `submit_for_review`, `update_task_status`, `update_task` y `add_comment` desde clientes no web rechazan con HTTP 409 si la historia no pertenece al proyecto activo.
  - **Bloqueo de salto a revisión:** `update_task_status` hacia `revision` desde clientes no web responde HTTP 409 exigiendo el uso de `submit_for_review` con evidencia.
  - **Límites de entrada y unicidad:** longitud máxima de título de historia (≤ 200 caracteres, HTTP 422), contenido de comentario (≤ 5000 caracteres y rol existente, HTTP 422), nombre de proyecto (≤ 120 caracteres HTTP 422 y prevención de nombres duplicados exactos HTTP 409), y descripción de skill (≤ 1000 caracteres, HTTP 422).
  - **Tipografía y recursos 100% locales:** eliminación de fuentes remotas de Google Fonts en `index.php`, sirviendo una pila de fuentes del sistema moderna y monospace local con cero peticiones externas al cargar.
- **Invalidación y protección de la marca `qa_approved`:**
  - Bloqueo de operaciones de modificación (`claim_task`, `update_task_status`, `update_task`) por clientes externos (no web) sobre historias con `qa_approved` activo esperando firma humana (HTTP 409).
  - Revocación automática de `qa_approved` y registro del evento `qa_approval_revoked` ante solicitudes de cambio (`request_changes`) o cuando el panel web mueve la historia a un estado distinto de `completada`.
  - Prevención de aprobaciones dobles: `review_task approve` sobre historias ya aprobadas devuelve HTTP 409 sin duplicar eventos ni comentarios.
- **Seguridad y validación del interruptor de firma humana:**
  - Exigencia estricta de `client=web` para modificar `human_signoff` (HTTP 403 para otros clientes).
  - Validación booleana estricta con `FILTER_VALIDATE_BOOLEAN` y comprobación de existencia del `project_id` (HTTP 404).
  - Validación de tipos en `verification.commands_run` aceptando únicamente cadenas de texto no vacías (HTTP 422) previniendo advertencias de PHP.

### English

#### Added
- **Independent review & human signoff (`human_signoff`):**
  - Per-project toggle in `settings` table (`{ "default": true, "projects": { "<project_id>": true|false } }`, enabled by default).
  - When enabled, QA approval via `review_task approve` keeps the story in `revision` status, records `qa_approved` metadata and event, and awaits human signoff from the web UI (`client=web`).
  - When disabled, QA approval transitions directly to `completada`.
  - Task completion memory (`MEM-TASK`) only consolidates upon transition to `completada`.
- **Automated gates for submission and review:**
  - `submit_for_review` enforces non-empty `evidence.tests_run` and minimum 20-character `summary` (HTTP 422).
  - `review_task approve` requires a `verification` block containing at least 1 command in `commands_run` and minimum 30-character `notes` (HTTP 422).
  - Enforced minimum review duration via `AGILEFORGE_MIN_REVIEW_SECONDS` (default 60s) calculated against the last `submitted_for_review` event (HTTP 422).
  - Measurement and storage of `review_duration_seconds`.
- **Web Dashboard & UI:**
  - Badge "Aprobada por QA · falta tu firma" on Kanban story cards.
  - One-click "Firmar y Completar" button on QA-approved cards.
  - "Revisión rápida" badge when technical review completed in under 300 seconds.
  - Project settings modal with toggle switch for human signoff.
- **MCP Server & Agents:**
  - Updated Zod input schemas for `submit_for_review` and `review_task` in MCP server.
  - Prompt updates for `qa-security` and `director` agents.

#### Fixed
- **Testing and governance bug fixes:**
  - **Active task locks:** `update_task_status` and `update_task` from non-web clients return HTTP 409 if another role holds an active lock; only the lock owner or the web UI can move or edit the story.
  - **Early role validation on claim:** `claim_task` validates `role_key` existence prior to any other checks (HTTP 422 if invalid).
  - **Meeting role validation & graceful conversion:** `start_meeting`, `add_meeting_turn`, and `close_meeting` reject nonexistent roles with HTTP 422 (participants, turns, and action item assignees). `convert_meeting_to_tasks` safely reassigns tasks with invalid legacy roles to `project_manager` without throwing 500 errors and notes the fallback in the response.
  - **Meeting minutes in project workspace:** `save_meeting_to_workspace` resolves and saves markdown minutes to the meeting project's configured workspace path instead of AgileForge app root.
  - **Cross-project isolation:** `claim_task`, `submit_for_review`, `update_task_status`, `update_task`, and `add_comment` reject operations on stories belonging to other projects with HTTP 409 for non-web clients.
  - **Gatekeeping direct revision transition:** `update_task_status` transitioning to `revision` from non-web clients returns HTTP 409, directing users to `submit_for_review`.
  - **Field limits & project uniqueness:** title limit (≤ 200 chars, HTTP 422), comment content limit (≤ 5000 chars with valid role, HTTP 422), project name limit (≤ 120 chars HTTP 422 and exact duplicate rejection HTTP 409), and skill description limit (≤ 1000 chars, HTTP 422).
  - **Zero external typography requests:** removed Google Fonts dependency from `index.php`, adopting a fast local system font stack.
- **Invalidation and protection of `qa_approved` mark:**
  - Blocked non-web operations (`claim_task`, `update_task_status`, `update_task`) on tasks in `revision` with active `qa_approved` awaiting human signoff (HTTP 409).
  - Automatic revocation of `qa_approved` and dispatch of `qa_approval_revoked` event when QA requests changes (`request_changes`) or web moves story to any non-completed state.
  - Double approval guard: `review_task approve` on already approved stories returns HTTP 409 without duplicating events or comments.
- **Security & validation for human signoff toggle:**
  - Enforced `client=web` requirement for `human_signoff` mutations (HTTP 403).
  - Strict boolean validation using `FILTER_VALIDATE_BOOLEAN` and project existence verification (HTTP 404).
  - Type-safe validation in `verification.commands_run` accepting only non-empty strings (HTTP 422), avoiding PHP array-to-string notices.

---

## [2.2.0] - 2026-11-09

### Español

#### Añadido
- **Memoria nodular por proyecto y rol:**
  - Sistema de memoria interna persistente (`memories`) clasificada por tipo (`progress`, `decision`, `learning`, `scratchpad`, `domain`) con puntuación de importancia (1 a 10).
  - Herramientas MCP `list_memories`, `get_memory`, `remember` y `forget` disponibles para el Director y todos los subagentes especialistas (`backend`, `frontend`, `chief-architect`, `qa-security`, `legal-compliance`, `project-manager`, `creative-director`).
  - Inyección automática de las 5 memorias más relevantes del rol en `GET roles/{id}/brief` y en el `system_prompt` del subagente.
  - Consolidación determinista al completar historias (`MEM-TASK-<id>`) evitando duplicados y desactivación automática si la historia se reabre.
- **Presupuesto y contabilidad por sprint:**
  - Asociación estricta del `sprint_id` activo en la tabla `ai_token_usage` (reemplazando valor `'default'`).
  - Cálculo de `costs_summary` en `Repository::getFullState` y `SprintController::status` filtrado por el sprint activo.
  - Modal de costos y banner del sprint comparan el gasto contra el límite del sprint activo en lugar del acumulado histórico global.
- **Tailwind CSS local:**
  - Distribución local de hojas de estilo Tailwind en `assets/css/` para operación offline sin depender de CDN externa.
- **Documentación de diseño y arquitectura:**
  - `docs/RFC-001`: Registro canónico de roles en archivos, matriz cerrada de capacidades y Forja de Agentes (Forjar, Templar en sandbox aislado por UUID, Armería y Aleaciones).
  - `docs/RFC-002`: Repositorio autoinstalable, único comando de diagnóstico `doctor` en Node.js, concurrencia multiproceso con `WAL` y `BEGIN IMMEDIATE`, y plan de port a Node.js 22 LTS.

#### Corregido
- **Validación de Definition of Done (DoD) con Git:**
  - Ejecución de comandos `git` extraída fuera de `Database::transaction`, eliminando bloqueos de SQLite durante la validación de archivos.
  - Soporte para rutas absolutas y relativas con `./`.
  - Diagnóstico explícito si `git` no está disponible en el PATH del sistema o `exec` está deshabilitado.
- **Streaming SSE y estabilidad de Chat:**
  - Corrección de `TypeError` en `ob_implicit_flush(true)` bajo `declare(strict_types=1);`.
  - Eliminación del retraso artificial con `usleep(15000)`; emisión inmediata de deltas.
  - Validación de disponibilidad de motor en Director antes de negociar SSE; respuesta síncrona JSON descriptiva si no tiene motor configurado.
  - Manejo de evento `done` con error en `assets/js/chat.js` mostrando aviso informativo en modo plugin.
- **Pulido general y validaciones:**
  - Cálculo de locks de 30 minutos y fecha de fin de sprint (`ends_at`) en formato UTC.
  - Feed de actividad reciente filtrado estrictamente por el proyecto activo.
  - Validación de skills contra el catálogo (`Repository::cleanSkillIds`) y redondeo de story points a la serie Fibonacci (1, 2, 3, 5, 8, 13).
  - Reuniones sin participantes con motor responden código HTTP 409 sin crear registros vacíos.
  - Sanitización de argumentos inline con `jsArg()` y `localTime()` en frontend para prevención de XSS.
  - Validación estricta de límites de memoria (título ≤ 200, contenido ≤ 4000) e ID alfanumérico seguro (`[A-Za-z0-9_-]`).
  - Validación numérica estricta en presupuesto de sprint (0 a 100,000 USD).
  - Corrección de llamadas `apiFetch` y `postAction` en panel de memoria y costos.
  - Lectura correcta de columnas de memoria (`content_text` e `importance_score`) en `RoleController::getBrief`.

---

### English

#### Added
- **Modular Project & Role Memory:**
  - Internal persistent memory system (`memories`) categorised by node type (`progress`, `decision`, `learning`, `scratchpad`, `domain`) with importance ranking (1 to 10).
  - MCP tools `list_memories`, `get_memory`, `remember`, and `forget` enabled for Director and all specialist subagents (`backend`, `frontend`, `chief-architect`, `qa-security`, `legal-compliance`, `project-manager`, `creative-director`).
  - Automatic injection of top-5 active role memories into `GET roles/{id}/brief` and subagent `system_prompt`.
  - Deterministic story consolidation (`MEM-TASK-<id>`) preventing duplicates on task completion and auto-deactivation upon story reopening.
- **Per-Sprint Budgeting & Token Accounting:**
  - Strict recording of active `sprint_id` in `ai_token_usage` table (replacing hardcoded `'default'`).
  - Sprint-scoped `costs_summary` in `Repository::getFullState` and `SprintController::status`.
  - Cost modal and sprint banner evaluate spend against the active sprint budget rather than all-time database totals.
- **Local Tailwind CSS:**
  - Bundled local Tailwind styles in `assets/css/` enabling full offline operation without CDN dependencies.
- **Design & Architecture Documentation:**
  - `docs/RFC-001`: File-based role registry, closed capability matrix, and Agent Forge lifecycle (Forge, Temper with UUID-isolated sandbox, Armory, and Alloys).
  - `docs/RFC-002`: Self-installing repo, unified Node.js `doctor` check, multiprocess concurrency with `WAL` and `BEGIN IMMEDIATE`, and Node.js 22 LTS port roadmap.

#### Fixed
- **DoD Git Verification:**
  - Git command validation moved outside `Database::transaction`, preventing SQLite lock contention during evidence inspection.
  - Full support for absolute paths and relative `./` paths.
  - Clear diagnostics returned when `git` is absent from PATH or `exec()` is restricted.
- **SSE Streaming & Chat Stability:**
  - Fixed `TypeError` in `ob_implicit_flush(true)` under strict types.
  - Removed artificial `usleep(15000)` replay delay; deltas stream immediately.
  - Director verifies engine readiness before initiating SSE; falls back to synchronous JSON response when unconfigured.
  - Frontend client handles `done` error payloads, surfacing informative plugin mode toasts.
- **General Polish & Security:**
  - 30-minute lock TTL and sprint `ends_at` calculated in standard UTC.
  - Recent activity feed strictly filtered by active project.
  - Skill validation against official catalog (`Repository::cleanSkillIds`) and Fibonacci rounding for story points (1, 2, 3, 5, 8, 13).
  - Meetings with no engine-ready participants return HTTP 409 without creating orphan rows.
  - Inline event handling escaped via `jsArg()` and `localTime()` preventing XSS.
  - Memory ID validation (`[A-Za-z0-9_-]`, max 80 chars) and cross-project overwrite safeguards.
  - Sprint budget numeric range validation (0 to 100,000 USD).
  - Fixed `apiFetch` call signatures using `postAction()` in memory and cost modals.
  - Fixed column mapping (`content_text` and `importance_score`) in `RoleController::getBrief`.

