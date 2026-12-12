# Juez 4: familias 9 (.NET / escritorio / DevOps) y 10 (narrativa / videojuegos)

Fecha: 2026-12-12. Rama `feat/equipos-de-trabajo`. Revisión de solo lectura: no se editó ningún archivo.

## Método
- Leí `docs/skills-audit/CRITERIOS.md`, `familia-9.md`, `familia-10.md`, y los 9 `SKILL.md` con sus `references/`.
- Primero puntué cada skill con la rúbrica B. Después comparé con la nota declarada.
- Comprobaciones formales: marcador, `## Reglas AgileForge`, `## Fuentes y licencias`, `submit_for_review`, ≤120 líneas y scripts `af-*.mjs`.
- Ejecuté `node bin/skill-audit.mjs` sobre cada skill.
- Ejecuté `node --test tests/skills-quality.test.mjs` con `AGILEFORGE_DB_PATH` apuntando al scratchpad. Resultado: **95 pass, 0 fail**.
- Con Context7 (avalonia-docs, "avalonia12-breaking-changes") verifiqué:
  - Estos renombres son correctos: `Watermark`→`PlaceholderText` y `SystemDecorations`→`WindowDecorations`.
  - `UseHarfBuzz()` necesita el paquete `Avalonia.HarfBuzz`.

## Requisitos formales y skill-audit
Ninguna skill tiene carpeta `scripts/`. En las 9, skill-audit termina con exit 3 (REVIEW) y su único hallazgo es SA-LICENSE, que es lo normal.

| Skill | Líneas | Marca | Reglas AF | Fuentes | submit_for_review | Scripts |
|---|---|---|---|---|---|---|
| csharp-dotnet | 63 | f-9 | sí | sí | sí | — |
| claude-dotnet | 52 | f-9 | sí | sí | sí | — |
| avalonia-ui | 56 | f-9 | sí | sí | sí | — |
| app-portable | 56 | f-9 | sí | sí | sí | — |
| creative-product-innovator | 69 | f-10 | sí | sí | sí | — |
| story-structure | 84 | f-10 | sí | sí | sí | — |
| game-design-doc | 74 | f-10 | sí | sí | sí | — |
| gameplay-engineering | 81 | f-10 | sí | sí | sí | — |
| world-bible | 70 | f-10 | sí | sí | sí | — |

## Notas (rúbrica B; el orden de los ítems es Disparo/Accionable/Verificable/Correcta/Segura/Coste/Encaje/Riesgo)
| Skill | Declarada | Juez | Desglose del juez | Veredicto |
|---|---|---|---|---|
| csharp-dotnet | 21 | 22 | 3/3/3/3/2/3/2/3 | CON CAMBIOS |
| claude-dotnet | 21 | 20 | 3/3/2/2/3/3/1/3 | CON CAMBIOS |
| avalonia-ui | 21 | 20 | 3/3/3/2/2/3/1/3 | CON CAMBIOS |
| app-portable | 21 | 19 | 3/2/3/2/2/3/1/3 | CON CAMBIOS |
| creative-product-innovator | 21 | 22 | 3/3/2/3/3/3/2/3 | APROBADA |
| story-structure | 21 | 22 | 3/3/2/3/2/3/3/3 | CON CAMBIOS (menor) |
| game-design-doc | 21 | 23 | 3/3/2/3/3/3/3/3 | APROBADA |
| gameplay-engineering | 20 | 20 | 3/3/2/2/2/3/2/3 | APROBADA |
| world-bible | 20 | 23 | 3/3/2/3/3/3/3/3 | APROBADA |

No hay inflación de más de 2 puntos. `app-portable` queda justo en el límite (−2) y `world-bible` estaba infravalorada (+3).

## Quién carga cada skill (árbol de trabajo actual)
| Skill | Agentes (`skills:`) | Packs |
|---|---|---|
| csharp-dotnet | gameplay-programmer | videojuegos/gameplay_programmer |
| claude-dotnet | **ninguno** | **ninguno** |
| avalonia-ui | **ninguno** | **ninguno** |
| app-portable | devops-release | software/devops_release |
| creative-product-innovator | 13 agentes (narrativa, juego, arte, creative-director) | 13 packs |
| story-structure | screenwriter, script-editor, character-writer, dialogue-writer, story-producer, narrative-designer | 6 packs |
| game-design-doc | game-designer, level-designer, narrative-designer | 3 packs |
| gameplay-engineering | gameplay-programmer, game-ai-programmer, graphics-programmer, audio-designer | 4 packs |
| world-bible | worldbuilder, story-producer, script-editor, narrative-designer | 4 packs |

**Huérfanas:** `claude-dotnet` y `avalonia-ui`.
- `claude-dotnet` estaba en `HEAD` (`agents/mcp-integrator.md:29`, `packs/software/mcp_integrator.md:37`).
- El árbol de trabajo la quitó de los dos. Esto concuerda con `familia-3.md:48`, porque el MCP del proyecto es TypeScript.
- El CHANGELOG (línea 91) dice que las skills .NET se asignan por proyecto mediante `.agileforge/roles/`. Por tanto, que estén huérfanas puede ser una decisión deliberada, pero no está documentada en `familia-9.md`.

## Hallazgos de contenido

### Familia 9
1. **Informe desactualizado o inexacto (`docs/skills-audit/familia-9.md`):**
   - Línea 6: dice que `mcp-integrator` carga `claude-dotnet`. Ya no es así.
   - Línea 44: señala `model: gemini-4-hydrogen`. En el árbol ya es `model: inherit`; en `HEAD` estaba en devops-release y en mcp-integrator.
   - Línea 60: dice "No se tocaron agentes ni packs", pero el diff los toca.
2. **csharp-dotnet + gameplay-programmer, contradicción:**
   - La skill impone `net10.0`, C# 14, xUnit v3, `TimeProvider`, `Microsoft.Extensions.Hosting` y `required` (C# 11).
   - En Unity (C# 9, .NET Standard 2.1, Mono/IL2CPP) eso no compila o no aplica.
   - El agente gameplay-programmer no fija motor, así que el riesgo es real si el proyecto usa Unity.
3. **avalonia-ui, dato incompleto:**
   - `references/migracion-11-a-12.md:22` dice "añade `UseHarfBuzz()`", pero falta el paquete `Avalonia.HarfBuzz`. Sin él, la llamada no compila.
   - No pude verificar con Context7 dos afirmaciones: que `TableView` exista desde 12.1 (`SKILL.md:27`) y que `TreeDataGrid` exija Accelerate "desde 11.2" (`migracion:30`).
4. **app-portable, seguridad del script:**
   - `references/publicacion.md:26` valida `$Destino` solo con `Test-Path`, y el ejemplo es `E:\` (la raíz).
   - No hay ninguna guarda contra `C:\` ni contra una unidad no extraíble.
   - No hay `SupportsShouldProcess`/`-WhatIf` ni confirmación antes de sobrescribir.
   - "Nunca borrar fuera de `$Destino`" sigue permitiendo vaciar el USB entero.
5. **app-portable, accionable incompleto:**
   - Argon2id (`SKILL.md:25`) no existe en la BCL de .NET y la skill no indica el paquete ni los parámetros mínimos (memoria, iteraciones, paralelismo).
   - `VACUUM INTO 'respaldos/…'` (`:24`) usa una ruta relativa al directorio de trabajo (CWD). Debe construirse desde `AppContext.BaseDirectory`.
6. **app-portable, punto discutible:** la frase "exFAT no guarda el bit de ejecución" (`:28`) es cierta, pero en Linux el permiso depende de las opciones de montaje (`fmask`, `noexec`). Si el medio se monta con `noexec`, el lanzador no puede arreglarlo.
7. **claude-dotnet:**
   - Dos afirmaciones no verificables desde aquí; quedan como riesgo: que el SDK oficial sea "desde la versión 10" (`SKILL.md:18`) y la firma `AsIChatClient(defaultModelId:, defaultMaxOutputTokens:)` (`api-sdk.md:14`).
   - Verificar contra "la consola de Anthropic" (`:45`) exige una clave real. Conviene marcarlo como opcional (NO EVALUADO si no hay clave).
8. Versiones de .NET: .NET 10 LTS y .NET 11 STS con soporte hasta 2028-11-14, y .NET 8/9 fuera de soporte el 2026-11-10. Es coherente con la política de STS de 24 meses. **Correcto.**
9. **Comandos peligrosos:** no hay `publish`/`push`/`deploy` remotos ni borrados fuera del proyecto. `dotnet publish` es local.

### Familia 10
1. **story-structure, `SKILL.md:73`:** la frase "ni 'al estilo de' un autor vivo copiando su texto" se lee como si imitar el estilo de un autor vivo sin copiar texto estuviera permitido. Además, ninguna skill de la familia trata a **personas reales** (difamación, derecho de imagen).
2. **creative-product-innovator `:62` y game-design-doc `:68`:** dicen "se registran como decisión del proyecto", pero no nombran `record_decision`. Lo mismo pasa con world-bible `:48` ("retcon como decisión").
3. **gameplay-engineering:** los valores por defecto de Godot (60 Hz) y Unity (`0.02`) son correctos. La parte de shaders y audio es fina para graphics-programmer y audio-designer, pero es aceptable.
4. **Fórmula de ejemplo:** `plantilla-gdd.md:16-18` (10 × 1.5 × 1.5 = 22.5) es correcta.
5. **Atribución:** es correcta. MIT con atribución y LGPL solo como inspiración, declarado. No hay citas de libros. No hay contenido de imagen en esta familia, así que no aplica el riesgo de imitar a artistas.

## Recomendaciones concretas
1. `plugin/agileforge/skills/csharp-dotnet/SKILL.md:15`: añade al final la frase: "No aplica tal cual a Unity (C# 9, .NET Standard 2.1): allí usa las APIs del motor y no impongas `net10.0`, `TimeProvider`, `required` ni xUnit v3; en Godot 4 .NET sí aplica."
2. `plugin/agileforge/skills/avalonia-ui/references/migracion-11-a-12.md:22`: sustituye la segunda columna por "Si llamas `UseSkia()` a mano, añade el paquete `Avalonia.HarfBuzz` y `.UseHarfBuzz()`".
3. `avalonia-ui/SKILL.md:27` y `migracion:29-30`: verifica `TableView` (12.1+) y la licencia de `TreeDataGrid` con Context7, o marca ambas como "confirmar en la documentación de la versión instalada".
4. `app-portable/references/publicacion.md:26`: cámbialo por "`[CmdletBinding(SupportsShouldProcess)]`; `$Destino` debe ser una unidad extraíble (`(Get-Volume -FilePath $Destino).DriveType -eq 'Removable'`) o una carpeta vacía; rechaza la unidad del sistema; solo se reemplaza `app/` dentro de `$Destino` y nunca `datos/` ni `respaldos/`".
5. `app-portable/SKILL.md:25`: añade "Argon2id vía paquete auditado (p. ej. libsodium/`Konscious.Security.Cryptography`), parámetros mínimos OWASP (m=19 MiB, t=2, p=1)". En la línea 24, construye la ruta del `VACUUM INTO` con `Path.Combine(AppContext.BaseDirectory, "respaldos", …)`.
6. `claude-dotnet/SKILL.md:45`: añade "(opcional; sin clave de prueba se declara NO EVALUADO)".
7. Huérfanas: añade `avalonia-ui` a `agents/frontend.md` y a su pack, o crea un rol de escritorio. Otra opción es documentar en `familia-9.md` que `claude-dotnet` y `avalonia-ui` se asignan solo vía `.agileforge/roles/`, con un ejemplo de rol.
8. `docs/skills-audit/familia-9.md`: corrige la línea 6 (quita `mcp-integrator (claude-dotnet)` y declara `claude-dotnet` huérfana), la línea 44 (ya corregido a `inherit`) y la línea 60 (se tocaron `agents/mcp-integrator.md` y `packs/software/mcp_integrator.md`).
9. `story-structure/SKILL.md:73`: cámbialo por "No recrees tramas, personajes, mundos ni diálogos de obras existentes ni imites el estilo reconocible de un autor vivo. No uses personas reales identificables como personajes sin autorización; las figuras públicas solo en contexto factual y sin difamar." Copia la frase de personas reales en `world-bible/SKILL.md:61`.
10. creative-product-innovator `:62`, game-design-doc `:68` y world-bible `:48`: cambia "decisión del proyecto" por "`record_decision`".
11. Pendiente de una familia nueva: `devops-release` sigue sin una skill de CI/release. La propuesta `ci-release-engineering` de `familia-9.md` sigue siendo válida.
