# Errores RFC 9457 y paginación por cursor en PHP

Referencia de apoyo para `api-design-patterns`. Código ilustrativo, adáptalo a `api/bootstrap.php` y a los controladores existentes.

## Helper de error compatible

```php
function problem(int $status, string $title, string $detail, string $type = 'about:blank', array $errors = []): never
{
    http_response_code($status);
    header('Content-Type: application/problem+json; charset=utf-8');
    $body = [
        'type'     => $type,
        'title'    => $title,
        'status'   => $status,
        'detail'   => $detail,
        'instance' => strtok($_SERVER['REQUEST_URI'] ?? '', '?'),
        'error'    => $detail, // compatibilidad con clientes que leen "error"
    ];
    if ($errors) {
        $body['errors'] = $errors;
    }
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
```

- `title` es fijo por `type`; el caso concreto va en `detail`.
- Registra en el log la causa técnica y un id de correlación; no la pongas en `detail`.
- Las pruebas que hoy comprueban `body.error` siguen pasando.

## Cursor keyset

```php
$limit = max(1, min(200, (int)($_GET['limit'] ?? 50)));
$params = [':project' => $projectId];
$where = 'project_id = :project';

if (!empty($_GET['cursor'])) {
    $raw = base64_decode(strtr($_GET['cursor'], '-_', '+/'), true);
    $cur = $raw === false ? null : json_decode($raw, true);
    if (!is_array($cur) || !isset($cur['t'], $cur['i']) || !is_int($cur['i'])) {
        problem(400, 'Cursor inválido', 'El parámetro cursor no es válido.');
    }
    $where .= ' AND (created_at < :t1 OR (created_at = :t2 AND id < :i))';
    $params[':t1'] = $params[':t2'] = (string)$cur['t'];
    $params[':i'] = $cur['i'];
}

$sql = "SELECT id, title, status, created_at FROM tasks WHERE $where
        ORDER BY created_at DESC, id DESC LIMIT " . ($limit + 1);
$stmt = $pdo->prepare($sql);
$stmt->execute($params);
$rows = $stmt->fetchAll();

$hasMore = count($rows) > $limit;
$rows = array_slice($rows, 0, $limit);
$next = null;
if ($hasMore) {
    $last = end($rows);
    $next = rtrim(strtr(base64_encode(json_encode(['t' => $last['created_at'], 'i' => (int)$last['id']])), '+/', '-_'), '=');
}
echo json_encode(['items' => $rows, 'next_cursor' => $next, 'has_more' => $hasMore]);
```

- Pide `limit + 1` filas para saber si hay más sin un `COUNT(*)`.
- El índice que sostiene la consulta es `(project_id, created_at, id)`. Compruébalo con `EXPLAIN QUERY PLAN` (skill `database-optimization`).
- La forma `(a < x OR (a = x AND b < y))` funciona en SQLite y MySQL. SQLite 3.15+ y MySQL también aceptan valores de fila `(a, b) < (x, y)`.

## Idempotency-Key

1. Tabla `idempotency_keys(project_id INTEGER NOT NULL, key TEXT NOT NULL, request_hash TEXT NOT NULL, status INT, body TEXT, created_at TEXT, PRIMARY KEY(project_id, key))`: la clave nunca se comparte entre proyectos.
2. En `BEGIN IMMEDIATE`: `INSERT` de la clave; si falla por `UNIQUE`, lee la fila. Si el hash coincide, devuelve la respuesta guardada; si no, 422.
3. Ejecuta la operación, guarda status y cuerpo, `COMMIT`.
4. Purga claves antiguas (por ejemplo, más de 24 h) en una tarea de mantenimiento.

## Cabeceras útiles

| Cabecera | Uso |
|---|---|
| `Location` | URL del recurso creado (201) |
| `ETag` / `If-Match` | Control optimista; 412 si no coincide |
| `Retry-After` | Segundos de espera tras 429 o 503 |
| `Deprecation` / `Sunset` | Aviso y fecha de retirada de una ruta |
