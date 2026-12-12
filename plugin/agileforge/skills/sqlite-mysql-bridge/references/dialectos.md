# Dialectos SQLite y MySQL: ejemplos

Referencia de apoyo para `sqlite-mysql-bridge`.

## Upsert

```sql
-- SQLite 3.24+
INSERT INTO settings (project_id, key, value) VALUES (:p, :k, :v)
ON CONFLICT(project_id, key) DO UPDATE SET value = excluded.value;

-- MySQL 8.0.19+ (alias de fila; evita VALUES(col) en la parte UPDATE)
INSERT INTO settings (project_id, `key`, value) VALUES (:p, :k, :v) AS new
ON DUPLICATE KEY UPDATE value = new.value;
```

En PHP, elige la sentencia según el driver:

```php
$sql = $driver === 'mysql'
    ? 'INSERT INTO settings (project_id, `key`, value) VALUES (?, ?, ?) AS new ON DUPLICATE KEY UPDATE value = new.value'
    : 'INSERT INTO settings (project_id, "key", value) VALUES (?, ?, ?) ON CONFLICT(project_id, "key") DO UPDATE SET value = excluded.value';
$pdo->prepare($sql)->execute([$projectId, $key, $value]);
```

MariaDB no acepta el alias `AS new`: allí se mantiene `VALUES(value)`. Si el hosting es MariaDB, detecta la versión con `SELECT VERSION()` en el driver.

## Clave primaria

```sql
-- SQLite: INTEGER PRIMARY KEY es alias de rowid y ya asigna ids crecientes
CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL) STRICT;

-- MySQL
CREATE TABLE tasks (id INT AUTO_INCREMENT PRIMARY KEY, title VARCHAR(200) NOT NULL)
  DEFAULT CHARSET = utf8mb4;
```

`AUTOINCREMENT` en SQLite solo garantiza que no se reutilicen ids de filas borradas y añade la tabla `sqlite_sequence`.

## Tablas STRICT (SQLite 3.37+)

- Tipos permitidos: `INT`, `INTEGER`, `REAL`, `TEXT`, `BLOB`, `ANY`.
- Un valor que no encaja produce `SQLITE_CONSTRAINT_DATATYPE` en vez de guardarse tal cual.
- Útil para detectar en local los datos que MySQL rechazaría.

## Mayúsculas y acentos

| Comparación | SQLite (BINARY) | MySQL 8 (`utf8mb4_0900_ai_ci`) |
|---|---|---|
| `'a' = 'A'` | 0 | 1 |
| `'é' = 'e'` | 0 | 1 |
| `'a' LIKE 'A'` | 1 | 1 |

Para comparar sin distinguir en ambos: guarda una columna normalizada (`email_norm`) con índice `UNIQUE`.

## Concatenación

```sql
-- No portable
SELECT first || ' ' || last FROM users;
-- Portable: concatena en PHP, o
SELECT CONCAT(first, ' ', last) FROM users;  -- MySQL
```

SQLite no tiene `CONCAT` antes de 3.44; con 3.39 (XAMPP actual) usa `||` en la rama SQLite del driver.

## Fechas

Genera la fecha en PHP y pásala como parámetro:

```php
$now = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d\TH:i:s\Z');
```

El formato ISO 8601 se ordena bien como texto en SQLite y se convierte a `DATETIME` en MySQL si la columna lo requiere (en ese caso usa `Y-m-d H:i:s`).
