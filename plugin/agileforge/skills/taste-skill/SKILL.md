---
name: taste-skill
title: "Aesthetic Taste Guardian (tasteskill 2.5.1)"
description: "tasteskill 2.5.1 (upstream design-taste-frontend, MIT, github.com/leonxlnx/taste-skill): dirección de arte anti-slop para webs y pantallas de app. Úsala al diseñar, rediseñar, pulir o revisar una landing, web de empresa, producto, tienda, SaaS o juego, o cuando una interfaz se vea genérica, de plantilla o hecha por IA. Incluye library de direcciones, references y un gate en navegador real (scripts/gate.mjs)."
category: product
level: Principal
status: active
tags: ["AgileForge","product","design","anti-slop","upstream:leonxlnx/taste-skill"]
hooks:
  Stop:
    - hooks:
        - type: command
          command: 'for f in ${CLAUDE_SKILL_DIR:+"$CLAUDE_SKILL_DIR/scripts/gate.mjs"} ${CLAUDE_PLUGIN_ROOT:+"$CLAUDE_PLUGIN_ROOT/scripts/gate.mjs" "$CLAUDE_PLUGIN_ROOT/skills/taste-skill/scripts/gate.mjs"} ${CLAUDE_PROJECT_DIR:+"$CLAUDE_PROJECT_DIR/.claude/skills/design-taste-frontend/scripts/gate.mjs" "$CLAUDE_PROJECT_DIR/.agents/skills/design-taste-frontend/scripts/gate.mjs"} ${HOME:+"$HOME/.claude/skills/design-taste-frontend/scripts/gate.mjs" "$HOME/.agents/skills/design-taste-frontend/scripts/gate.mjs"}; do if [ -f "$f" ]; then exec node "$f" --hook claude; fi; done; if [ -d .taste-skill ]; then printf "%s gate.mjs not found; CLAUDE_PLUGIN_ROOT=%s CLAUDE_PROJECT_DIR=%s HOME=%s\n" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${CLAUDE_PLUGIN_ROOT-}" "${CLAUDE_PROJECT_DIR-}" "${HOME-}" > .taste-skill/gate-hook-missing.txt 2>/dev/null; fi; for d in .taste-skill */.taste-skill; do if [ -f "$d/build.json" ]; then echo "tasteskill gate: gate.mjs not found (CLAUDE_PLUGIN_ROOT=${CLAUDE_PLUGIN_ROOT-}); the build in $d is not checked" >&2; break; fi; done; exit 0'
          timeout: 600
---

# tasteskill 2.5

Build the website a good company would ship: it says plainly what is sold, shows the real thing on
every screen, and looks made for this client, not from a template and not like an art piece.
figma.com and x.ai are the bar (in words: `layout-v4.md` section 1).

`<skill>` is this folder. It needs Node 22+ and Chrome, Edge or Chromium (ffmpeg optional).

## AgileForge: reglas de entrega

Estas reglas son de AgileForge, no del upstream. Mandan sobre todo lo demás de esta skill donde
choquen (paso 0, que copia el kit entero; paso 2, que permite precios y horarios supuestos;
paso 6, que acepta `GATE: OPEN`). Salen de una prueba A/B: la skill mejora la dirección de arte,
las fotos, las secciones de negocio y la revisión en navegador, y nada de eso se salta. Lo que
empeoraba se corrige así:

1. **Solo los assets que usa la página.** Copia `<skill>/assets` para construir, pero antes de
   entregar corre `node <skill>/scripts/af-check.mjs <carpeta> --prune` y después vuelve a pasar el
   gate: así se comprueba que la página sigue renderizando sin lo borrado. `assets/` no pasa de 8 MB.
2. **Ningún dato de negocio inventado se muestra como real.** Un precio, horario, teléfono, cupo o
   dirección que no está en el brief se muestra como "por confirmar" (con `data-assumed`), o se
   pregunta. Solo se muestran cifras estimadas si el cliente las aprueba: entonces se corre
   `af-check.mjs --allow-assumed` y el reporte lo dice.
3. **No se entrega con FAIL abiertos.** `GATE: OPEN` no es terminado. Si después de las rondas
   quedan FAIL (`hole`, `screen-height`, `heading-scale`...), la tarea vuelve como bloqueada y los
   lista; no va a revisión. Un waiver solo vale si el FAIL es falso, con su motivo
   (`.taste-skill/waivers.json`).
4. **El titular manda.** El h1 del hero es el texto más grande de la página y tiene carácter
   propio; un hero de foto no lo reduce a una línea discreta.
5. **Los stand-in se declaran.** Toda foto de la librería va en `credits.html` y en el reporte,
   como foto que el cliente debe reemplazar.
6. **Control final:** `node <skill>/scripts/af-check.mjs <carpeta>` tiene que terminar en
   `AF-CHECK: PASS` (exit 0). El reporte empieza con esa línea y con la línea `GATE:`.

## House rules

These nine win over everything else in this skill.

1. **No caption or description under any image, render or visual.** Licence credits go in one
   footer line.
2. **Every visual renders, never an empty ground,** at 1440, 1024, 768 and 390.
3. **One section per screen:** the hero alone on the first screen, every section exactly one or
   two screens tall at 1440x900, no second section heading peeking in. The one exception is a
   live `photo-chapters` section, three or four screens, set by the moment.
4. **Equal left and right content edges.**
5. **Hover micro-animations:** a linked card lifts 2px, a photo zooms 1.02-1.03 inside its frame,
   buttons step on hover and press on click, underlines draw, card loops cycle in 2.5-4 s, repeat
   and restart on hover. The motion layer does it; never strip or override it. No tilt, carousels
   or timed tabs. Every hero enters once on load (`data-enter`), and every page carries one dealt
   moment, two on a long page (the gate holds both).
6. **More and better real photographs where they fit;** nicer backgrounds; better heroes, layouts
   and fonts.
7. **Real full-colour icons** (a known product's real icon, never a drawn one); small diagram
   visuals in cards (a hub with branches; one input, a main processor, three parallel lanes;
   pulses running along the lines).
8. **The big award-site scenes and creative moments are part of the skill:** every page deals its
   moments (photo- and type-led off tech), but shader effects and scenes only where the trade has a
   technical subject (tech, AI, developer tools, gaming, fintech, hardware), never on a local cafe,
   bakery, guesthouse or shop: those get photographs.
9. **Addresses:** street and district only (no street given: the district), no house number, postcode or coordinates; no register
   or VAT numbers; no phone in a real format; contacts on `.example`.

## The playbook (read before building)

The method lives in [`references/playbook.md`](references/playbook.md). Read it before the first build, in this order:

1. The kind of business decides everything: name the kind before any design choice.
2. The page plan by kind: the sections and their order.
3. What serves which page: which `references/` file each asset needs.
4. The run: the build loop with the gate (`scripts/gate.mjs`) and the look-and-fix passes.
5. Checklist: what must hold before hand-back.
6. Never: the hard prohibitions.

Then read only the `references/` files section 3 names for this page. Skipping the playbook is not a shortcut: the gate checks its rules.
