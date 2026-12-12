---
name: gameplay-engineering
description: Úsala cuando implementes o revises código de juego: bucle y paso fijo, máquinas de estados, entrada, datos ajustables, IA (árboles de comportamiento, utilidad, navegación, percepción), audio por eventos y presupuesto de frame con pruebas deterministas.
title: "Ingeniería de gameplay, IA de juego y rendimiento por frame"
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering","videojuegos","performance"]
---
<!-- af-audit: familia-10 -->

# Ingeniería de gameplay, IA de juego y rendimiento por frame

## Cuándo usarla
- Implementar una mecánica descrita en un GDD (`game-design-doc`).
- Escribir IA de enemigos o NPC, navegación o percepción.
- Integrar audio, efectos o shaders que dependen del estado del juego.
- Revisar código de juego por bugs de timing, estados imposibles o caídas de frame.

## 1. Bucle y tiempo
- Separa **simulación** (paso fijo) de **render** (variable). Física y lógica que afecta al resultado van en el paso fijo; interpolación visual en el render.
- Valores por defecto verificados en la documentación oficial: Godot 4 `physics/common/physics_ticks_per_second = 60` (`_physics_process`); Unity `Time.fixedDeltaTime = 0.02` (50 Hz, `FixedUpdate`). Confírmalos en el proyecto, no los asumas.
- Multiplica por `delta` todo movimiento en paso variable; nunca mezcles los dos relojes en la misma variable.
- Pausa y cámara lenta: usa la escala de tiempo del motor y decide qué sistemas la ignoran (UI, audio de menú).

## 2. Estado y arquitectura
- Una **máquina de estados** por entidad con transiciones explícitas; los estados imposibles deben ser irrepresentables.
- Jerárquica (HSM) cuando muchos estados comparten transiciones (p. ej. "recibir daño" desde cualquier subestado). Con pila (*pushdown*) cuando hay que volver al estado anterior (pausa, menú, aturdimiento).
- Composición antes que herencia profunda: componentes pequeños o ECS cuando hay miles de entidades iguales.
- Comunicación por señales o eventos tipados; evita buscar nodos u objetos por nombre en cada frame.
- Parámetros de diseño en datos (recursos, ScriptableObject, JSON) con validación de rango al cargar.

## 3. Entrada y sensación
- Lee entrada en el render y consúmela en el paso fijo mediante un búfer (*input buffer*, p. ej. 100–150 ms, configurable).
- Tiempo de coyote, cancelaciones y ventanas de acción como parámetros, no constantes mágicas.
- Reasignación de controles y soporte de mando son requisito de accesibilidad.

## 4. IA de juego
- Elige por complejidad: FSM (pocos comportamientos) → árbol de comportamiento (muchos, reutilizables) → utilidad o GOAP (decisiones con muchas variables).
- Navegación: A* en rejilla/grafo, navmesh en 3D, campos de flujo (*flow fields*) para multitudes. Recalcula rutas por evento o con intervalo, no cada frame.
- Percepción: cono de visión + línea de visión, oído por radio y evento, memoria de **última posición conocida** con olvido temporal.
- La IA debe ser legible para el jugador (aviso antes de atacar) y ajustable desde datos.
- Detalle y patrones: `references/ia-y-rendimiento.md`.

## 5. Audio, efectos y gráficos
- El código emite **eventos** (`on_hit`, `on_footstep`) y el sistema de audio decide qué sonar; sin rutas de archivo de audio en gameplay.
- Límite de voces simultáneas y prioridad; subtítulos y señales visuales para sonidos importantes.
- Shaders y partículas: mide su coste en el dispositivo objetivo más débil.

## 6. Presupuesto de frame
- Fija el objetivo con el equipo (60 fps = 16.67 ms; 30 fps = 33.3 ms) y repártelo por sistema. **Si no hay presupuesto acordado, el rendimiento es NO EVALUADO**, no aprobado.
- Mide con el perfilador del motor en build de lanzamiento, no en el editor.
- Prohibido en el bucle por frame: asignar memoria (usa pools), buscar objetos, consultas físicas innecesarias, logs.
- Activa/desactiva el procesado de entidades fuera de pantalla o lejanas.

## 7. Pruebas
- Lógica pura (fórmulas, transiciones, economía) en funciones testeables sin motor.
- Semilla fija para todo azar en pruebas; la misma entrada debe dar el mismo resultado.
- Pruebas de transición de estados: cada transición válida y que las inválidas se rechazan.

## Cómo verificar
| Comprobación | Evidencia |
|---|---|
| Lógica de resultado en paso fijo | Revisión de código señalando el callback |
| Transiciones de estado probadas | Salida de pruebas |
| Parámetros en datos con rango | Archivo de datos + validación |
| Frame medido contra presupuesto (o NO EVALUADO) | Captura del perfilador |
| 0 asignaciones por frame en el bucle caliente | Perfilador de memoria |

## Reglas AgileForge
1. **Originalidad y derechos.** No copies código, assets ni sistemas propietarios de otros juegos; implementa técnicas conocidas (A*, FSM, árboles de comportamiento) con código propio. Revisa la licencia de cada asset o librería.
2. No inventes APIs del motor: consulta la documentación oficial de la versión del proyecto (Context7) antes de usarla.
3. Sin telemetría ni red no pedidas en el código de juego.
4. Antes de `submit_for_review`, adjunta pruebas en verde y la tabla de "Cómo verificar"; lo no medido se declara NO EVALUADO.

## Fuentes y licencias
- Pautas de programador de gameplay, IA y perfilado adaptadas de `Donchitos/Claude-Code-Game-Studios` (MIT).
- Patrones de Godot y Unity ECS contrastados con `wshobson/agents` game-development (MIT).
- Máquinas de estados avanzadas, navegación y optimización contrastadas con `thedivergentai/Game-Dev-Agentic-Skills` (LGPL-3.0): solo inspiración, sin texto copiado.
- Valores por defecto verificados con Context7 en la documentación oficial de Godot (stable) y Unity 6000.6 el 2026-12-12.
- Texto redactado de nuevo en español.
