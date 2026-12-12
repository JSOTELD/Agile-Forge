# Casos mínimos por nivel

## Endpoint de API (por cada ruta nueva o cambiada)
| Caso | Esperado |
|---|---|
| Sin token | 401 |
| Token de solo lectura en escritura | 403 |
| Recurso de otro usuario/proyecto | 403 o 404 (sin filtrar datos) |
| Recurso inexistente | 404 |
| Cuerpo inválido (tipo, longitud, formato) | 422 con mensaje claro |
| Conflicto (lock, versión, duplicado) | 409 |
| Petición correcta | 200/201 + JSON esperado + efecto en BD |
| Sin token CSRF en formulario que cambia estado | rechazo |

## Lógica pura
- Feliz, límites (0, 1, máximo, vacío, null), entrada inválida, idempotencia si aplica.

## UI (exploratorio o E2E)
- Estados: carga, vacío, error con reintento, datos.
- Doble clic en enviar: un solo efecto.
- 360px y 1280px; solo teclado.

## Base temporal en node --test
```js
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'af-test-'));
process.env.AGILEFORGE_DB_PATH = path.join(dir, 'test.sqlite');
// ... pruebas ...
// al final: fs.rmSync(dir, { recursive: true, force: true }) solo sobre la carpeta creada aquí
```
