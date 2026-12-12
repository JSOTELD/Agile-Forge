#!/usr/bin/env node
/** AgileForge MCP — servidor completo (lectura + escritura). Bundle: plugin/agileforge. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { sessionBriefMain } from './brief.js';
import { WriteClient } from './client-write.js';
import { envWantsView, loadConfig } from './config.js';
import { startStreamableHttpServer } from './http.js';
import { registerPrompts } from './prompts.js';
import { registerEngineTools } from './tools/engine.js';
import { registerReadResources, registerReadTools } from './tools/read.js';
import { registerWriteTools } from './tools/write.js';
import { flushOnExit, instrumentTools, ToolTracer, traceEnabled } from './tools/spans.js';
import { registerUiAppResource } from './ui-app.js';
const VERSION = '3.0.3';
// AGILEFORGE_MODE=vista degrada este servidor a solo lectura (usa el token de vista).
const cfg = loadConfig(envWantsView() ? 'vista' : 'control');
if (process.argv.includes('--session-brief')) {
    await sessionBriefMain(cfg);
}
const client = new WriteClient(cfg);
const wantsHttp = process.argv.includes('--http') || (process.env.AGILEFORGE_MCP_TRANSPORT || '').toLowerCase() === 'http';
// Traza OTel GenAI por historia (modo control). AGILEFORGE_TRACE=0 la desactiva.
const tracer = cfg.mode === 'control' && traceEnabled()
    ? new ToolTracer(client, process.env.AGILEFORGE_ROLE?.trim().slice(0, 60) || undefined, Date.now, wantsHttp ? 'tcp' : 'pipe')
    : null;
// Vacía los spans pendientes al salir, al cerrarse stdin o con SIGTERM/SIGINT (el lote no mantiene vivo el proceso).
if (tracer)
    flushOnExit(tracer);
function createServer() {
    const server = new McpServer({ name: 'agileforge', version: VERSION });
    if (tracer)
        instrumentTools(server, tracer);
    registerReadTools(server, client);
    registerReadResources(server, client, { roles: cfg.mode === 'control' });
    registerUiAppResource(server, client);
    registerPrompts(server, cfg.mode);
    if (cfg.mode === 'control') {
        registerWriteTools(server, client);
        if (cfg.engineTools)
            registerEngineTools(server, client);
    }
    return server;
}
if (wantsHttp) {
    const portArg = process.argv.find((a) => a.startsWith('--port='));
    const port = Number(portArg ? portArg.slice(7) : (process.env.AGILEFORGE_MCP_PORT || 3100));
    const host = process.env.AGILEFORGE_MCP_HOST || '127.0.0.1';
    const authToken = process.env.AGILEFORGE_MCP_HTTP_TOKEN || undefined;
    // AUD-M-03: fuera de loopback el transporte HTTP expone escrituras; se exige token propio.
    if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host.toLowerCase()) && !authToken) {
        process.stderr.write('AgileForge MCP: AGILEFORGE_MCP_HOST no es loopback; define AGILEFORGE_MCP_HTTP_TOKEN o usa 127.0.0.1.\n');
        process.exit(2);
    }
    const started = await startStreamableHttpServer(createServer, {
        host,
        port: Number.isFinite(port) ? port : 3100,
        authToken,
        serverName: 'agileforge',
        version: VERSION,
    });
    process.stderr.write(`AgileForge MCP Streamable HTTP escuchando en http://${host}:${started.port}/mcp\n`);
}
else {
    await createServer().connect(new StdioServerTransport());
}
