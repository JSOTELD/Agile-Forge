#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig, VERSION } from './config/env.js';
import { AgileDatabase } from './db/database.js';
import { startUnifiedHttpServer } from './http/server.js';
import { createAgileForgeMcpServer } from './mcp/server.js';
import { BitacoraService } from './services/BitacoraService.js';
import { BoardExtrasService } from './services/BoardExtrasService.js';
import { DirectorService } from './services/DirectorService.js';
import { EventBus } from './services/EventBus.js';
import { LlmService } from './services/LlmService.js';
import { RoleRegistry } from './services/RoleRegistry.js';
import { StandardsCatalog } from './services/StandardsCatalog.js';
import { TaskService } from './services/TaskService.js';

const cmd = process.argv[2] || 'start';
const cfg = loadConfig();
const adb = new AgileDatabase(cfg.dbPath);
const standards = new StandardsCatalog(cfg.rootDir);
const roles = new RoleRegistry(cfg.rootDir, standards);
roles.seedToDatabase(adb);
const bus = new EventBus();
const tasks = new TaskService(adb, roles, bus, cfg);
const extras = new BoardExtrasService(adb, tasks, roles, bus);
const bitacora = new BitacoraService(cfg, tasks, extras, roles);
const llm = new LlmService(tasks);
const director = new DirectorService(adb, tasks, extras, roles, standards, llm, bus);

if (cmd === 'bitacora') {
  const dryRun = process.argv.includes('--dry-run');
  const outArg = process.argv.find((a) => a.startsWith('--out='));
  const res = bitacora.sync({ outDir: outArg ? outArg.slice(6) : undefined, dryRun });
  console.log(JSON.stringify(res, null, 2));
  adb.close();
  process.exit(0);
}

if (cmd === 'doctor') {
  const local = await llm.detectLocalAi();
  console.log(`🩺 AgileForge v${VERSION} Doctor`);
  console.log(`  ✓ Node.js: ${process.version}`);
  console.log(`  ✓ SQLite (node:sqlite WAL): ${cfg.dbPath}`);
  console.log(`  ✓ Roles cargados: ${roles.all().length} (errores: ${roles.errors.length})`);
  console.log(`  ✓ Estándares ISO/marcos: ${standards.list().length}`);
  console.log(`  ✓ Toolsets: ${cfg.toolsetsRaw}`);
  console.log(`  ${local.available ? '✓' : '⚠'} IA Local (Ollama): ${local.available ? `${local.models.length} modelo(s) en ${local.url}` : 'no detectada'}`);
  if (roles.errors.length) {
    console.error('Errores de roles:', roles.errors);
    process.exit(1);
  }
  adb.close();
  process.exit(0);
}

if (cmd === 'mcp') {
  const mode = process.argv.includes('--vista') || process.env.AGILEFORGE_MODE === 'vista' ? 'vista' : 'control';
  const server = createAgileForgeMcpServer({ cfg, tasks, extras, roles, standards, director }, mode);
  await server.connect(new StdioServerTransport());
} else {
  const portArg = process.argv.find((a) => a.startsWith('--port='));
  if (portArg) cfg.port = Number(portArg.slice(7));
  const started = await startUnifiedHttpServer({ cfg, adb, tasks, extras, roles, standards, bitacora, llm, director, bus });
  console.error(`🚀 AgileForge v${VERSION} escuchando en http://${cfg.host}:${started.port}`);
  console.error(`   · Web UI (Live SSE):  http://${cfg.host}:${started.port}/`);
  console.error(`   · API REST + SSE:     http://${cfg.host}:${started.port}/api/health`);
  console.error(`   · Streamable HTTP MCP: http://${cfg.host}:${started.port}/mcp`);
}
