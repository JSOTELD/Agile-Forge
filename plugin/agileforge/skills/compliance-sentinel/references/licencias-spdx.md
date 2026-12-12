# Licencias: identificadores SPDX y compatibilidad

Usa siempre el identificador de spdx.org/licenses (p. ej. `MIT`, `Apache-2.0`, `GPL-3.0-only`). Lee el archivo LICENSE real; el campo de GitHub puede decir `NOASSERTION`.

## Grupos
| Grupo | Ejemplos SPDX | Uso en un producto cerrado | Obligación mínima |
|---|---|---|---|
| Permisivas | `MIT`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `0BSD` | Sí | Conservar aviso de copyright y licencia |
| Permisiva con patentes | `Apache-2.0` | Sí | Aviso, archivo NOTICE si existe, indicar cambios |
| Copyleft débil | `LGPL-3.0-only`, `MPL-2.0` | Con cuidado | Publicar cambios al componente; enlace dinámico en LGPL |
| Copyleft fuerte | `GPL-3.0-only`, `GPL-2.0-only` | Contamina la obra derivada distribuida | Publicar código de la obra derivada |
| Copyleft de red | `AGPL-3.0-only` | Contamina también si se ofrece como servicio | Publicar código a usuarios del servicio |
| Fuentes | `OFL-1.1` | Sí | No vender la fuente sola; nombre reservado si se modifica |
| Contenido | `CC-BY-4.0`, `CC-BY-SA-4.0`, `CC0-1.0` | Sí (BY-SA obliga a compartir igual) | Atribución en BY; nada en CC0 |
| No comercial | `CC-BY-NC-4.0` | **No** en producto comercial | — |
| Sin licencia | (ninguna) | **No**: todos los derechos reservados | Pedir permiso escrito |

## Comprobaciones
- `GPL-2.0-only` y `Apache-2.0` son incompatibles; `GPL-3.0` sí acepta `Apache-2.0`.
- Modelos y datasets de IA suelen tener licencias propias (p. ej. RAIL, licencias de uso de modelos): léelas como contrato y anota restricciones de uso.
- Imágenes de bancos "gratuitos": guarda la URL y la licencia en la fecha de descarga.
- Registra cada licencia nueva en la historia: componente, SPDX, origen, obligación cumplida.
