---
name: performance-budget
description: Úsala cuando una historia añada recursos, scripts, imágenes, consultas o lógica por fotograma y debas mantener la web, la API o el juego dentro de un presupuesto medible de rendimiento.
title: "Presupuesto de rendimiento"
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering","performance","web-vitals","games"]
---
<!-- af-audit: familia-3 -->

# Presupuesto de rendimiento

## Cuándo usarla
Al añadir librerías, fuentes, imágenes, polling, endpoints, vistas con listas largas, o sistemas que corren cada fotograma (IA, física, red, partículas, shaders).

## Regla de oro
Mide antes, cambia una cosa, mide igual después. Si la mejora queda dentro del ruido, revierte. Anota cada intento, también los revertidos.

## Presupuestos web (percentil 75, móvil, red lenta simulada)
| Métrica | Bueno | Revisar | Malo |
|---|---|---|---|
| LCP | ≤ 2,5 s | ≤ 4 s | > 4 s |
| INP | ≤ 200 ms | ≤ 500 ms | > 500 ms |
| CLS | ≤ 0,1 | ≤ 0,25 | > 0,25 |

- TTFB ≤ 600 ms. JS inicial ≤ 170 KB comprimido; CSS crítico ≤ 50 KB; imagen héroe ≤ 150 KB.
- Lighthouse rendimiento ≥ 90 en móvil. Lighthouse es laboratorio: no mide INP; usa TBT como indicador y confirma INP en campo (`web-vitals`).
- API: p95 ≤ 300 ms y p99 ≤ 1 s en local con datos realistas; ninguna consulta N+1.

## Presupuestos de juego y tiempo real
| Objetivo | Fotograma | Reparto orientativo |
|---|---|---|
| 60 fps | 16,6 ms | lógica ≤ 4 ms, física ≤ 3 ms, render ≤ 8 ms, margen ≥ 1,5 ms |
| 30 fps | 33,3 ms | dobla los anteriores; el margen no baja de 3 ms |
| 90/120 fps (VR, competitivo) | 11,1 / 8,3 ms | define reparto en el GDD |

- Mide el **peor** fotograma, no la media: p99 del tiempo de fotograma y número de picos > presupuesto por minuto.
- Memoria: fija un techo por plataforma en el GDD (texturas, audio, heap) y vigila que no crezca entre escenas (fuga).
- Sin asignaciones por fotograma en bucles calientes (pools de objetos); sin búsquedas por nombre cada fotograma.
- Red: tasa de envío y tamaño de paquete presupuestados (por ejemplo, 20–30 Hz de snapshots y bytes por jugador); sin bloquear el hilo principal esperando red.
- Navegador (Canvas/WebGL): usa `requestAnimationFrame`; tareas > 50 ms en el hilo principal rompen el presupuesto.

## Pasos web
1. **Carga**: `<script type="module">` o `defer`; fuentes con `font-display: swap` y `preload` solo de la crítica; `preconnect` solo a orígenes usados.
2. **Imágenes**: AVIF/WebP, tamaños responsivos, `width`/`height` siempre (CLS), `loading="lazy"` salvo la del LCP, que lleva `fetchpriority="high"`.
3. **JS**: `import()` dinámico para lo no crítico; nada de librerías enteras para una función; trocea tareas > 50 ms; `debounce` en inputs.
4. **Red**: `Cache-Control` y `ETag` en estáticos; gzip o brotli; polling con intervalo creciente y pausa con `document.visibilityState`.
5. **Backend PHP**: opcache activo, índices según `EXPLAIN QUERY PLAN`, `LIMIT` acotado, sin consultas en bucles (skill `database-optimization`).
6. **DOM**: listas > 200 filas paginadas o virtualizadas.

## Anti-patrones
- Medir una sola vez en un equipo rápido y declarar victoria.
- Optimizar sin perfil: "creo que es la consulta".
- Comparar medias de fps en vez de picos.
- Tailwind CDN en producción, imágenes de varios MB, scripts bloqueantes en `<head>`.

## Cómo verificar
| Ámbito | Comando o evidencia |
|---|---|
| Web laboratorio | `npx lighthouse http://localhost/Open-to-code/ --only-categories=performance --output=json --output-path=./lh.json` (móvil por defecto; añade `--preset=desktop` para escritorio). Repite 3 veces y usa la mediana. `npx` descarga paquetes: pide permiso antes |
| Web CI | (pide permiso antes de instalar) `@lhci/cli` con `lhci autorun --collect.numberOfRuns=3` y aserciones (`largest-contentful-paint`, `cumulative-layout-shift`, `resource-summary:script:size`) |
| Web campo | `web-vitals` (`onLCP`, `onINP`, `onCLS`) en una página de prueba |
| API | p50/p95/p99 con 200 peticiones contra BD temporal (`AGILEFORGE_DB_PATH`) |
| Juego | Captura del perfilador del motor: tiempo de fotograma p99, picos, memoria al inicio y tras 10 min |

Plantillas de registro y configuración: [references/medicion.md](references/medicion.md).

## Reglas AgileForge
- Línea base y resultado en la misma tabla, con máquina, navegador o build y número de repeticiones.
- Las pruebas de carga nunca usan `data/agileforge.sqlite`; usa `AGILEFORGE_DB_PATH` temporal.
- Un presupuesto superado sin justificar bloquea el cierre; adjunta la tabla antes/después en `submit_for_review`.

## Fuentes y licencias
- web.dev, *Web Vitals* (umbrales LCP, INP, CLS en percentil 75) y documentación de Lighthouse CI (configuración `assert`, `numberOfRuns`), consultada con Context7.
- addyosmani/agent-skills, `performance-optimization` (MIT): flujo medir, aislar, corregir, verificar y registro de intentos revertidos. Ideas adaptadas, texto propio.
- alirezarezvani/claude-skills, `performance-profiler` (MIT): percentiles p50/p95/p99 como línea base. Su script Python no se copia.
- Presupuesto por fotograma: aritmética de fps (1000 ms / fps); reparto orientativo propio de AgileForge, ajustable en el GDD.
