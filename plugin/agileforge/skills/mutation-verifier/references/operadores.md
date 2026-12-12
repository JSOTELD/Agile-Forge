# Catálogo de operadores de mutación

| Operador | Ejemplo | Qué revela si sobrevive |
|---|---|---|
| Relacional | `>=` → `>`, `<` → `<=` | Falta caso de límite exacto |
| Igualdad | `===` → `!==` | Rama sin aserción |
| Lógico | `&&` → `\|\|`, quitar `!` | Condición compuesta sin probar por partes |
| Guarda eliminada | borrar `if (!$canApprove) return 403;` | Permiso sin prueba negativa |
| Retorno | `return x` → `return null` / `[]` / `true` | Resultado no comprobado |
| Constante | `0` → `1`, `''` → `'x'`, `403` → `200` | Valor no afirmado |
| Llamada eliminada | quitar `release_lock()`, `log_audit()` | Efecto secundario sin verificar |
| Aritmético | `+` → `-`, `*` → `/` | Cálculo sin caso con valores distintos |
| Excepción | quitar `throw` | Camino de error sin prueba |

## Equivalentes (no cuentan como fallo, pero hay que razonarlos)
- La mutación no cambia ninguna salida observable (p. ej. `i < n` ↔ `i != n` en un bucle que siempre suma de uno en uno).
- Código muerto: si la línea nunca se ejecuta, es "sin cobertura", no equivalente; considera borrarla.
- Optimizaciones (cachés) donde el resultado es el mismo con o sin ellas.

## Copia de seguridad y restauración
```bash
cp api/Repository.php "$TMP/Repository.php.bak"
sha256sum api/Repository.php > "$TMP/antes.sha"
trap 'cp "$TMP/Repository.php.bak" api/Repository.php' EXIT
# ... mutar, ejecutar pruebas ...
cp "$TMP/Repository.php.bak" api/Repository.php
sha256sum -c "$TMP/antes.sha"   # debe dar OK; git diff --stat no basta si la línea ya tenía cambios
```

## Priorización
1. Permisos y gobernanza (quién aprueba, firma humana, locks).
2. Validación de entrada y límites.
3. Transiciones de estado.
4. Cálculos.
5. Resto: solo si sobra tiempo.
