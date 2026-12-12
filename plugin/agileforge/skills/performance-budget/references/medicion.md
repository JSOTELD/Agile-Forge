# Medición de rendimiento: plantillas

Referencia de apoyo para `performance-budget`.

## Registro de intentos

| Cambio | Métrica (antes → después) | Repeticiones | Decisión | Motivo |
|---|---|---|---|---|
| Diferir script de analítica | LCP 3,1 s → 2,4 s | 3 (mediana) | se queda | Fuera del ruido (±0,2 s) |
| Memoizar fila | INP 240 → 236 ms | 5 | revertido | Dentro del ruido |

Registra también lo revertido: evita repetir intentos inútiles.

## Lighthouse CI (`lighthouserc.json`)

```json
{
  "ci": {
    "collect": { "url": ["http://localhost/Open-to-code/"], "numberOfRuns": 3 },
    "assert": {
      "assertions": {
        "largest-contentful-paint": ["error", { "maxNumericValue": 2500 }],
        "cumulative-layout-shift": ["error", { "maxNumericValue": 0.1 }],
        "total-blocking-time": ["warn", { "maxNumericValue": 200 }],
        "resource-summary:script:size": ["error", { "maxNumericValue": 174080 }]
      }
    }
  }
}
```

- El paquete de la CLI es `@lhci/cli`; el paquete `lhci` sin ámbito no es el oficial.
- En `assertions`, los tamaños van en bytes (170 KB = 174 080 bytes); en `budget.json` van en KB.
- Instalar dependencias nuevas es una acción de "pregunta antes" (skill `security-hardening`).

## Latencia de API (sin dependencias)

```js
// node lat.mjs http://localhost/Open-to-code/api/tasks?limit=50
const url = process.argv[2];
const n = 200, t = [];
for (let i = 0; i < n; i++) {
  const s = performance.now();
  const r = await fetch(url, { headers: { Authorization: `Bearer ${process.env.AF_TOKEN ?? ''}` } });
  await r.arrayBuffer();
  t.push(performance.now() - s);
}
t.sort((a, b) => a - b);
const p = (q) => t[Math.min(n - 1, Math.floor(q * n))].toFixed(1);
console.log(`p50=${p(0.5)} p95=${p(0.95)} p99=${p(0.99)} ms`);
```

Ejecuta con el servidor apuntando a `AGILEFORGE_DB_PATH` temporal y un token de prueba; nunca imprimas el token.

## Juego: hoja de presupuesto

| Sistema | Presupuesto (ms a 60 fps) | Medido p99 | Picos > presupuesto/min |
|---|---|---|---|
| Lógica de juego e IA | 4,0 | | |
| Física | 3,0 | | |
| Render (CPU + GPU) | 8,0 | | |
| Margen | 1,6 | | |

Memoria: valor al cargar la escena, tras 10 minutos y tras volver al menú. Si crece en cada ciclo, hay fuga.
