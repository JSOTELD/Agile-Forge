# Configuración de referencia

```js
// playwright.config.js
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  failOnFlakyTests: !!process.env.CI,
  reporter: 'line',
  // Servidor propio con BD temporal: nunca reutilices el del usuario (escribe en data/agileforge.sqlite).
  webServer: {
    command: 'php -S 127.0.0.1:8099 -t . router.php',
    url: 'http://127.0.0.1:8099',
    reuseExistingServer: false,
    env: { AGILEFORGE_DB_PATH: process.env.AGILEFORGE_DB_PATH ?? `${process.env.TEMP ?? '/tmp'}/af-e2e.sqlite` },
  },
  use: {
    baseURL: 'http://127.0.0.1:8099',
    trace: process.env.CI ? 'on-first-retry' : 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  expect: {
    toHaveScreenshot: { maxDiffPixelRatio: 0.01 },
  },
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.js/ },
    {
      name: 'escritorio',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 },
             storageState: 'e2e/.auth/usuario.json' },
      dependencies: ['setup'],
    },
    {
      name: 'movil',
      use: { ...devices['Pixel 7'], viewport: { width: 360, height: 800 },
             storageState: 'e2e/.auth/usuario.json' },
      dependencies: ['setup'],
    },
  ],
});
```

## Prueba tipo
```js
import { test, expect } from '@playwright/test';

test('mueve una historia a revisión', async ({ page }) => {
  await page.goto('/');
  const tarjeta = page.getByRole('article', { name: 'Login con correo' });
  await tarjeta.getByRole('button', { name: 'Mover a…' }).click();
  await page.getByRole('menuitem', { name: 'Revisión' }).click();
  await expect(page.getByRole('status')).toHaveText(/movida a Revisión/);
});
```

## Captura visual acotada
```js
await expect(page.getByRole('main')).toHaveScreenshot('tablero.png', {
  mask: [page.getByTestId('fecha-actualizacion')],
});
```
`animations: 'disabled'` y `caret: 'hide'` ya son el valor por defecto de `toHaveScreenshot`.

Notas:
- El nombre de proyecto y el SO forman parte de la ruta de la captura base: genera y actualiza (`--update-snapshots`) en el mismo entorno que el CI.
- Añade `e2e/.auth/` a `.gitignore`.
