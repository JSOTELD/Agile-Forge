# Avalonia 11 → 12: cambios que rompen

Apoyo para `avalonia-ui`. Verificado con Context7 (avaloniaui/avalonia-docs, "avalonia12-breaking-changes") el 2026-12-12.

## Versiones
- 12.1.x: estable actual. 12.0: soportada. 11.3: legado (solo mantener).
- Avalonia 12 exige `net8.0` o superior; usa `net10.0` (LTS; .NET 8 quedó sin soporte el 2026-11-10). Android/iOS requieren `net10.0`.
- Todos los paquetes `Avalonia.*` del núcleo deben tener **la misma versión** (fíjala en `Directory.Packages.props`).

## Tabla de cambios
| Avalonia 11 | Avalonia 12 |
|---|---|
| `AvaloniaUseCompiledBindingsByDefault` opcional | Activado por defecto: `{Binding}` sin `x:DataType` no compila. Para casos dinámicos: `{ReflectionBinding}` |
| Validación por DataAnnotations activa | Desactivada por defecto; actívala explícitamente si la usas |
| `Avalonia.Diagnostics` + `AttachDevTools()` | `AvaloniaUI.DiagnosticsSupport` + `AttachDeveloperTools()` (solo en Debug) |
| `Avalonia.ReactiveUI` | `ReactiveUI.Avalonia` |
| `Avalonia.Headless.XUnit` con xUnit 2 / NUnit 3 | xUnit v3 / NUnit 4 |
| `TextBox.Watermark` | `PlaceholderText` |
| Diálogos de archivo antiguos | `TopLevel.StorageProvider` (`IStorageProvider`) |
| Portapapeles y arrastrar/soltar síncronos | API asíncrona con `DataTransfer` |
| `Window.SystemDecorations` | `WindowDecorations` |
| `UseSkia()` implícito con texto | Si llamas `UseSkia()` a mano, añade el paquete `Avalonia.HarfBuzz` y `.UseHarfBuzz()` |

## Comportamiento que cambia en silencio
- `DispatcherTimer` usa el dispatcher del hilo actual: créalo en el hilo de la interfaz.
- `Dispatcher.InvokeAsync` captura el `ExecutionContext`.

## Controles de datos
- `DataGrid` está en modo mantenimiento; para tablas nuevas evalúa `TableView` (12.1+) o `TreeDataGrid` (confirmar en la documentación de la versión instalada).
- `TreeDataGrid` requiere licencia de Avalonia Accelerate desde 11.2 (confirmar en la documentación de la versión instalada): confirma la licencia antes de adoptarlo.

## Procedimiento de migración
1. Rama propia; subir todos los paquetes `Avalonia.*` a la vez.
2. Compilar y corregir primero los bindings (`x:DataType` en cada vista y plantilla).
3. Renombres de la tabla; luego pruebas headless (migrar a xUnit v3).
4. Revisión manual de diálogos de archivo, portapapeles, ventanas sin decoración y temporizadores.
