---
name: sqlite-mysql-bridge
description: Úsala cuando escribas SQL que deba funcionar tanto en SQLite local como en MySQL/MariaDB de producción, o cuando migres esquema o datos entre ambos motores con PDO.
title: "Puente SQLite y MySQL"
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering","sqlite","mysql","pdo"]
---
<!-- af-audit: familia-3 -->

# Puente SQLite y MySQL

## Cuándo usarla
Cuando el mismo código corre sobre SQLite (desarrollo, XAMPP) y MySQL/MariaDB (hosting), o al portar un esquema. Para planes e índices, combínala con `database-optimization`.

## Principio
Las diferencias viven en una sola capa: el driver de almacenamiento (`StorageDriverInterface::getDriverName()` devuelve `sqlite`, `mysql` o `pgsql`). La interfaz `api/StorageDriverInterface.php` existe pero hoy no tiene implementación; el código usa `api/Database.php` (solo SQLite). Si se añade MySQL, las diferencias van en una implementación de esa interfaz; créala antes de bifurcar. El resto del código no pregunta por el motor. Prefiere SQL común; bifurca solo donde la tabla de abajo lo exige.

## Conexión PDO
- `PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION` (por defecto desde PHP 8.0, decláralo igual).
- En MySQL, `PDO::ATTR_EMULATE_PREPARES => false`: con PDO_MYSQL la emulación viene activada y oculta errores de preparación hasta la ejecución. `api/Database.php` ya lo fija en SQLite; replica en MySQL.
- DSN MySQL con `charset=utf8mb4` (nunca `utf8`, que es utf8mb3 de 3 bytes y pierde emojis).
- Id insertado: `$pdo->lastInsertId()` funciona en ambos.

## Diferencias que rompen
| Tema | SQLite | MySQL 8 | Regla |
|---|---|---|---|
| Clave autoincremental | `INTEGER PRIMARY KEY` (ya autoincrementa) | `INT AUTO_INCREMENT PRIMARY KEY` | En SQLite evita `AUTOINCREMENT` salvo que no se puedan reutilizar ids |
| Upsert | `INSERT ... ON CONFLICT(col) DO UPDATE SET c = excluded.c` | `INSERT ... VALUES (...) AS new ON DUPLICATE KEY UPDATE c = new.c` (8.0.19+) | No uses `VALUES(c)` en la parte UPDATE: obsoleto en MySQL 8.0.20+ (MariaDB no admite el alias `AS new` y sigue necesitando `VALUES(c)`) |
| Ignorar duplicado | `INSERT OR IGNORE` | `INSERT IGNORE` | En MySQL también convierte en avisos truncados y otros errores: prefiere el upsert explícito |
| Concatenar | `a \|\| b` | `CONCAT(a, b)` | En MySQL `\|\|` es OR lógico salvo `PIPES_AS_CONCAT`: concatena en PHP o añade un helper al driver cuando exista |
| `RETURNING` | Sí (3.35+) | No (MariaDB sí en `INSERT`) | Usa `lastInsertId()` y relee |
| Identificadores | `"col"` | `` `col` `` (o `"` con `ANSI_QUOTES`) | Evita palabras reservadas como nombre |
| Fechas | `datetime('now')` | `NOW()` | Guarda UTC ISO 8601 generado en PHP; no uses funciones del motor |
| Tipos | Afinidad flexible; `STRICT` (3.37+) los impone | Tipos estrictos, modo SQL estricto por defecto | Valida en PHP; declara `VARCHAR(n)` explícito |
| Booleanos | 0/1 | `TINYINT(1)` 0/1 | Enteros 0/1 en ambos |
| `ALTER TABLE` | `ADD COLUMN`, `RENAME`, `DROP COLUMN` (3.35+) con límites | Completo | Cambios complejos: crea tabla nueva, copia, renombra |

## Texto, mayúsculas y orden
- SQLite: `=` distingue mayúsculas (colación BINARY); `LIKE` no las distingue solo en ASCII.
- MySQL 8: la colación por defecto de `utf8mb4` es `utf8mb4_0900_ai_ci`, que no distingue mayúsculas **ni acentos** (`'é' = 'e'`). MariaDB usa por defecto `utf8mb4_general_ci` (o `utf8mb4_uca1400_ai_ci` desde 11.5): fija la colación explícitamente.
- Consecuencia: un `UNIQUE` sobre email o slug se comporta distinto. Normaliza en PHP (`mb_strtolower`, sin espacios) antes de guardar y comparar, o fija la colación de la columna.
- Nunca asumas orden sin `ORDER BY`; añade un desempate único (`id`).

## Transacciones y bloqueo
- SQLite: `BEGIN IMMEDIATE` toma el bloqueo de escritura al inicio.
- MySQL (InnoDB): `START TRANSACTION` y `SELECT ... FOR UPDATE` sobre las filas a proteger; reintenta una vez ante interbloqueo (`1213`).
- PDO `beginTransaction()` en SQLite abre `BEGIN` diferido: para escrituras usa `exec('BEGIN IMMEDIATE')` como hace `api/Database.php`.

## Migrar datos
1. Exporta con PDO por lotes (por ejemplo 500 filas) dentro de una transacción en destino.
2. Desactiva y reactiva comprobaciones de claves foráneas solo durante la carga y vuelve a comprobarlas al final.
3. Compara conteos y una suma de control por tabla (por ejemplo, `SUM(id)` o hash de columnas clave).

## Anti-patrones
- Funciones de fecha o de texto propias del motor dentro de consultas compartidas.
- Confiar en que SQLite acepte un dato y MySQL también (longitudes, tipos, fechas inválidas).
- `INSERT IGNORE` como upsert silencioso.
- `||` para concatenar en SQL compartido.

## Cómo verificar
| Comprobación | Evidencia |
|---|---|
| Esquema | Ejecuta las migraciones en ambos motores; salida sin errores |
| Consultas clave | Mismo resultado en SQLite y MySQL (incluye un caso con mayúsculas y acentos) |
| Upsert | Insertar dos veces la misma clave deja una fila actualizada |
| Migración | Tabla de conteos y sumas origen frente a destino |
| Pruebas | `npm test` en verde con `AGILEFORGE_DB_PATH` temporal |

Ejemplos por motor: [references/dialectos.md](references/dialectos.md).

## Reglas AgileForge
- Nunca migres ni pruebes contra `data/agileforge.sqlite`; trabaja con copias y `AGILEFORGE_DB_PATH`.
- Toda bifurcación por motor va en una implementación de `StorageDriverInterface` (hoy no existe ninguna), con prueba para cada rama.
- Adjunta la tabla de verificación en `submit_for_review` e indica qué motor y versión probaste.

## Fuentes y licencias
- Documentación oficial: SQLite (*UPSERT*, *RETURNING*, *STRICT Tables*, *ALTER TABLE*, *Datatypes*; dominio público), MySQL 8.0 Reference Manual (*INSERT ... ON DUPLICATE KEY UPDATE*, *Character Sets*), PHP Manual (*PDO*, *PDO_MYSQL*). Consultadas con Context7.
- alirezarezvani/claude-skills, `sql-database-assistant` (MIT): tabla de dialectos como punto de partida. Ideas adaptadas, texto propio.
