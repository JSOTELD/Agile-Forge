---
name: obsidian-vault
description: Úsala al escribir o revisar notas del vault de Obsidian del proyecto (grafo bibliográfico): fichas de fuentes, notas propias y enlaces con la bitácora del tablero y con el mapa del código, cuando quieras que los enlaces resuelvan y nada generado se pise.
title: "Vault de Obsidian como bibliografía"
category: product
level: Principal
status: active
tags: ["AgileForge","product","obsidian"]
---
<!-- af-audit: familia-8 -->

# Vault de Obsidian como bibliografía

El vault documenta **lo que se hizo y por qué**, con enlaces que Obsidian muestra como grafo. Por defecto vive en `.agileforge/vault/`.

## Estructura

| carpeta | contenido | quién escribe |
|---|---|---|
| `Inicio.md` | Mapa del vault (MOC) | `bitacora.mjs` |
| `codigo/` | Una nota por símbolo y por comunidad del código, más `graph.canvas` | `graphify export obsidian` |
| `bitacora/` | `historias/US-…`, `decisiones/ADR-…`, `reuniones/MEET-…`, `memoria/MEM-…`, `roles/`, `sprints/` (instantáneas) | `bitacora.mjs` |
| `fuentes/` | Una ficha por fuente consultada (`_plantilla.md`) y su índice `_indice.md` (generado) | Curador y personas |
| `notas/` | Conceptos, aprendizajes, borradores | Personas |

`codigo/` y `bitacora/` se regeneran: **no se editan a mano**. Una nota generada que alguien edite deja de actualizarse (la bitácora lo avisa) hasta que se borre.

## Convenciones del proyecto
- **Enlaces con ruta** desde la raíz del vault y alias legible: `[[bitacora/historias/US-101|US-101]]`, `[[codigo/TaskController.php|TaskController.php]]`.
- **Ficha de fuente** (`fuentes/<slug>.md`, slug en minúsculas con guiones):
  - frontmatter: `titulo`, `autor`, `anio`, `tipo`, `url`, `consultada` (AAAA-MM-DD), `relacionado` (IDs del tablero);
  - cuerpo: **Resumen** con tus palabras y **Qué tomamos de aquí**, con cada idea enlazada a la historia o ADR donde se usó;
  - como mucho, **una** cita corta.
- **Etiquetas** jerárquicas: `agileforge/fuente`, `tema/<tema>`; nada de una etiqueta por palabra.
- Una idea por nota en `notas/`; enlázala desde la historia o la fuente que la originó.

## Sintaxis de Obsidian que evita enlaces rotos
- Los enlaces resuelven por **nombre o ruta de archivo**, no por la propiedad `aliases`: `[[Alias]]` a secas queda fantasma; escribe `[[ruta/Nota|Alias]]`.
- Dentro de una tabla, escapa la barra del alias: `[[bitacora/historias/US-101\|US-101]]`. Deja una línea en blanco antes de la tabla.
- Enlace a sección: `[[nota#Encabezado]]`; a bloque: `[[nota#^id-bloque]]` (el bloque termina en ` ^id-bloque`).
- Incrustar en vez de copiar: `![[nota#Sección]]`, `![[diagrama.png|400]]`, `![[documento.pdf#page=3]]`.
- Avisos visibles con callouts: `> [!warning] Título` (y `> [!note]-` para plegado).
- Comentarios que no se renderizan: `%% texto %%`; no pongas ahí nada privado, sigue en el archivo.
- Enlaces externos con Markdown normal `[texto](https://…)`; wikilinks solo para notas del vault.
- Más detalle: `references/sintaxis-obsidian.md`.

## Anti-patrones
- Copiar artículos o documentación enteros: resume y enlaza la URL.
- Escribir dentro de `codigo/` o `bitacora/` (se pierde en la siguiente regeneración).
- Datos privados (tokens, correos, datos de clientes) en cualquier nota, incluidos comentarios `%%`: el vault se puede compartir.
- Plugins de Obsidian, sincronización en la nube o CLI que llamen a la red para "mantener" el vault: fuera de alcance.

## Cómo verificar
- Abre `Inicio.md` en Obsidian: cada enlace nuevo resuelve (sin notas fantasma salvo IDs que aún no existen).
- Sin Obsidian: `grep -rnoE "\[\[[^]|#]+" .agileforge/vault/fuentes .agileforge/vault/notas` y comprueba que cada destino existe como `.md`.
- La ficha aparece en `fuentes/_indice.md` tras regenerar la bitácora.

## Reglas AgileForge
1. Solo el Curador de grafos regenera `codigo/` (`graphify export obsidian`); los demás agentes escriben en `fuentes/` y `notas/`.
2. Cada fuente usada en una historia lleva su ficha y su ID en `relacionado`.
3. Cita en `submit_for_review` las fichas o notas creadas y el resultado de la comprobación de enlaces.

## Fuentes y licencias
- Sintaxis de wikilinks, incrustaciones, callouts, comentarios y la regla de alias adaptadas de `obsidianmd/obsidian-skills` obsidian-markdown (MIT, Steph Ango).
- Estructura del vault y fichas: contenido propio de AgileForge, conservado.
- Texto redactado de nuevo en español.
