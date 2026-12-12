/**
 * Tablero en tiempo real: lee el stream SSE de api/index.php/stream con fetch (el token va en cabecera,
 * nunca en la URL, ADR-004) y avisa al panel de cada evento. Reconecta con Last-Event-ID y retroceso
 * exponencial; mientras no hay conexión, el panel sigue con su refresco periódico.
 */
import { apiFetch } from './state.js';

const STREAM_URL = 'api/index.php/stream';
const MAX_BACKOFF_MS = 30000;

/** Separa un bloque de texto SSE en eventos completos y devuelve el resto sin terminar. */
export function parseSseChunk(buffer) {
    const events = [];
    const blocks = buffer.replace(/\r\n/g, '\n').split('\n\n');
    const rest = blocks.pop() ?? '';
    for (const block of blocks) {
        let id = null;
        let type = 'message';
        const data = [];
        for (const line of block.split('\n')) {
            if (line === '' || line.startsWith(':')) continue;
            const idx = line.indexOf(':');
            const field = idx === -1 ? line : line.slice(0, idx);
            const value = idx === -1 ? '' : line.slice(idx + 1).replace(/^ /, '');
            if (field === 'id') id = value;
            else if (field === 'event') type = value;
            else if (field === 'data') data.push(value);
        }
        if (data.length) events.push({ id, type, data: data.join('\n') });
    }
    return { events, rest };
}

/**
 * Abre el stream y llama a onEvent(evento) por cada cambio del tablero.
 * onStatus(bool) indica si hay conexión en vivo: solo pasa a false si la reconexión falla o la pestaña se
 * oculta, no en el cierre normal que hace el servidor cada ~25 s. project() devuelve el proyecto que se
 * está viendo (si cambia, el stream se reabre con él). Con la pestaña oculta el stream se cierra para no
 * ocupar un worker de PHP. Devuelve una función para cerrarlo.
 */
export function connectBoardStream({ onEvent, onStatus = () => {}, project = () => '', doc = globalThis.document }) {
    let lastId = null;
    let stopped = false;
    let backoff = 1000;
    let controller = null;
    let retryTimer = null;
    let live = false;
    let openProject = '';

    const setLive = (v) => {
        if (v !== live) {
            live = v;
            onStatus(v);
        }
    };
    const hidden = () => doc?.visibilityState === 'hidden';

    const schedule = (delay, failed) => {
        if (stopped || hidden()) return;
        if (failed) setLive(false);
        clearTimeout(retryTimer);
        retryTimer = setTimeout(open, delay);
    };

    async function open() {
        if (stopped || hidden()) return;
        controller = new AbortController();
        const headers = { Accept: 'text/event-stream' };
        openProject = String(project() || '');
        if (lastId) headers['Last-Event-ID'] = lastId;
        const url = openProject ? `${STREAM_URL}?project=${encodeURIComponent(openProject)}` : STREAM_URL;
        try {
            const res = await apiFetch(url, { headers, signal: controller.signal, cache: 'no-store' });
            if (!res.ok || !res.body || !(res.headers.get('Content-Type') || '').includes('text/event-stream')) {
                // 503 = el servidor no tiene huecos para más streams: respeta Retry-After
                const after = Number(res.headers.get('Retry-After'));
                schedule(Number.isFinite(after) && after > 0 ? after * 1000 : backoff, true);
                backoff = Math.min(MAX_BACKOFF_MS, backoff * 2);
                return;
            }
            setLive(true);
            backoff = 1000;
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            for (;;) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const { events, rest } = parseSseChunk(buffer);
                buffer = rest;
                for (const ev of events) {
                    if (ev.id) lastId = ev.id;
                    if (ev.type !== 'board') continue;
                    try {
                        onEvent(JSON.parse(ev.data));
                    } catch (err) {
                        console.warn('AgileForge: evento SSE no válido', err);
                    }
                }
                if (String(project() || '') !== openProject) {
                    // Cambio de proyecto: los ids siguen siendo globales, pero el filtro es otro
                    controller.abort();
                    break;
                }
            }
            // Cierre normal del servidor (~25 s, para no agotar workers de PHP): se reconecta sin marcar caída.
            schedule(300, false);
        } catch (err) {
            if (stopped) return;
            if (err?.name === 'AbortError') {
                if (!hidden()) schedule(0, false);
                return;
            }
            schedule(backoff, true);
            backoff = Math.min(MAX_BACKOFF_MS, backoff * 2);
        }
    }

    const onVisibility = () => {
        if (stopped) return;
        if (hidden()) {
            clearTimeout(retryTimer);
            controller?.abort();
            setLive(false);
        } else {
            backoff = 1000;
            schedule(0, false);
        }
    };
    doc?.addEventListener?.('visibilitychange', onVisibility);

    open();
    return () => {
        stopped = true;
        doc?.removeEventListener?.('visibilitychange', onVisibility);
        clearTimeout(retryTimer);
        controller?.abort();
        setLive(false);
    };
}
