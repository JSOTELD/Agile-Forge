# IA de juego y rendimiento: patrones

## Elegir arquitectura de IA
| Situación | Opción | Riesgo |
|---|---|---|
| ≤5 comportamientos, transiciones claras | FSM | Explosión de transiciones si crece |
| Comportamientos reutilizables y prioridades | Árbol de comportamiento | Árboles enormes difíciles de depurar |
| Muchas variables continuas (hambre, miedo, munición) | Utilidad (puntuación por acción) | Oscilación: añade coste de cambio o histéresis |
| Objetivos con planes de varios pasos | GOAP | Coste de planificación: limita frecuencia |

## Percepción
- Visión: distancia ≤ radio, ángulo ≤ medio cono, raycast sin obstáculos. Comprueba a intervalos (p. ej. 5–10 veces por segundo), no cada frame.
- Oído: los ruidos son eventos con posición y volumen; la IA los recibe, no los busca.
- Memoria: guarda última posición conocida y marca de tiempo; investiga y olvida tras N segundos.
- Estados de alerta: tranquilo → sospecha → búsqueda → combate, con indicador para el jugador.

## Navegación
- A*: heurística admisible (Manhattan en rejilla de 4, octil en 8, euclídea en continuo).
- Navmesh: regenera solo las zonas que cambian; usa evitación local para multitudes.
- Campos de flujo: un cálculo para muchos agentes con el mismo destino.
- Reparte cálculos de ruta en varios frames si hay muchos agentes.

## Depuración
Dibuja en modo debug conos de visión, rutas, estado actual y puntuaciones de utilidad. Registra transiciones con marca de tiempo solo en debug.

## Rendimiento
| Problema | Síntoma | Corrección |
|---|---|---|
| Asignaciones por frame | Picos periódicos del recolector | Pools y buffers reutilizados |
| Búsquedas por nombre/tipo cada frame | CPU alta en scripts | Cachear referencias al iniciar |
| Raycasts masivos | Coste de física alto | Intervalos, capas, límites de distancia |
| Overdraw y partículas | GPU alta en móviles | Reducir capas transparentes, LOD |
| Demasiadas entidades activas | Coste lineal con el mundo | Desactivar procesado lejos de cámara |

## Prueba determinista mínima
1. Fija la semilla del generador aleatorio.
2. Simula N pasos fijos con una secuencia de entradas registrada.
3. Compara el estado final con el esperado (posición, vida, estado de IA).
