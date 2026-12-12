# Patrones accesibles por componente

## Modal
```html
<button id="abrir" type="button">Nueva historia</button>
<dialog id="dlg" aria-labelledby="dlg-titulo">
  <h2 id="dlg-titulo">Nueva historia</h2>
  <label for="t">Título</label><input id="t" name="t">
  <button type="button" data-cerrar>Cancelar</button>
</dialog>
```
- `dlg.showModal()` ya hace el fondo inerte y gestiona Esc. Al cerrar, devuelve el foco a `#abrir`.
- Esperado en NVDA: "Nueva historia, diálogo" y después el primer control.

## Mensaje de estado
```html
<div id="estado" role="status"></div>
<script>
  // El contenedor existe desde la carga; solo cambia el texto.
  document.getElementById('estado').textContent = 'Historia guardada';
</script>
```

## Botón conmutador y desplegable
```html
<button type="button" aria-pressed="false">Solo mis tareas</button>
<button type="button" aria-expanded="false" aria-controls="menu">Acciones</button>
<ul id="menu" hidden>...</ul>
```
Actualiza `aria-pressed` / `aria-expanded` y `hidden` en el mismo manejador.

## Pestañas (patrón APG)
- Contenedor `role="tablist"`, cada pestaña `role="tab"` con `aria-selected` y `aria-controls`; panel `role="tabpanel"` con `aria-labelledby`.
- Solo la pestaña activa tiene `tabindex="0"`; las flechas izquierda/derecha cambian de pestaña; Inicio/Fin van a los extremos.

## Campo con error
```html
<label for="email">Correo</label>
<input id="email" type="email" aria-invalid="true" aria-describedby="email-err">
<p id="email-err">Escribe un correo con @, por ejemplo ana@empresa.com</p>
```

## Tarjeta Kanban movible sin arrastre
- Cada tarjeta es un `<article>` con encabezado; botón "Mover a…" que abre un menú con las columnas.
- Tras mover, anuncia en `role="status"`: "Historia X movida a Revisión" y deja el foco en la tarjeta movida.

## Snapshot ARIA en Playwright
```js
await expect(page.getByRole('dialog')).toMatchAriaSnapshot(`
  - dialog "Nueva historia":
    - heading "Nueva historia" [level=2]
    - textbox "Título"
    - button "Cancelar"
`);
```
