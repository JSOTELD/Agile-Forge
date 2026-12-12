---
description: Arranque de AgileForge. Comprueba la conexión con el panel, guía la configuración si falta y muestra el sprint y la siguiente historia.
argument-hint: "[id-proyecto]"
allowed-tools: mcp__plugin_agileforge_board__connection_info, mcp__plugin_agileforge_board__get_overview, mcp__plugin_agileforge_board__get_next_task, mcp__plugin_agileforge_board__list_projects, mcp__plugin_agileforge_board__switch_project
---

Pon en marcha AgileForge en esta sesión. Proyecto: `$ARGUMENTS` (vacío = proyecto activo).

1. Llama a `connection_info`.
2. **Si `api` no es `responde`**, para aquí y guía al usuario. No inventes una URL ni un token, y no leas ni copies tokens por tu cuenta: el usuario ejecuta los comandos.
   - Si `token` es `NO configurado`, el usuario ejecuta una vez esto en la carpeta del panel, con el panel encendido:
     ```
     npm run connect
     ```
     Este comando busca la URL que responde (Apache/XAMPP `http://localhost/<carpeta>/api` o `npm start` en `http://127.0.0.1:8080/api`). Después escribe `~/.agileforge/config.json` con esa URL y el token del `.env` del panel, sin mostrarlo.
   - Si hay token pero la API responde 401, el token no es el del panel de esa URL. Se arregla igual con `npm run connect`.
   - Si la API no responde (sin respuesta o 404), el panel está apagado o la URL es otra. Pide arrancarlo con `npm start` o Apache y repetir `npm run connect`. Si usa otra URL: `npm run connect -- --url <url-api>`.
   - Si aparece `aviso_config`, muéstralo tal cual: `config.json` está mal escrito y `npm run connect` lo reescribe.
   - Cierra con: "Reinicia Claude Code (VS Code: Ctrl+Shift+P → Developer: Reload Window) y vuelve a ejecutar /agileforge:start".
3. **Si responde:**
   - Si se indicó un proyecto distinto del activo, usa `switch_project` con ese id.
   - Haz una sola llamada a `get_overview` y una a `get_next_task`.
4. Responde en ≤10 líneas:
   - ✓ Conectado a `<api_url>` (origen de la URL y del token, sin mostrar el token).
   - **Sprint N · nombre**: meta, avance en puntos (%) y días restantes.
   - **Siguiente historia**: id, título y prioridad, o "nada pendiente".
   - **Para seguir**: `/agileforge:tomar <id>`, `/agileforge:sprint`, `/agileforge:daily` y `claude --agent agileforge:director`.
