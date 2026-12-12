---
name: avalonia-ui
description: Úsala cuando construyas, revises o migres interfaces de escritorio nativas con Avalonia 12 (XAML, MVVM con CommunityToolkit.Mvvm y bindings compilados) para Windows, macOS y Linux, sin tecnología web.
title: "Interfaces nativas con Avalonia 12 (XAML)"
category: design
level: Principal
status: active
tags: ["AgileForge","design","avalonia","xaml","desktop"]
---
<!-- af-audit: familia-9 -->

# Interfaces nativas con Avalonia 12 (XAML)

## Cuándo usarla
Pantallas, componentes, temas, navegación o migración de una app de escritorio en Avalonia. Avalonia dibuja toda la interfaz por su cuenta: no hay HTML, CSS ni navegador. El código C# de fondo sigue `csharp-dotnet`.

## Paso 0: detectar la versión
Lee la versión de `Avalonia` en `Directory.Packages.props` o el `.csproj`. Vigentes (dic. 2026): **12.1.x** estable, 12.0 soportada, 11.3 legado. Si es 11.x, no mezcles APIs de 12: consulta `references/migracion-11-a-12.md` y propone la migración como tarea aparte. TFM recomendado: `net10.0`.

## Pasos
1. **MVVM estricto:** vistas `.axaml`, lógica en ViewModels con `CommunityToolkit.Mvvm`. Forma actual: `[ObservableProperty] public partial string Nombre { get; set; }` (propiedades parciales; los campos `_nombre` son la forma antigua) y `[RelayCommand]` (async con `CancellationToken`). Code-behind solo para detalles visuales.
2. **Bindings compilados:** en Avalonia 12 están activos por defecto; pon `x:DataType` en cada vista y en cada `DataTemplate`. Un binding roto debe fallar al compilar. `{ReflectionBinding}` solo con justificación escrita.
3. **Tokens de diseño como recursos:** colores, tipografías, espaciados y radios en `App.axaml` (`ResourceDictionary` con `ThemeDictionaries` Light/Dark) y usados con `{DynamicResource}`. Ningún color escrito a mano en una vista.
4. **Tema:** `FluentTheme` como base; estilos propios por `ControlTheme` para los componentes del sistema de diseño (chips, tarjetas, botones).
5. **Fuentes incrustadas:** tipografías dentro del ensamblado (`avares://`), nunca se asume que estén instaladas.
6. **Hilos:** trabajo largo fuera del hilo de interfaz; los cambios visibles vuelven con `Dispatcher.UIThread.InvokeAsync`. Los `DispatcherTimer` se crean en el hilo de interfaz. La interfaz nunca se congela.
7. **Listas largas:** controles virtualizados (`ListBox`, `ItemsRepeater`). `DataGrid` está en mantenimiento: para tablas nuevas evalúa `TableView` (12.1+) o `TreeDataGrid` (requiere licencia Accelerate); confirma ambos en la documentación de la versión instalada.
8. **Servicios de plataforma:** archivos con `TopLevel.StorageProvider`, portapapeles y arrastrar/soltar con la API asíncrona; nada de rutas fijas ni diálogos nativos propios.
9. **Validación:** `INotifyDataErrorInfo` (`ObservableValidator`); la validación por DataAnnotations viene desactivada en 12, actívala solo si la usas.
10. **Accesibilidad:** `AutomationProperties.Name` en controles sin texto, `AutomationProperties.LabeledBy` en campos, orden de tabulación lógico, foco visible, estado con color + ícono + texto, contraste AA (4.5:1 texto, 3:1 controles).
11. **Textos:** en recursos (`.resx`) para corregirlos sin tocar la lógica.
12. **Diagnóstico:** `AvaloniaUI.DiagnosticsSupport` + `AttachDeveloperTools()` solo en Debug.

## Anti-patrones
- Incrustar un WebView para «hacerlo más rápido» con HTML.
- `{Binding}` sin `x:DataType` o `{ReflectionBinding}` para esquivar errores de compilación.
- Valores mágicos de tamaño y color repartidos por las vistas.
- Llamadas de red o base de datos desde el code-behind.
- Mezclar versiones distintas de los paquetes `Avalonia.*`.

## Reglas AgileForge
1. Cada vista nueva o tocada entra con captura en tema claro y oscuro a 1280×800, y nota de navegación completa con teclado.
2. Cero advertencias de bindings y cero APIs obsoletas de Avalonia en la salida de compilación; pega el conteo.
3. Los flujos principales tienen al menos una prueba headless (`[AvaloniaFact]`).
4. Evidencia (capturas, conteos de compilación, salida de pruebas) en `submit_for_review`.

## Cómo verificar
- `dotnet build -warnaserror` sin advertencias de bindings (AVLN) ni de obsolescencia.
- Pruebas con `Avalonia.Headless.XUnit` (xUnit v3 en Avalonia 12): `[assembly: AvaloniaTestApplication(typeof(...))]` y `[AvaloniaFact]`; simular teclado con `KeyTextInput`.
- Revisión manual: tema claro y oscuro, 1280×800 y 1920×1080, escalado 150 %, uso completo solo con teclado y con lector de pantalla (Narrator o VoiceOver) en una vista clave.

## Fuentes y licencias
- Cambios de Avalonia 12, pruebas headless y bindings compilados: documentación oficial (avaloniaui/avalonia-docs) consultada con Context7 el 2026-12-12. `[ObservableProperty]` en propiedades parciales: documentación de CommunityToolkit.Mvvm (Context7).
- Tabla de versiones y renombres 11→12: ideas de `linuxdevel/Avalonia-skills` (avalonia-versions, avalonia-mvvm), Arne Brune Olsen, MIT. Texto propio.
- Flujo de pruebas, hilos y accesibilidad: ideas de `wieslawsoltes/development-plugin-for-avalonia`, Wiesław Šoltés, MIT. Texto propio.
- Contrastado con `managedcode/dotnet-skills` (avalonia), Managed Code, MIT; no se copió texto.
