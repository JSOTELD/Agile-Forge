/** Transporte Streamable HTTP (stateless) opcional para AgileForge MCP. */
import http from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8').trim();
            if (!raw)
                return resolve(undefined);
            try {
                resolve(JSON.parse(raw));
            }
            catch (e) {
                reject(e);
            }
        });
        req.on('error', reject);
    });
}
export async function startStreamableHttpServer(createServer, opts) {
    const httpServer = http.createServer(async (req, res) => {
        const url = (req.url || '/').split('?')[0];
        if (url === '/health' && req.method === 'GET') {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: true, server: opts.serverName, version: opts.version, transport: 'streamable-http' }));
            return;
        }
        if (url !== '/mcp') {
            res.writeHead(404, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'Not Found' }));
            return;
        }
        if (opts.authToken) {
            const auth = req.headers.authorization || '';
            if (auth !== `Bearer ${opts.authToken}`) {
                res.writeHead(401, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ error: 'Unauthorized' }));
                return;
            }
        }
        if (req.method !== 'POST') {
            res.writeHead(405, { 'content-type': 'application/json', allow: 'POST' });
            res.end(JSON.stringify({ error: 'Method Not Allowed (stateless Streamable HTTP accepts POST /mcp)' }));
            return;
        }
        let body;
        try {
            body = await readJsonBody(req);
        }
        catch {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'Invalid JSON body' }));
            return;
        }
        const mcpServer = createServer();
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        res.on('close', () => {
            transport.close().catch(() => { });
            mcpServer.close().catch(() => { });
        });
        try {
            await mcpServer.connect(transport);
            await transport.handleRequest(req, res, body);
        }
        catch (err) {
            if (!res.headersSent) {
                res.writeHead(500, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ error: err?.message || 'Internal MCP HTTP error' }));
            }
        }
    });
    await new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(opts.port, opts.host, () => resolve());
    });
    const addr = httpServer.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : opts.port;
    return { server: httpServer, port: actualPort };
}
