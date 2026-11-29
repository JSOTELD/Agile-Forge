#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from '../config/env.js';
import { AgileDatabase } from '../db/database.js';
import { BoardExtrasService } from '../services/BoardExtrasService.js';
import { DirectorService } from '../services/DirectorService.js';
import { EventBus } from '../services/EventBus.js';
import { LlmService } from '../services/LlmService.js';
import { RoleRegistry } from '../services/RoleRegistry.js';
import { StandardsCatalog } from '../services/StandardsCatalog.js';
import { TaskService } from '../services/TaskService.js';
import { createAgileForgeMcpServer } from './server.js';

const cfg = loadConfig();
const adb = new AgileDatabase(cfg.dbPath);
const standards = new StandardsCatalog(cfg.rootDir);
const roles = new RoleRegistry(cfg.rootDir, standards);
roles.seedToDatabase(adb);
const bus = new EventBus();
const tasks = new TaskService(adb, roles, bus, cfg);
const extras = new BoardExtrasService(adb, tasks, roles, bus);
const llm = new LlmService(tasks);
const director = new DirectorService(adb, tasks, extras, roles, standards, llm, bus);
const mode = process.env.AGILEFORGE_MODE === 'vista' ? 'vista' : 'control';

const server = createAgileForgeMcpServer({ cfg, tasks, extras, roles, standards, director }, mode);
await server.connect(new StdioServerTransport());
