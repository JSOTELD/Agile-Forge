# Plantilla de `.claude/checkpoint.md`

Máximo 500 tokens (≈ 350 palabras). Se actualiza por secciones; no se regenera entero.

```md
# Checkpoint
- Actualizado: 2026-12-12 10:40
- Rama: feat/ejemplo · Último commit: abc1234
- Historia activa: US-214

## Objetivo
Una línea.

## Hecho
- [x] Paso cerrado (evidencia: `npm test` exit=0)

## Pendiente
- [ ] Siguiente paso concreto

## Archivos
- Modificados: api/ejemplo.php, tests/ejemplo.test.mjs
- Leídos y resumidos aquí: mcp-server/src/tools.ts (L120-180)

## Decisiones
- ADR-026: motivo en una frase (detalle en el tablero)

## Riesgos / bloqueos
- Ninguno | descripción breve

## Siguiente acción exacta
Comando o edición concreta con ruta.
```

Prohibido en el checkpoint: tokens, contraseñas, rutas de `.env`, volcados de logs, razonamientos largos.
