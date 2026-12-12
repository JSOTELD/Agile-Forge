# Guion EXPLAIN QUERY PLAN en SQLite (PHP)

Referencia de apoyo para `database-optimization`. Úsalo siempre con una BD temporal o en memoria, nunca con `data/agileforge.sqlite`.

## Script de comprobación

```php
<?php
// php explain.php  (con AGILEFORGE_DB_PATH apuntando a una copia temporal)
$path = getenv('AGILEFORGE_DB_PATH') ?: ':memory:';
if (str_ends_with(strtolower(str_replace('\\', '/', $path)), 'data/agileforge.sqlite')) { // strtolower: Windows no distingue mayúsculas
    fwrite(STDERR, "Usa una copia temporal, no la BD real.\n");
    exit(1);
}
$pdo = new PDO("sqlite:$path", null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$sql = "SELECT id FROM tasks WHERE project_id = ? AND status = ? ORDER BY created_at";
$stmt = $pdo->prepare("EXPLAIN QUERY PLAN $sql");
$stmt->execute([1, 'todo']);
foreach ($stmt as $row) {
    echo $row['detail'], PHP_EOL;
}
```

## Casos verificados (SQLite 3.39.2, PHP 8.2)

Tabla `t(id INTEGER PRIMARY KEY, project_id, status, created_at, title, deleted_at)` con índices
`i1(project_id,status,created_at)`, `i2(title)`, `i3(created_at) WHERE deleted_at IS NULL`, `i4(project_id,created_at,id)`.

| Consulta | Plan |
|---|---|
| `WHERE project_id=1 AND status='a' ORDER BY created_at` | `SEARCH t USING COVERING INDEX i1 (project_id=? AND status=?)` (sin B-tree temporal) |
| `WHERE date(created_at)='2026-01-01'` | `SCAN t USING COVERING INDEX i4`: la función anula el índice |
| `WHERE created_at>=? AND created_at<? AND deleted_at IS NULL` | `SEARCH t USING INDEX i3 (created_at>? AND created_at<?)`: índice parcial |
| `WHERE title LIKE 'abc%'` (por defecto) | `SCAN t USING COVERING INDEX i2` |
| Igual con `PRAGMA case_sensitive_like=ON` | `SEARCH t USING COVERING INDEX i2 (title>? AND title<?)` |
| Keyset `(created_at,id) < (?,?)` o forma con `OR` | `SEARCH t USING COVERING INDEX i4 (project_id=? AND created_at<?)` |
| Subconsulta escalar por fila | `CORRELATED SCALAR SUBQUERY 1` |
| `1 NOT IN (SELECT NULL UNION SELECT 2)` | sin filas: el `NULL` vacía el resultado |

## Diagnóstico de bloqueos

1. `database is locked` con `busy_timeout=15000` indica transacciones largas, no falta de reintentos.
2. Busca `beginTransaction()` o `BEGIN` seguido de llamadas HTTP, IA o bucles largos antes del `COMMIT`.
3. Busca SELECT sin `fetchAll()` ni `closeCursor()` que sigan abiertos.
4. `PRAGMA wal_checkpoint(TRUNCATE);` en una copia para comprobar que el WAL no crece sin límite.

## Mantenimiento

- `PRAGMA optimize;` al cerrar conexiones de larga vida o tras migraciones.
- `PRAGMA integrity_check;` y `PRAGMA foreign_key_check;` tras migrar.
- `VACUUM` solo en mantenimiento planificado: reescribe todo el archivo y bloquea.
