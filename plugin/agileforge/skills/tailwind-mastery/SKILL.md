---
name: tailwind-mastery
description: Úsala cuando maquetes con Tailwind (CDN o compilado, v3 o v4) y necesites clases consistentes, tema enlazado a tokens y bajo coste de mantenimiento; detecta la versión antes de configurar.
title: "Tailwind con criterio"
category: design
level: Principal
status: active
tags: ["AgileForge","design","tailwind"]
---
<!-- af-audit: familia-1 -->

# Tailwind con criterio

## Cuándo usarla
Al escribir o refactorizar vistas PHP/HTML que usan utilidades Tailwind, sea por CDN o por build.

## 0. Detecta la versión (antes de nada)
| Señal en el proyecto | Versión |
|---|---|
| `@import "tailwindcss";` en el CSS, `@tailwindcss/vite` o `@tailwindcss/cli`, `@tailwindcss/browser` | v4 |
| `tailwind.config.js` con `content: [...]`, `@tailwind base;` | v3 |
| `<script src="https://cdn.tailwindcss.com">` | v3 (CDN de juego) |
No mezcles sintaxis de las dos versiones.

## Equivalencias v3 → v4
| Concepto | v3 | v4 |
|---|---|---|
| Entrada CSS | `@tailwind base; @tailwind components; @tailwind utilities;` | `@import "tailwindcss";` |
| Tema | `theme.extend` en `tailwind.config.js` | `@theme { --color-brand: #4f46e5; --font-display: "Inter"; }` |
| Modo oscuro por clase | `darkMode: 'class'` | `@custom-variant dark (&:where(.dark, .dark *));` |
| Rutas a escanear | `content: [...]` | Detección automática; `@source "../views";` para añadir rutas |
| Utilidad propia | `@layer utilities { .x {...} }` | `@utility x { ... }` |
| Plugins | `plugins: [require(...)]` | `@plugin "@tailwindcss/typography";` |

## Pasos
1. **Tema primero**: define colores, fuentes y radios enlazados a los tokens de `design-system` (v3: `theme.extend`; v4: `@theme`). Evita valores arbitrarios `[#123456]`.
2. **Orden de clases estable**: layout → caja → tipografía → color → efectos → estados (`hover:`, `focus-visible:`) → responsive.
3. **Mobile-first**: clases base para móvil y `sm:`/`md:`/`lg:` para ampliar; nunca al revés.
4. **Extrae repetición** a un partial PHP o componente cuando un bloque se repite 3 o más veces. `@apply` solo en build y con moderación.
5. **Estados completos**: `hover:`, `focus-visible:ring-2`, `disabled:opacity-50`, `aria-expanded:`, `motion-reduce:transition-none`, `dark:` si hay tema oscuro.
6. **Clases dinámicas**: nunca construyas nombres por concatenación (`"bg-" . $color . "-500"`); el escáner no los detecta. Usa mapas de clases literales completas.
7. **Menos DOM**: si un wrapper solo añade una clase, pásala al hijo; prefiere `gap-*` a márgenes sueltos.
8. **Producción**: el CDN es para prototipos. Compila con la CLI para entregar.

## Anti-patrones
- Cadenas de 30 clases repetidas sin extraer.
- Mezclar CSS propio y utilidades que se pisan; `!` por todas partes.
- Anchos fijos en px en vez de `max-w-*`/`w-full`.
- Olvidar el foco visible.
- Copiar ejemplos de v3 en un proyecto v4 (o al revés).

## Cómo verificar
- Capturas en 320, 360, 768 y 1280px.
- Build: si el proyecto tiene script, úsalo (en AgileForge `npm run build:css`, Tailwind 3.4.17 fijado); si no, y con permiso para descargar: v3 `npx tailwindcss -i in.css -o out.css --minify`; v4 `npx @tailwindcss/cli -i in.css -o out.css --minify`. Cita el tamaño final (objetivo < 30 KB gzip).
- `grep -rnE '"(bg|text|border)-" ?\.' views/` vacío: sin clases construidas dinámicamente.

## Reglas AgileForge
1. Declara la versión detectada en la tarea antes de configurar.
2. Los colores del tema salen de los tokens de `design-system`.
3. Evidencia (versión, capturas, tamaño del CSS) en `submit_for_review`.

## Fuentes y licencias
- Sintaxis v4 verificada con la documentación oficial de Tailwind CSS (Context7, `/tailwindlabs/tailwindcss.com`).
- Tabla de equivalencias inspirada en `wshobson/agents` tailwind-design-system (MIT). Texto propio.
