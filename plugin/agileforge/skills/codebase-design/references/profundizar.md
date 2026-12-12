# Profundizar módulos: dependencias, costuras y pruebas

Detalle de apoyo para `codebase-design`.

## Categorías de dependencias
| Categoría | Ejemplo AgileForge | Cómo se prueba el módulo profundizado |
|---|---|---|
| En proceso | cálculo de puntos de sprint, máquina de estados | Directamente por su interfaz; sin adaptador. |
| Sustituible local | SQLite vía PDO | SQLite temporal (`AGILEFORGE_DB_PATH` en carpeta temporal); la costura queda interna. |
| Remota propia | API PHP llamada desde el servidor MCP | Puerto en la costura; adaptador HTTP en producción y adaptador en memoria en prueba. |
| Externa | proveedor de modelos, GitHub | Puerto inyectado; las pruebas usan un doble. Nunca red real en las pruebas. |

## Disciplina de costuras
- Un solo adaptador es indirección, no una costura. Espera a tener el segundo (normalmente el de prueba).
- Un módulo profundo puede tener costuras internas para sus propias pruebas; no las expongas en la interfaz pública.

## Estrategia de pruebas: reemplazar, no apilar
- Cuando exista la prueba en la interfaz del módulo profundizado, borra las pruebas de los módulos superficiales que absorbió.
- Las pruebas afirman resultados observables, no estado interno.
- Si una prueba cambia cuando cambia la implementación (y no el comportamiento), está probando por debajo de la interfaz.

## Diseñar dos veces (decisiones caras)
1. Escribe en 5-10 líneas las restricciones: qué debe cumplir cualquier interfaz y de qué depende.
2. Esboza 2-3 alternativas con una restricción distinta cada una:
   - mínima: 1-3 puntos de entrada;
   - flexible: varios casos de uso;
   - centrada en el llamador más común.
3. Por cada una: firma, ejemplo de uso, qué oculta, estrategia de dependencias, dónde la palanca es alta y dónde floja.
4. Compara por profundidad, localidad y coste de prueba. Elige y registra el porqué con `record_decision` si es difícil de revertir.
Puedes repartir las alternativas entre subagentes en paralelo (ver `context-sentinel`) si el problema lo justifica.
