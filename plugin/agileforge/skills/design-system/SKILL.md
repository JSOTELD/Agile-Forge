---
name: design-system
description: Úsala cuando definas o reutilices colores, tipografía, espaciado, radios o componentes para que la interfaz sea coherente y mantenible mediante tokens.
title: "Sistema de diseño y tokens"
category: design
level: Principal
status: active
tags: ["AgileForge","design"]
---
<!-- af-audit: familia-1 -->

# Sistema de diseño y tokens

## Cuándo usarla
Al añadir un componente nuevo, un tema (claro/oscuro) o cuando detectes valores sueltos (`#6366f1`, `13px`) repetidos en varios archivos.

## Pasos
1. **Inventario**: busca antes de crear (`grep -rn "var(--" assets/ views/`). Reutiliza el token o componente existente.
2. **Tokens en `:root`** como variables CSS, en tres capas:
   - Primitivos: `--slate-950`, `--indigo-500`.
   - Semánticos: `--bg`, `--surface`, `--border`, `--text`, `--text-muted`, `--accent`, `--danger`, `--ok`.
   - De componente: `--btn-radius`, `--card-pad`.
3. **Escalas cerradas**:
   - Espaciado base 4px (4, 8, 12, 16, 24, 32, 48).
   - Tipografía modular (12, 14, 16, 20, 24, 32).
   - Radios 6/10/16.
   - Sombras 2-3 niveles.
   - Duraciones 150/200/300ms.
   - Breakpoints 640/768/1024/1280 (los de Tailwind por defecto).
4. **Modo oscuro** por reasignación de los tokens semánticos (`[data-theme="dark"]`), nunca duplicando componentes.
5. **Componentes** con estados completos: default, hover, focus-visible, active, disabled, loading, error. Nómbralos con BEM o clases utilitarias coherentes.
6. **Accesibilidad en el token**: cada par texto/fondo semántico ya cumple 4.5:1; documéntalo junto a la variable.
7. **Documenta** en una página de catálogo (p. ej. `docs/` o vista de estilos) con muestras de cada token y componente.

8. **Versiona los tokens (semver)**: renombrar o borrar un token es cambio *mayor*; añadir es *menor*; ajustar un valor sin romper contraste es *parche*. Anota cada cambio en el changelog del sistema.
9. **Deprecación gradual**: un token que se retira se marca `/* @deprecated v2 -> usar --accent */` y sigue apuntando al nuevo durante una versión; luego se borra.
10. **Alias resueltos**: todo `var(--x)` debe existir. Un alias roto cae a `unset` (heredado o inicial) sin aviso.

## Anti-patrones
- Hex o px literales dentro de componentes.
- Cinco grises casi iguales.
- Tokens por pantalla ("--kanban-azul-2").
- Sobrescribir con `!important`.
- Variantes duplicadas de un mismo botón.

## Cómo verificar
- `grep -rnE "#[0-9a-fA-F]{3,8}\b" views/ assets/css` fuera de la definición de tokens: lista vacía o justificada.
- Captura de la pantalla en tema claro y oscuro.
- Alias sin resolver: compara los `var(--…)` usados con los definidos:
  `comm -23 <(grep -rhoE "var\(--[A-Za-z0-9_-]+" assets views index.php | sed 's/^var(//' | sort -u) <(grep -rhoE "\-\-[A-Za-z0-9_-]+[[:space:]]*:" assets/css views index.php | sed 's/[[:space:]]*:$//' | sort -u)`. Toda línea de salida es un alias roto.
- Lista de tokens añadidos o cambiados y componentes que los usan.
- Adjunta todo en `submit_for_review`.

## Reglas AgileForge
1. Ningún componente nuevo usa hex o px sueltos; el valor va primero al token.
2. Un cambio mayor de tokens (renombrar o borrar) exige lista de pantallas afectadas en la tarea.
3. Los alias rotos bloquean la entrega.
4. Evidencia (capturas claro/oscuro, diff de tokens, salida del chequeo de alias) en `submit_for_review`.

## Fuentes y licencias
- Versionado semver y deprecación gradual adaptados de `wshobson/agents` (MIT).
- Chequeo de alias sin resolver adaptado de `plugin87/ux-ui-agent-skills` (MIT, © Thientan Soparat).
- Texto redactado de nuevo en español.
