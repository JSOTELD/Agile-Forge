# Notas para juegos y localización

## Juegos (game-ui-programmer)
WCAG se escribe para contenido web; en un juego úsalo como mínimo para menús y HUD, y añade prácticas de accesibilidad de juegos:
- **Controles**: remapeo completo de teclas y mando; ninguna acción exige pulsar repetidamente o mantener sin alternativa (toggle).
- **Navegación de menús** con teclado y mando, foco visible y orden predecible; sin depender del ratón.
- **Texto**: tamaño de subtítulos ajustable, fondo detrás del subtítulo, nombre de quien habla; contraste 4.5:1 en HUD.
- **Color**: nada se distingue solo por color; ofrece iconos o patrones además de modos para daltonismo.
- **Audio**: avisos importantes también visuales (y al revés si el juego es muy visual).
- **Movimiento**: opción para reducir sacudidas de cámara, destellos y desenfoque; respeta `prefers-reduced-motion` en builds web.
- **Tiempo**: pausas en cualquier momento salvo multijugador en línea; QTE con alternativa o ajuste de tiempo.
- Verifica con una sesión jugada solo con teclado/mando y con subtítulos activados.

## Localización (localization-specialist)
- `lang` correcto en `<html>` y en fragmentos en otro idioma (3.1.1, 3.1.2): el lector de pantalla cambia de voz.
- Idiomas RTL: `dir="rtl"` en la raíz y propiedades lógicas CSS (`margin-inline-start`, `padding-inline`).
- Expansión de texto: reserva espacio (el alemán o el finés pueden ocupar bastante más que el inglés); sin alturas fijas en botones; el layout debe seguir sin scroll horizontal a 320px.
- Traduce también `alt`, `aria-label`, `title`, mensajes de `role="status"` y textos de error.
- No construyas frases concatenando trozos: usa plantillas con marcadores y reglas de plural (`Intl.PluralRules`).
- Formatos de fecha, número y moneda con `Intl.DateTimeFormat` / `Intl.NumberFormat`.
- Revisa que las abreviaturas y siglas traducidas tengan forma expandida cuando sea necesaria.
