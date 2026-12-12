# A/B práctico — Familia 1 (diseño UI)

Fecha: 2026-12-12. Skills comparadas: `antislop-ui`, `responsive-design` y `ui-polish`, versión anterior (`HEAD`) frente a versión integrada.

## Método
- **Entrada:** un dashboard de sprint con defectos sembrados a propósito: degradados morados, texto con degradado, `transition: all`, iconos emoji, copy de bombo, numeración "01.", tarjetas anidadas, glassmorphism, anchos fijos de 1200 y 900px, texto de 10px y enlaces pequeños.
- **Brazos:** dos subagentes independientes reciben la misma página y la misma instrucción.
  - **Brazo A:** lee solo las tres skills viejas.
  - **Brazo B:** lee solo las tres nuevas.
  - Ninguno ve el resultado del otro ni el medidor.
- **Medición:** un mismo script en Playwright (Chromium) a 320px y a 1280px.
  - Mide señales de slop, desborde horizontal (`scrollWidth > innerWidth`), objetivos táctiles < 44px y texto < 12px.
  - Mide el contraste mínimo calculado sobre el render, la presencia de `:focus-visible` y de `prefers-reduced-motion`, y los estados de carga, vacío y error en el marcado.

## Resultados

| Métrica | Original | A (viejas) | B (nuevas) |
|---|---|---|---|
| Señales de slop | 24 | 0 | 0 |
| Desborde a 320px | sí | no | no |
| Objetivos < 44px | 7 | 0 | 0 |
| Textos < 12px | 24 | 0 | 0 |
| Contraste mínimo medido | — | 5,74:1 | **6,26:1** |
| `:focus-visible` / reduced-motion | no / no | sí / sí | sí / sí |
| Estados (carga/vacío/error) | 0 | **1 (vacío)** | 0 |
| Cifras inventadas conservadas ("98%") | sí | sí | **no** |

## Lectura
1. **Efecto techo.** Las métricas mecánicas (slop, reflow, objetivos, texto) se corrigen con ambas versiones. En defectos tan evidentes, el modelo ya sabe resolverlos. La ventaja de las skills nuevas está en criterio, no en lo obvio.
2. **Gana B:**
   - mejor contraste;
   - honestidad de datos: elimina una métrica que no sale de la tabla;
   - jerarquía con un solo foco;
   - `<button>` para la acción destructiva.
3. **Pierde B:** no entregó ningún estado. La guía nueva los nombraba en el triaje, pero no obligaba a incluirlos en el marcado.

## Corrección aplicada
En `ui-polish/SKILL.md`:
- **Regla dura nueva:** "Los 4 estados se entregan, no se describen", con `data-state="loading|empty|error|ready"` también en maquetas estáticas.
- **Regla dura nueva:** "No inventes cifras".
- **Puerta nueva:** "Estados: 4 `data-state` presentes".

## Límites
- Es una sola corrida por brazo (n=1). Sirve para detectar regresiones, no para estimar el tamaño del efecto.
- El medidor de slop usa patrones textuales y no sustituye la revisión visual.
- No se ejecutó axe-core: no está instalado en el proyecto y no se instaló nada nuevo.
