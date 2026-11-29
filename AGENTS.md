# AgileForge v4.0 — Instrucciones para Agentes de Código

## Reglas Innegociables
1. **Aislamiento de la Base de Datos:** NUNCA ejecutes pruebas destructivas contra `data/agileforge.sqlite`. Usa siempre `AGILEFORGE_DB_PATH` apuntando a un archivo temporal en `os.tmpdir()`.
2. **Verificación Previa a Commits:** Ejecuta `npm test` antes de cada commit (0 fallos, `tsc --noEmit` limpio).
3. **Un solo runtime:** Todo el núcleo es TypeScript estricto sobre Node.js >= 22.13 con `node:sqlite` nativo (sin PHP, sin XAMPP, sin `node-gyp`).
4. **Seguridad por diseño:** Validar proyecto activo en mutaciones (`409`), `realpath` dentro del workspace en verificaciones de archivos, esquemas `http(s)://` en URLs y límites de payload + protección DNS rebinding en HTTP.
