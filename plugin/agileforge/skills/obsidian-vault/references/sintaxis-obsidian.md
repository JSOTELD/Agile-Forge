# Sintaxis de Obsidian útil para el vault

Apoyo para `obsidian-vault`. Comprobado contra la documentación del repositorio `obsidianmd/obsidian-skills` (obsidian-markdown).

## Enlaces internos
| Forma | Uso |
|---|---|
| `[[ruta/Nota]]` | Enlace a la nota |
| `[[ruta/Nota\|Texto]]` | Con texto visible (en tablas, escapa la barra) |
| `[[ruta/Nota#Encabezado]]` | A una sección |
| `[[ruta/Nota#^id]]` | A un bloque marcado con ` ^id` al final del párrafo |
| `[[#Encabezado]]` | Sección de la misma nota |

La propiedad `aliases` solo sirve para sugerencias del buscador; no hace que `[[Alias]]` resuelva.

## Incrustaciones
```md
![[ruta/Nota]]
![[ruta/Nota#Sección]]
![[imagen.png|300]]
![[documento.pdf#page=3]]
```

## Callouts
```md
> [!note]
> Texto.

> [!warning] Título propio
> Texto.

> [!faq]- Plegado por defecto
> Texto.
```

## Propiedades (frontmatter)
```yaml
---
tags:
  - agileforge/fuente
  - tema/contexto
aliases:
  - Nombre alternativo
---
```

## Otros
- Comentario oculto: `%% texto %%`.
- Resaltado: `==texto==`.
- Notas al pie: `texto[^1]` y `[^1]: contenido`.
- Diagramas: bloque ```` ```mermaid ````.
