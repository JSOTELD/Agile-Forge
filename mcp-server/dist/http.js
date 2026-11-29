/** Transporte Streamable HTTP (stateless) opcional para AgileForge MCP. */
import http from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
const MAX_BODY_BYTES = 1_048_576; // 1 MB
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
class PayloadTooLargeError extends Error {
}
function isLoopbackHostHeader(value) {
    if (!value)
        return false;
    const hostOnly = value.startsWith('[')
        ? value.slice(0, value.indexOf(']') + 1).toLowerCase()
        : value.split(':')[0].toLowerCase();
    return LOOPBACK_HOSTS.has(hostOnly);
}
function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;
        req.on('data', (c) => {
            total += c.length;
            if (total > MAX_BODY_BYTES) {
                req.destroy();
                reject(new PayloadTooLargeError('Payload Too Large'));
                return;
            }
            chunks.push(c);
        });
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
    const enforceLoopback = LOOPBACK_HOSTS.has(opts.host.toLowerCase());
    const httpServer = http.createServer(async (req, res) => {
        if (enforceLoopback) {
            if (!isLoopbackHostHeader(req.headers.host)) {
                res.writeHead(403, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ error: 'Forbidden: Host header must be localhost/loopback' }));
                return;
            }
            const origin = req.headers.origin;
            if (origin) {
                try {
                    const parsed = new URL(origin);
                    if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
                        res.writeHead(403, { 'content-type': 'application/json' });
                        res.end(JSON.stringify({ error: 'Forbidden: external Origin not allowed' }));
                        return;
                    }
                }
                catch {
                    res.writeHead(403, { 'content-type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Forbidden: invalid Origin' }));
                    return;
                }
            }
        }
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
        catch (e) {
            if (e instanceof PayloadTooLargeError) {
                res.writeHead(413, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ error: 'Payload Too Large (max 1 MB)' }));
                return;
            }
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
