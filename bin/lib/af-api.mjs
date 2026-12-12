/**
 * Cliente mínimo de la API REST de AgileForge para los scripts de bin/ (guard de reservas, worktree por historia).
 * Lee la conexión igual que el servidor MCP: AGILEFORGE_API_URL / AGILEFORGE_API_TOKEN o ~/.agileforge/config.json.
 * El token viaja solo en cabeceras (ADR-004): nunca en la URL ni en la salida.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function readJsonNoBom(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
}

export function loadConnection() {
  let apiUrl = (process.env.AGILEFORGE_API_URL || '').trim();
  let token = (process.env.AGILEFORGE_API_TOKEN || '').trim();
  const cfgFile = path.join(os.homedir(), '.agileforge', 'config.json');
  if ((!apiUrl || !token) && fs.existsSync(cfgFile)) {
    try {
      const cfg = readJsonNoBom(cfgFile);
      apiUrl = apiUrl || String(cfg.api_url || '').trim();
      token = token || String(cfg.api_token || '').trim();
    } catch (e) {
      throw new Error(`${cfgFile} no es JSON válido (${e.message}). Ejecuta: npm run connect`);
    }
  }
  if (!apiUrl || !token) {
    throw new Error('Falta la conexión con el panel. Ejecuta: npm run connect (o define AGILEFORGE_API_URL y AGILEFORGE_API_TOKEN).');
  }
  return {
    apiUrl: apiUrl.replace(/\/+$/, ''),
    token,
    agentId: (process.env.AGILEFORGE_AGENT_ID || '').trim() || null,
    agentKey: (process.env.AGILEFORGE_AGENT_KEY || '').trim() || null,
  };
}

export function routeUrl(apiUrl, route) {
  const r = route.replace(/^\/+/, '');
  return /\/index\.php$/.test(apiUrl) ? `${apiUrl}/${r}` : `${apiUrl}/index.php/${r}`;
}

export async function call(conn, method, route, body) {
  const headers = { Accept: 'application/json', Authorization: `Bearer ${conn.token}`, 'X-AgileForge-Token': conn.token };
  if (conn.agentId) {
    headers['X-AgileForge-Agent'] = conn.agentId;
    if (conn.agentKey) headers['X-AgileForge-Agent-Key'] = conn.agentKey;
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(routeUrl(conn.apiUrl, route), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    return { status: 0, json: null, error: `sin conexión con ${conn.apiUrl} (${e.cause?.code || e.name})` };
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json, error: res.ok ? null : (json?.error || `HTTP ${res.status}`) };
}
