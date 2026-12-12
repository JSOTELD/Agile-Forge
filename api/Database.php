<?php
/**
 * AgileForge - Capa de Persistencia SQLite (PDO + Transacciones ACID)
 * Soporta modo WAL, bloqueos atómicos, auditoría de eventos y migración idempotente.
 */

declare(strict_types=1);

namespace AgileForge;

require_once __DIR__ . '/DatabaseCatalogSeeds.php';

use PDO;
use PDOException;
use RuntimeException;

class Database
{
    use DatabaseCatalogSeeds;

    /**
     * ADR-005 (skills 34 → 27): ID antiguo o inexistente → ID vigente.
     * Se aplica a roles.assigned_skills_json, role_skills, tasks.skills_json, el setting available_skills_pool y a data/team.json al importarlo.
     * taste-skill ya no se remapea: es la skill completa de github.com/leonxlnx/taste-skill (MIT) y la usan los roles de diseño.
     */
    public const SKILL_ID_MAP = [
        'impeccable'                => 'ui-polish',
        'hallmark'                  => 'ui-polish',
        'ui-ux-pro-max'             => 'ui-polish',
        'antislop-ui'               => 'ui-polish',
        'antislop-layoutmobile'     => 'responsive-design',
        'antislop-code'             => 'clean-code',
        'graphify'                  => 'dependency-mapping',
        'wcag-a11y-audit'           => 'accessibility-wcag',
        'a11y-screen-reader'        => 'accessibility-wcag',
        'database-design-acid'      => 'database-optimization',
        'backend-dev-guidelines'    => 'api-design-patterns',
        'rest-api-design'           => 'api-design-patterns',
        'security-owasp'            => 'security-hardening',
        'system-architecture-clean' => 'codebase-design',
        'privacy-gdpr-latam'        => 'legal-frameworks',
        'consumer-protection'       => 'terms-and-disclaimers',
        'authentication-patterns'   => 'security-hardening',
    ];

    private static ?PDO $pdo = null;
    private static ?string $dbPath = null;
    private static int $txDepth = 0;

    public static function init(?string $customPath = null): PDO
    {
        if (self::$pdo !== null) {
            return self::$pdo;
        }

        $root = dirname(__DIR__);
        self::$dbPath = $customPath ?? self::configuredPath($root);

        $dir = dirname(self::$dbPath);
        if (!is_dir($dir)) {
            mkdir($dir, 0750, true);
        }

        try {
            self::$pdo = new PDO('sqlite:' . self::$dbPath, null, null, [
                PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES   => false,
            ]);

            // Optimización y concurrencia para SQLite
            self::$pdo->exec('PRAGMA journal_mode = WAL;');
            self::$pdo->exec('PRAGMA synchronous = NORMAL;');
            self::$pdo->exec('PRAGMA busy_timeout = 15000;');
            self::$pdo->exec('PRAGMA foreign_keys = ON;');

            self::ensureSchema();

            return self::$pdo;
        } catch (PDOException $e) {
            throw new RuntimeException('Error de conexión SQLite: ' . $e->getMessage(), (int)$e->getCode(), $e);
        }
    }

    /** Ruta de la base: AGILEFORGE_DB_PATH (relativa a la raíz de la app o absoluta) o data/agileforge.sqlite. */
    private static function configuredPath(string $root): string
    {
        // La variable del proceso manda sobre el .env (útil para pruebas: AGILEFORGE_DB_PATH=/tmp/x.sqlite php bin/migrate.php)
        $val = (string)(getenv('AGILEFORGE_DB_PATH') ?: '');
        if ($val === '') {
            $val = class_exists(Bootstrap::class, false) ? Bootstrap::env('AGILEFORGE_DB_PATH') : (string)($_ENV['AGILEFORGE_DB_PATH'] ?? '');
        }
        $val = trim($val);
        if ($val === '' || str_contains($val, "\0")) {
            return $root . '/data/agileforge.sqlite';
        }
        $isAbs = str_starts_with($val, '/') || str_starts_with($val, '\\') || (bool)preg_match('#^[A-Za-z]:[\\\\/]#', $val);
        return $isAbs ? $val : $root . '/' . $val;
    }

    public static function getPdo(): PDO
    {
        if (self::$pdo === null) {
            return self::init();
        }
        return self::$pdo;
    }

    public static function getDbPath(): string
    {
        return self::$dbPath ?? (dirname(__DIR__) . '/data/agileforge.sqlite');
    }

    /**
     * Ejecuta una acción dentro de una transacción atómica segura.
     * Usa BEGIN IMMEDIATE para prevenir bloqueos de concurrencia entre múltiples agentes.
     */
    public static function transaction(callable $callback)
    {
        $pdo = self::getPdo();
        if (self::$txDepth > 0 || $pdo->inTransaction()) {
            return $callback($pdo);
        }

        // BEGIN IMMEDIATE toma el bloqueo de escritura al inicio: evita "database is locked"
        // cuando otra petición escribe entre la lectura y la escritura de esta transacción.
        $pdo->exec('BEGIN IMMEDIATE');
        self::$txDepth++;
        try {
            $result = $callback($pdo);
            $pdo->exec('COMMIT');
            self::$txDepth--;
            return $result;
        } catch (\Throwable $e) {
            self::$txDepth--;
            try {
                $pdo->exec('ROLLBACK');
            } catch (\Throwable $rollbackError) {
                error_log('AgileForge ROLLBACK falló: ' . $rollbackError->getMessage());
            }
            throw $e;
        }
    }

    public static function ensureSchema(): void
    {
        $pdo = self::$pdo;
        if (!$pdo) {
            return;
        }

        // B-05: el DDL, las columnas aditivas y la siembra de packs solo se repiten si cambió el código o los packs
        $sig = self::bootstrapSignature();
        if (self::storedSetting($pdo, 'schema_bootstrap_sig') === $sig) {
            self::backfillSprintEnds($pdo);
            self::repairBoardData($pdo);
            self::runDataMigrations($pdo);
            return;
        }

        $sql = <<<SQL
        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            path TEXT NOT NULL,
            active INTEGER NOT NULL DEFAULT 1,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS sprints (
            id TEXT PRIMARY KEY,
            project_id TEXT DEFAULT 'default',
            number INTEGER NOT NULL DEFAULT 1,
            name TEXT NOT NULL,
            goal TEXT,
            days_remaining INTEGER DEFAULT 0,
            velocity_points INTEGER DEFAULT 0,
            status TEXT DEFAULT 'active',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS roles (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            alias TEXT,
            avatar TEXT,
            ai_provider TEXT DEFAULT 'anthropic',
            ai_model TEXT,
            description TEXT,
            specialty TEXT,
            assigned_skills_json TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS skills (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            level TEXT,
            category TEXT,
            description TEXT,
            tags_json TEXT,
            is_custom INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS role_skills (
            role_id TEXT NOT NULL,
            skill_id TEXT NOT NULL,
            PRIMARY KEY (role_id, skill_id)
        );

        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            project_id TEXT DEFAULT 'default',
            title TEXT NOT NULL,
            story_points INTEGER DEFAULT 1,
            assigned_to TEXT NOT NULL,
            ai_provider TEXT,
            ai_model TEXT,
            priority TEXT DEFAULT 'media',
            status TEXT NOT NULL DEFAULT 'backlog',
            user_story TEXT,
            dod TEXT,
            description TEXT,
            skills_json TEXT,
            prompt_template TEXT,
            locked_by TEXT,
            locked_at DATETIME,
            review_evidence_json TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS task_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id TEXT NOT NULL,
            role_key TEXT,
            client TEXT DEFAULT 'web',
            event_type TEXT NOT NULL,
            payload_json TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS comments (
            id TEXT PRIMARY KEY,
            task_id TEXT NOT NULL,
            author_role TEXT NOT NULL,
            author_name TEXT,
            avatar TEXT,
            content TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS meetings (
            id TEXT PRIMARY KEY,
            project_id TEXT DEFAULT 'default',
            title TEXT NOT NULL,
            type TEXT NOT NULL,
            topic TEXT,
            participants_json TEXT,
            summary TEXT,
            resolution TEXT,
            action_items_json TEXT,
            converted INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS meeting_turns (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            meeting_id TEXT NOT NULL,
            turn_index INTEGER NOT NULL,
            role_id TEXT NOT NULL,
            name TEXT,
            alias TEXT,
            avatar TEXT,
            ai_model TEXT,
            statement TEXT,
            timestamp TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS decisions (
            id TEXT PRIMARY KEY,
            project_id TEXT DEFAULT 'default',
            code TEXT,
            title TEXT NOT NULL,
            context TEXT,
            decision TEXT,
            consequences TEXT,
            status TEXT DEFAULT 'accepted',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS chat_messages (
            id TEXT PRIMARY KEY,
            sender_role TEXT NOT NULL,
            sender_name TEXT,
            avatar TEXT,
            timestamp TEXT,
            text TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS ai_token_usage (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            agent_role TEXT NOT NULL,
            task_id TEXT,
            sprint_id TEXT DEFAULT 'default',
            provider TEXT NOT NULL,
            model TEXT NOT NULL,
            input_tokens INTEGER DEFAULT 0,
            output_tokens INTEGER DEFAULT 0,
            total_tokens INTEGER DEFAULT 0,
            estimated_cost_usd REAL DEFAULT 0.0,
            context_source TEXT DEFAULT 'chat',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS agent_memories (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL DEFAULT 'default',
            role_id TEXT NOT NULL,
            node_type TEXT NOT NULL DEFAULT 'progress',
            title TEXT NOT NULL,
            content_text TEXT NOT NULL,
            importance_score INTEGER NOT NULL DEFAULT 5,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_agent_memories_lookup 
        ON agent_memories(project_id, role_id, is_active, importance_score);

        CREATE INDEX IF NOT EXISTS idx_tasks_project_status
        ON tasks(project_id, status);

        CREATE INDEX IF NOT EXISTS idx_comments_task
        ON comments(task_id);

        CREATE INDEX IF NOT EXISTS idx_token_usage_sprint_role
        ON ai_token_usage(sprint_id, agent_role);

        CREATE INDEX IF NOT EXISTS idx_meetings_project
        ON meetings(project_id);

        CREATE INDEX IF NOT EXISTS idx_decisions_project
        ON decisions(project_id);

        -- AUD-B-10: claves de JOIN/WHERE/ORDER BY que hacían SCAN completo
        CREATE INDEX IF NOT EXISTS idx_meeting_turns_meeting
        ON meeting_turns(meeting_id, turn_index);

        CREATE INDEX IF NOT EXISTS idx_task_events_task
        ON task_events(task_id, created_at);

        CREATE INDEX IF NOT EXISTS idx_task_events_created
        ON task_events(created_at);

        CREATE INDEX IF NOT EXISTS idx_token_usage_task
        ON ai_token_usage(task_id);

        CREATE TABLE IF NOT EXISTS file_leases (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            project_id TEXT NOT NULL DEFAULT 'default',
            task_id TEXT NOT NULL,
            role_key TEXT NOT NULL,
            file_path TEXT NOT NULL,
            branch TEXT,
            worktree_path TEXT,
            expires_at DATETIME NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(project_id, file_path)
        );

        CREATE INDEX IF NOT EXISTS idx_file_leases_task
        ON file_leases(task_id);

        CREATE INDEX IF NOT EXISTS idx_file_leases_expires
        ON file_leases(expires_at);

        -- Identidad de agentes: hash de la clave con que se registró cada agent_id (primer uso)
        CREATE TABLE IF NOT EXISTS agent_keys (
            agent_id TEXT PRIMARY KEY,
            key_hash TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
SQL;

        $pdo->exec($sql);

        // Migraciones aditivas: columnas nuevas en tablas existentes
        self::addColumnIfMissing($pdo, 'chat_messages', 'ai_model', 'TEXT');
        self::addColumnIfMissing($pdo, 'chat_messages', 'ai_provider', 'TEXT');
        self::addColumnIfMissing($pdo, 'chat_messages', 'meta_json', 'TEXT');
        // H7: una reunión cerrada (close_meeting / conclude) no admite más turnos
        self::addColumnIfMissing($pdo, 'meetings', 'closed_at', 'DATETIME');
        // Fecha de cierre del sprint (UTC): los días restantes se calculan con el calendario en vez de quedar fijos
        self::addColumnIfMissing($pdo, 'sprints', 'ends_at', 'DATETIME');
        // Presupuesto de costos por sprint (USD)
        self::addColumnIfMissing($pdo, 'sprints', 'budget_usd', 'REAL DEFAULT 0.0');
        // Coordinación multi-agente: dependencias entre historias, handoffs estructurados, plan gate y metadatos git/worktree
        self::addColumnIfMissing($pdo, 'tasks', 'depends_on_json', 'TEXT');
        self::addColumnIfMissing($pdo, 'tasks', 'handoff_json', 'TEXT');
        self::addColumnIfMissing($pdo, 'tasks', 'git_meta_json', 'TEXT');
        self::addColumnIfMissing($pdo, 'tasks', 'plan_json', 'TEXT');
        // Directores simultáneos: el lock guarda también qué agente concreto lo tiene, no solo su rol.
        self::addColumnIfMissing($pdo, 'tasks', 'locked_agent', 'TEXT');
        self::addColumnIfMissing($pdo, 'file_leases', 'agent_id', 'TEXT');
        // Innovaciones 3.1: presupuesto de coste por historia, complejidad 1-10 y spec por historia
        self::addColumnIfMissing($pdo, 'tasks', 'budget_usd', 'REAL DEFAULT 0.0');
        self::addColumnIfMissing($pdo, 'tasks', 'complexity', 'INTEGER');
        self::addColumnIfMissing($pdo, 'tasks', 'spec_json', 'TEXT');
        // El evento guarda su proyecto: así el stream sigue entregándolo aunque la historia ya se haya borrado
        self::addColumnIfMissing($pdo, 'task_events', 'project_id', 'TEXT');
        // Importaciones de PRD idempotentes: un reintento con la misma batch_key devuelve el lote ya creado
        $pdo->exec("CREATE TABLE IF NOT EXISTS prd_batches (
            batch_key TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            created_json TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        // Trazas OpenTelemetry GenAI por historia (spans de llamadas a herramientas MCP)
        $pdo->exec("CREATE TABLE IF NOT EXISTS agent_spans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id TEXT,
            trace_id TEXT NOT NULL,
            span_id TEXT NOT NULL,
            parent_span_id TEXT,
            name TEXT NOT NULL,
            role_key TEXT,
            agent_id TEXT,
            status TEXT NOT NULL DEFAULT 'ok',
            start_ns TEXT NOT NULL,
            end_ns TEXT NOT NULL,
            attributes_json TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        $pdo->exec("CREATE INDEX IF NOT EXISTS idx_agent_spans_task ON agent_spans(task_id, id)");
        // El proyecto se guarda con el span (el de la historia, no el que declare el agente) para que la traza
        // nunca se lea desde otro proyecto. (trace_id, span_id) es único: el span raíz invoke_agent se reenvía
        // con su fin actualizado y se sobrescribe en lugar de duplicarse.
        self::addColumnIfMissing($pdo, 'agent_spans', 'project_id', 'TEXT');
        if (!$pdo->query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'ux_agent_spans_span'")->fetchColumn()) {
            $pdo->exec("DELETE FROM agent_spans WHERE id NOT IN (SELECT MIN(id) FROM agent_spans GROUP BY trace_id, span_id)");
            $pdo->exec("CREATE UNIQUE INDEX ux_agent_spans_span ON agent_spans(trace_id, span_id)");
        }
        // Spans de historias que ya no existen (borradas antes de que el borrado limpiara sus spans).
        $pdo->exec("DELETE FROM agent_spans WHERE task_id IS NULL OR task_id NOT IN (SELECT id FROM tasks)");
        self::backfillSprintEnds($pdo);
        self::repairBoardData($pdo);
        self::seedPackRoles($pdo);

        self::runDataMigrations($pdo);

        try {
            $pdo->prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('schema_bootstrap_sig', ?, CURRENT_TIMESTAMP)
                           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP")
                ->execute([json_encode($sig)]);
        } catch (\Throwable $e) {
            error_log('AgileForge firma de esquema: ' . $e->getMessage());
        }
    }

    /** Firma de lo que define el esquema y la siembra: este archivo y los .md de los packs (nombre, tamaño y fecha). */
    private static function bootstrapSignature(): string
    {
        $files = [__FILE__];
        foreach (glob(dirname(__DIR__) . '/plugin/agileforge/packs/*/*.md') ?: [] as $f) {
            $files[] = $f;
        }
        $sig = [];
        foreach ($files as $f) {
            $st = stat($f);
            $sig[] = $f . '|' . ($st === false ? 0 : $st['size'] . '|' . $st['mtime']);
        }
        sort($sig);
        return md5(self::SCHEMA_TARGET . "\n" . implode("\n", $sig));
    }

    /** Valor de settings o null si la tabla aún no existe (base nueva). */
    private static function storedSetting(PDO $pdo, string $key): ?string
    {
        try {
            $q = $pdo->prepare('SELECT value_json FROM settings WHERE key = ?');
            $q->execute([$key]);
            $raw = $q->fetchColumn();
        } catch (\PDOException $e) {
            return null;
        }
        return $raw === false ? null : json_decode((string)$raw, true);
    }

    /** Versión objetivo del esquema de datos (settings.schema_version). */
    private const SCHEMA_TARGET = 5;

    /**
     * Migraciones de datos versionadas (se ejecutan una sola vez por versión).
     * Antes de aplicarlas sobre una base con datos se guarda una copia en data/backup/ (H7).
     */
    private static function runDataMigrations(PDO $pdo): void
    {
        self::syncModelCatalog($pdo);

        $target = self::SCHEMA_TARGET;
        if (self::currentSchemaVersion($pdo) < $target) {
            // Un solo proceso migra y hace la copia: los demás esperan y vuelven a leer la versión (sin copias duplicadas)
            $lock = fopen(sys_get_temp_dir() . '/agileforge_migrate_' . md5((string)self::$dbPath) . '.lock', 'c');
            if ($lock === false) {
                error_log('AgileForge: sin bloqueo de migración; se migra sin exclusión');
            } else {
                flock($lock, LOCK_EX);
            }
            try {
                $version = self::currentSchemaVersion($pdo);
                if ($version < $target) {
                    self::backupBeforeMigration($pdo, $target);
                    self::applyDataMigrations($pdo, $version, $target);
                }
            } finally {
                if ($lock !== false) {
                    flock($lock, LOCK_UN);
                    fclose($lock);
                }
            }
        }

        // H3: la tabla skills sigue a los SKILL.md (alta de nuevas, baja de eliminadas); solo trabaja si cambió la carpeta
        try {
            self::syncSkillCatalog($pdo, false);
        } catch (\Throwable $e) {
            error_log('AgileForge sincronización de skills: ' . $e->getMessage());
        }
    }

    private static function currentSchemaVersion(PDO $pdo): int
    {
        $row = $pdo->query("SELECT value_json FROM settings WHERE key = 'schema_version'")->fetch();
        return $row ? (int)json_decode($row['value_json'], true) : 1;
    }

    private static function applyDataMigrations(PDO $pdo, int $version, int $target): void
    {
        $pdo->exec('BEGIN IMMEDIATE');
        self::$txDepth++; // PDO no detecta un BEGIN lanzado con exec(): se lleva la cuenta aquí
        try {
            if ($version < 2) {
                self::seedDirectorRole($pdo);
                self::cleanAiEngineSetting($pdo);
                self::repairChatOrder($pdo);
            }
            // v3: catálogo de modelos actualizado (Claude 5.5, Gemini 3): reasigna modelos retirados
            self::normalizeRoleEngines($pdo);
            if ($version < 4) {
                // v4 (ADR-005): skills 34 → 27 (reasigna IDs) y modelo del motor global con el catálogo vigente
                self::remapSkillIds($pdo);
                self::normalizeGlobalEngine($pdo);
            }
            if ($version < 5) {
                // v5: las reuniones que ya tenían resumen o resolución cuentan como cerradas
                $pdo->exec("UPDATE meetings SET closed_at = COALESCE(updated_at, CURRENT_TIMESTAMP)
                            WHERE closed_at IS NULL AND (COALESCE(summary, '') != '' OR COALESCE(resolution, '') != '')");
                // v5 (H3): skills sincronizadas con los SKILL.md y sin IDs eliminados en roles/pool
                self::syncSkillCatalog($pdo, true);
            }
            $pdo->prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('schema_version', ?, CURRENT_TIMESTAMP)
                           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP")->execute([(string)$target]);
            $pdo->exec('COMMIT');
        } catch (\Throwable $e) {
            try {
                $pdo->exec('ROLLBACK');
            } catch (\Throwable $rollbackError) {
                error_log('AgileForge ROLLBACK falló: ' . $rollbackError->getMessage());
            }
            error_log('AgileForge migración v' . $target . ': ' . $e->getMessage());
        } finally {
            self::$txDepth--;
        }
    }

    /**
     * Copia de seguridad previa a una migración de datos: <carpeta de la base>/backup/agileforge-YYYYmmdd-HHMMSS-pre-v<N>.sqlite.
     * Solo si la base ya tiene datos (roles, historias o reuniones). VACUUM INTO genera una copia consistente aunque haya WAL.
     * Devuelve la ruta de la copia o null si no hizo falta o no se pudo (nunca bloquea la migración).
     */
    private static function backupBeforeMigration(PDO $pdo, int $target): ?string
    {
        try {
            $has = 0;
            foreach (['roles', 'tasks', 'meetings', 'decisions'] as $t) {
                $has += (int)$pdo->query("SELECT COUNT(*) FROM {$t}")->fetchColumn();
            }
            if ($has === 0) {
                return null;
            }
            $dir = dirname((string)self::$dbPath) . '/backup';
            if (!is_dir($dir) && !mkdir($dir, 0750, true) && !is_dir($dir)) {
                return null;
            }
            // Una sola copia por versión de destino: si la migración falla y se reintenta, no se llena la carpeta de copias
            if (glob($dir . '/agileforge-*-pre-v' . $target . '*.sqlite')) {
                return null;
            }
            $dest = $dir . '/agileforge-' . date('Ymd-His') . '-pre-v' . $target . '.sqlite';
            $n = 1;
            while (file_exists($dest)) {
                $dest = $dir . '/agileforge-' . date('Ymd-His') . '-pre-v' . $target . '-' . (++$n) . '.sqlite';
            }
            $pdo->exec('VACUUM INTO ' . $pdo->quote($dest));
            if (PHP_OS_FAMILY !== 'Windows' && !chmod($dest, 0600)) {
                error_log('AgileForge: no se pudo aplicar 0600 a la copia ' . $dest);
            }
            error_log('AgileForge: copia previa a la migración en ' . $dest);
            return $dest;
        } catch (\Throwable $e) {
            error_log('AgileForge copia previa a la migración: ' . $e->getMessage());
            return null;
        }
    }

    /**
     * Una migración anterior reinsertó mensajes antiguos con fecha nueva y desordenó el chat.
     * Recupera la fecha real desde el ID (MSG-<epoch> o MSG-<epoch ms>-…).
     */
    private static function repairChatOrder(PDO $pdo): void
    {
        $rows = $pdo->query("SELECT rowid AS rid, id, created_at FROM chat_messages")->fetchAll();
        $upd = $pdo->prepare("UPDATE chat_messages SET created_at = ? WHERE rowid = ?");
        $min = null;
        foreach ($rows as $r) {
            $ts = null;
            if (preg_match('/^MSG-(\d{13})-/', $r['id'], $m)) {
                $ts = intdiv((int)$m[1], 1000);
            } elseif (preg_match('/^MSG-(\d{10})$/', $r['id'], $m)) {
                $ts = (int)$m[1];
            }
            if ($ts !== null) {
                $date = gmdate('Y-m-d H:i:s', $ts);
                $min = $min === null ? $ts : min($min, $ts);
                if ($date !== $r['created_at']) {
                    $upd->execute([$date, $r['rid']]);
                }
            }
        }
        // Mensajes de ejemplo sin fecha en el ID (MSG-001…): antes que todo lo demás
        if ($min !== null) {
            foreach ($rows as $r) {
                if (preg_match('/^MSG-(\d{1,3})$/', $r['id'], $m)) {
                    $upd->execute([gmdate('Y-m-d H:i:s', $min - 3600 + (int)$m[1] * 60), $r['rid']]);
                }
            }
        }
    }

    /**
     * Sprints sin ends_at (creados antes de la columna o importados): cierre = creación + días planificados.
     * Solo escribe si hay alguno pendiente (una lectura barata en el caso normal).
     */
    private static function backfillSprintEnds(PDO $pdo): void
    {
        try {
            $pending = $pdo->query("SELECT 1 FROM sprints WHERE ends_at IS NULL LIMIT 1")->fetchColumn();
            if ($pending) {
                $pdo->exec("UPDATE sprints SET ends_at = datetime(COALESCE(created_at, CURRENT_TIMESTAMP), '+' || MAX(0, COALESCE(days_remaining, 0)) || ' days')
                            WHERE ends_at IS NULL");
            }
        } catch (\Throwable $e) {
            error_log('AgileForge ends_at de sprints: ' . $e->getMessage());
        }
    }

    /** IDs de rol antiguos (datos importados de versiones previas) → rol vigente. */
    private const LEGACY_ROLE_IDS = [
        'qa_security'      => 'qa_security_guard',
        'frontend'         => 'frontend_master',
        'backend'          => 'backend_architect',
        'legal_compliance' => 'legal_counsel',
        'chief_architect'  => 'lead_architect',
    ];

    /**
     * Reparaciones idempotentes del tablero (solo escriben si encuentran algo que arreglar):
     *  - ADR-004: una historia completada no conserva el lock (había completadas con 🔒 de importaciones antiguas).
     *  - Historias asignadas a IDs de rol que ya no existen (se veían como «🤖 Agente»): se pasan al rol vigente.
     *  - Prioridades antiguas en inglés (critical/high/medium/low) se pasan a las vigentes en español:
     *    el tablero las mostraba en inglés, con el color equivocado, y el filtro de prioridad no las encontraba.
     */
    private static function repairBoardData(PDO $pdo): void
    {
        try {
            if ($pdo->query("SELECT 1 FROM tasks WHERE status = 'completada' AND COALESCE(locked_by, '') != '' LIMIT 1")->fetchColumn()) {
                $pdo->exec("UPDATE tasks SET locked_by = NULL, locked_at = NULL WHERE status = 'completada' AND COALESCE(locked_by, '') != ''");
            }
            if ($pdo->query("SELECT 1 FROM tasks WHERE priority IN ('critical','high','medium','low') LIMIT 1")->fetchColumn()) {
                $pdo->exec("UPDATE tasks SET priority = CASE priority WHEN 'critical' THEN 'critica' WHEN 'high' THEN 'alta'
                                WHEN 'medium' THEN 'media' ELSE 'baja' END
                            WHERE priority IN ('critical','high','medium','low')");
            }
            $legacy = array_keys(self::LEGACY_ROLE_IDS);
            $in = implode(',', array_fill(0, count($legacy), '?'));
            $q = $pdo->prepare("SELECT 1 FROM tasks WHERE assigned_to IN ({$in}) OR locked_by IN ({$in}) LIMIT 1");
            $q->execute(array_merge($legacy, $legacy));
            if ($q->fetchColumn()) {
                $exists = $pdo->prepare("SELECT 1 FROM roles WHERE id = ?");
                foreach (self::LEGACY_ROLE_IDS as $old => $new) {
                    $exists->execute([$new]);
                    if (!$exists->fetchColumn()) {
                        continue;
                    }
                    $pdo->prepare("UPDATE tasks SET assigned_to = ? WHERE assigned_to = ?")->execute([$new, $old]);
                    $pdo->prepare("UPDATE tasks SET locked_by = ? WHERE locked_by = ?")->execute([$new, $old]);
                }
            }
        } catch (\Throwable $e) {
            error_log('AgileForge reparación del tablero: ' . $e->getMessage());
        }
    }

    private static function addColumnIfMissing(PDO $pdo, string $table, string $column, string $type): void
    {
        $cols = $pdo->query("PRAGMA table_info({$table})")->fetchAll();
        foreach ($cols as $c) {
            if (($c['name'] ?? '') === $column) {
                return;
            }
        }
        $pdo->exec("ALTER TABLE {$table} ADD COLUMN {$column} {$type}");
    }
}
