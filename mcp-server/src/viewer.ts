#!/usr/bin/env node
/**
 * AgileForge Vista — servidor MCP de SOLO LECTURA. Bundle: plugin/agileforge-vista.
 * No importa nada de escritura (client-write, tools/write, tools/engine).
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { sessionBriefMain } from './brief.js';
import { ReadClient } from './client.js';
import { loadConfig } from './config.js';
import { registerPrompts } from './prompts.js';
import { registerReadResources, registerReadTools } from './tools/read.js';
import { registerUiAppResource } from './ui-app.js';

const cfg = loadConfig('vista');

if (process.argv.includes('--session-brief')) {
  await sessionBriefMain(cfg);
}

const client = new ReadClient(cfg);
const VERSION = '2.4.0';
const server = new McpServer({ name: 'agileforge-vista', version: VERSION });

registerReadTools(server, client);
registerReadResources(server, client, { roles: false });
registerUiAppResource(server, client);
registerPrompts(server, 'vista');

await server.connect(new StdioServerTransport());
