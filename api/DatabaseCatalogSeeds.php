<?php
/**
 * AgileForge - Sincronización de catálogos (skills, modelos) y siembra de roles
 * Trait extraído de Database.php (B-13).
 */

declare(strict_types=1);

namespace AgileForge;

use PDO;
use PDOException;
use RuntimeException;

trait DatabaseCatalogSeeds
{
    /**
     * H3: sincroniza la tabla skills con plugin/agileforge/skills/*\/SKILL.md (única fuente de verdad).
     * - Alta/actualización de cada skill de los archivos.
     * - Baja de las filas que ya no tienen archivo (salvo las personalizadas creadas desde la interfaz).
     * - Aplica el mapa ADR-005 y quita de roles / role_skills / pool los IDs que no existen en el catálogo.
     * Idempotente. Si no hay ningún SKILL.md no toca nada. Con $force=false se salta si la carpeta no cambió (hash de nombres, tamaños y fechas).
     */
    public static function syncSkillCatalog(PDO $pdo, bool $force = true): void
    {
        $files = glob(dirname(__DIR__) . '/plugin/agileforge/skills/*/SKILL.md') ?: [];
        if (!$files) {
            return;
        }
        $sig = [];
        foreach ($files as $f) {
            $sig[] = basename(dirname($f)) . '|' . (int)filesize($f) . '|' . (int)filemtime($f);
        }
        sort($sig);
        $hash = md5(implode("\n", $sig));
        $row = $pdo->query("SELECT value_json FROM settings WHERE key = 'skills_catalog_hash'")->fetch();
        if (!$force && $row && json_decode($row['value_json'], true) === $hash) {
            return;
        }

        $catalog = Repository::skillsFromFiles();
        if (!$catalog) {
            return;
        }
        $own = self::$txDepth === 0 && !$pdo->inTransaction();
        if ($own) {
            $pdo->exec('BEGIN IMMEDIATE');
        }
        try {
            $up = $pdo->prepare(
                "INSERT INTO skills (id, name, level, category, description, tags_json, is_custom) VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(id) DO UPDATE SET name = excluded.name, level = excluded.level, category = excluded.category,
                    description = excluded.description, tags_json = excluded.tags_json, is_custom = excluded.is_custom"
            );
            $ids = [];
            foreach ($catalog as $sk) {
                $ids[] = (string)$sk['id'];
                $up->execute([$sk['id'], $sk['name'], $sk['level'], $sk['category'], $sk['desc'],
                    json_encode($sk['tags'], JSON_UNESCAPED_UNICODE), !empty($sk['is_custom']) ? 1 : 0]);
            }

            // Bajas: filas sin archivo (las personalizadas de la interfaz, is_custom = 1, se conservan salvo que sean un ID del mapa ADR-005)
            $del = $pdo->prepare("DELETE FROM skills WHERE id = ?");
            foreach ($pdo->query("SELECT id, is_custom FROM skills")->fetchAll() as $r) {
                if (in_array($r['id'], $ids, true)) {
                    continue;
                }
                if (empty($r['is_custom']) || isset(self::SKILL_ID_MAP[$r['id']])) {
                    $del->execute([$r['id']]);
                }
            }

            // IDs eliminados en roles, role_skills y pool: mapa ADR-005 y, después, fuera los que no existen
            self::remapSkillIds($pdo);
            $valid = $pdo->query("SELECT id FROM skills")->fetchAll(PDO::FETCH_COLUMN) ?: [];
            $validSet = array_flip(array_map('strval', $valid));
            $updRole = $pdo->prepare("UPDATE roles SET assigned_skills_json = ? WHERE id = ?");
            foreach ($pdo->query("SELECT id, assigned_skills_json FROM roles")->fetchAll() as $r) {
                $list = json_decode((string)($r['assigned_skills_json'] ?? ''), true);
                if (!is_array($list)) {
                    continue;
                }
                $clean = array_values(array_filter($list, fn($x) => is_string($x) && isset($validSet[$x])));
                if ($clean !== $list) {
                    $updRole->execute([json_encode($clean, JSON_UNESCAPED_UNICODE), $r['id']]);
                }
            }
            foreach ($pdo->query("SELECT role_id, skill_id FROM role_skills")->fetchAll() as $r) {
                if (!isset($validSet[$r['skill_id']])) {
                    $pdo->prepare("DELETE FROM role_skills WHERE role_id = ? AND skill_id = ?")->execute([$r['role_id'], $r['skill_id']]);
                }
            }
            $pool = $pdo->query("SELECT value_json FROM settings WHERE key = 'available_skills_pool'")->fetch();
            if ($pool) {
                $list = json_decode((string)$pool['value_json'], true);
                if (is_array($list)) {
                    $clean = array_values(array_filter($list, fn($x) => is_string($x) ? isset($validSet[$x]) : (is_array($x) && isset($validSet[(string)($x['id'] ?? '')]))));
                    if ($clean !== $list) {
                        $pdo->prepare("UPDATE settings SET value_json = ?, updated_at = CURRENT_TIMESTAMP WHERE key = 'available_skills_pool'")
                            ->execute([json_encode($clean, JSON_UNESCAPED_UNICODE)]);
                    }
                }
            }

            $pdo->prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('skills_catalog_hash', ?, CURRENT_TIMESTAMP)
                           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP")
                ->execute([json_encode($hash)]);
            if ($own) {
                $pdo->exec('COMMIT');
            }
        } catch (\Throwable $e) {
            if ($own) {
                try {
                    $pdo->exec('ROLLBACK');
                } catch (\Throwable $rollbackError) {
                    error_log('AgileForge ROLLBACK falló: ' . $rollbackError->getMessage());
                }
            }
            throw $e;
        }
    }

    /**
     * Si cambió config/models.json (modelos retirados o nuevos), reasigna a cada rol un modelo vigente.
     */
    private static function syncModelCatalog(PDO $pdo): void
    {
        $file = dirname(__DIR__) . '/config/models.json';
        if (!is_file($file)) {
            return;
        }
        $hash = md5_file($file) ?: '';
        $row = $pdo->query("SELECT value_json FROM settings WHERE key = 'models_catalog_hash'")->fetch();
        if ($row && json_decode($row['value_json'], true) === $hash) {
            return;
        }
        try {
            self::normalizeRoleEngines($pdo);
            self::normalizeGlobalEngine($pdo);
            $pdo->prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('models_catalog_hash', ?, CURRENT_TIMESTAMP)
                           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP")
                ->execute([json_encode($hash)]);
        } catch (\Throwable $e) {
            error_log('AgileForge catálogo de modelos: ' . $e->getMessage());
        }
    }

    /** El Director General: jefe máximo del equipo, recibe instrucciones y decide. */
    public static function seedDirectorRole(PDO $pdo): void
    {
        $stmt = $pdo->prepare(
            "INSERT OR IGNORE INTO roles (id, name, alias, avatar, ai_provider, ai_model, description, specialty, assigned_skills_json)
             VALUES ('director', ?, 'The Chief', '👑', ?, ?, ?, ?, ?)"
        );
        $skills = ['director-toma-decisiones', 'director-gestion-equipo', 'director-priorizacion-valor', 'agile-project-manager', 'context-sentinel'];
        $name = 'Director General (Jefe Máximo)';
        $description = 'Recibe tus instrucciones, decide prioridades, delega en los agentes especialistas, registra las decisiones y te rinde cuentas.';
        $specialty = 'Dirección estratégica, toma de decisiones, priorización por valor, delegación y control del equipo de agentes';
        $aiProvider = 'google';
        $aiModel = 'gemini-4-argon';
        // RFC-001: los datos salen del pack core (plugin/agileforge/packs/core/director.md) si está disponible
        try {
            require_once __DIR__ . '/services/RoleRegistry.php';
            [$def] = \AgileForge\Services\RoleRegistry::parseFile(\AgileForge\Services\RoleRegistry::corePackDir() . '/director.md');
            $name = is_string($def['name'] ?? null) && $def['name'] !== '' ? $def['name'] : $name;
            $description = is_string($def['description'] ?? null) ? $def['description'] : $description;
            $specialty = is_string($def['specialty'] ?? null) ? $def['specialty'] : $specialty;
            $skills = is_array($def['skills'] ?? null) && $def['skills'] ? array_values($def['skills']) : $skills;
            if (is_string($def['model'] ?? null) && trim($def['model']) !== '' && $def['model'] !== 'inherit') {
                $rawModel = trim($def['model']);
                $aliasMap = [
                    'argon'    => 'gemini-4-argon',
                    'hydrogen' => 'gemini-4-hydrogen',
                    'flash'    => 'gemini-3.8-flash',
                    'opus'     => 'claude-opus-5-5',
                    'sonnet'   => 'claude-sonnet-5-5',
                    'haiku'    => 'claude-haiku-5-5',
                    'fable'    => 'claude-fable-5-2',
                ];
                $aiModel = $aliasMap[$rawModel] ?? $rawModel;
                $aiProvider = str_starts_with($aiModel, 'claude-') ? 'anthropic' : 'google';
            }
        } catch (\Throwable $e) {
            // sin pack: valores de siempre
        }
        $stmt->execute([$name, $aiProvider, $aiModel, $description, $specialty, json_encode($skills, JSON_UNESCAPED_UNICODE)]);
        $rs = $pdo->prepare("INSERT OR IGNORE INTO role_skills (role_id, skill_id) VALUES ('director', ?)");
        foreach ($skills as $sk) {
            $rs->execute([$sk]);
        }
        self::seedPackRoles($pdo);
    }

    /** Siembra en la tabla roles los especialistas de los packs distintos de core (plugin/agileforge/packs/<pack>/*.md). */
    public static function seedPackRoles(PDO $pdo): void
    {
        try {
            require_once __DIR__ . '/services/RoleRegistry.php';
            $files = [];
            foreach (array_diff(\AgileForge\Services\RoleRegistry::PACKS, ['core']) as $pack) {
                array_push($files, ...(glob(\AgileForge\Services\RoleRegistry::packDir($pack) . '/*.md') ?: []));
            }
            $aliasMap = [
                'argon'    => 'gemini-4-argon',
                'hydrogen' => 'gemini-4-hydrogen',
                'flash'    => 'gemini-3.8-flash',
                'opus'     => 'claude-opus-5-5',
                'sonnet'   => 'claude-sonnet-5-5',
                'haiku'    => 'claude-haiku-5-5',
                'fable'    => 'claude-fable-5-2',
            ];
            $insRole = $pdo->prepare(
                "INSERT OR IGNORE INTO roles (id, name, alias, avatar, ai_provider, ai_model, description, specialty, assigned_skills_json)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
            );
            $insSkill = $pdo->prepare("INSERT OR IGNORE INTO role_skills (role_id, skill_id) VALUES (?, ?)");
            foreach ($files as $file) {
                [$def] = \AgileForge\Services\RoleRegistry::parseFile($file);
                $id = trim((string)($def['id'] ?? ''));
                if ($id === '') {
                    continue;
                }
                $rName = trim((string)($def['name'] ?? $id));
                $rAlias = trim((string)($def['alias'] ?? $rName));
                $rAvatar = trim((string)($def['avatar'] ?? '🤖'));
                $rDesc = trim((string)($def['description'] ?? ''));
                $rSpec = trim((string)($def['specialty'] ?? $rDesc));
                $rSkills = is_array($def['skills'] ?? null) ? array_values(array_map('strval', $def['skills'])) : [];
                $rawModel = trim((string)($def['model'] ?? 'gemini-4-hydrogen'));
                $rModel = $aliasMap[$rawModel] ?? ($rawModel !== '' && $rawModel !== 'inherit' ? $rawModel : 'gemini-4-hydrogen');
                $rProv = str_starts_with($rModel, 'claude-') ? 'anthropic' : 'google';
                $insRole->execute([
                    $id,
                    $rName,
                    $rAlias,
                    $rAvatar,
                    $rProv,
                    $rModel,
                    $rDesc,
                    $rSpec,
                    json_encode($rSkills, JSON_UNESCAPED_UNICODE)
                ]);
                foreach ($rSkills as $sk) {
                    $insSkill->execute([$id, $sk]);
                }
            }
        } catch (\Throwable $e) {
            error_log('AgileForge seedPackRoles: ' . $e->getMessage());
        }
    }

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

    /** Reasigna IDs de skills con SKILL_ID_MAP y quita duplicados conservando el orden. Acepta strings u objetos con "id". */
    public static function mapSkillIds(array $skills): array
    {
        $out = [];
        $seen = [];
        foreach ($skills as $item) {
            if (is_array($item)) {
                $id = (string)($item['id'] ?? '');
                if ($id === '') {
                    $out[] = $item;
                    continue;
                }
                $new = self::SKILL_ID_MAP[$id] ?? $id;
                if (isset($seen[$new])) {
                    continue;
                }
                $seen[$new] = true;
                $item['id'] = $new;
                $out[] = $item;
                continue;
            }
            $id = (string)$item;
            if ($id === '') {
                continue;
            }
            $new = self::SKILL_ID_MAP[$id] ?? $id;
            if (isset($seen[$new])) {
                continue;
            }
            $seen[$new] = true;
            $out[] = $new;
        }
        return $out;
    }

    /** Idempotente: aplica el mapa ADR-005 a la base. */
    public static function remapSkillIds(PDO $pdo): void
    {
        $enc = fn($v) => json_encode($v, JSON_UNESCAPED_UNICODE);

        foreach ([['roles', 'id', 'assigned_skills_json'], ['tasks', 'id', 'skills_json']] as [$table, $pk, $col]) {
            $upd = $pdo->prepare("UPDATE {$table} SET {$col} = ? WHERE {$pk} = ?");
            foreach ($pdo->query("SELECT {$pk} AS pk, {$col} AS js FROM {$table} WHERE {$col} IS NOT NULL AND {$col} != ''")->fetchAll() as $r) {
                $list = json_decode((string)$r['js'], true);
                if (!is_array($list)) {
                    continue;
                }
                $new = self::mapSkillIds($list);
                if ($new !== $list) {
                    $upd->execute([$enc($new), $r['pk']]);
                }
            }
        }

        // Tabla relacional roles ↔ skills
        $rs = $pdo->query("SELECT role_id, skill_id FROM role_skills")->fetchAll();
        $del = $pdo->prepare("DELETE FROM role_skills WHERE role_id = ? AND skill_id = ?");
        $ins = $pdo->prepare("INSERT OR IGNORE INTO role_skills (role_id, skill_id) VALUES (?, ?)");
        foreach ($rs as $r) {
            $to = self::SKILL_ID_MAP[$r['skill_id']] ?? null;
            if ($to !== null) {
                $del->execute([$r['role_id'], $r['skill_id']]);
                $ins->execute([$r['role_id'], $to]);
            }
        }

        // Setting con el pool de skills disponibles
        $row = $pdo->query("SELECT value_json FROM settings WHERE key = 'available_skills_pool'")->fetch();
        if ($row) {
            $pool = json_decode((string)$row['value_json'], true);
            if (is_array($pool)) {
                $new = self::mapSkillIds($pool);
                if ($new !== $pool) {
                    $pdo->prepare("UPDATE settings SET value_json = ?, updated_at = CURRENT_TIMESTAMP WHERE key = 'available_skills_pool'")->execute([$enc($new)]);
                }
            }
        }
    }

    /** Modelo del motor global (setting ai_engine): si ya no está en config/models.json se reasigna a uno vigente. */
    public static function normalizeGlobalEngine(PDO $pdo): void
    {
        $row = $pdo->query("SELECT value_json FROM settings WHERE key = 'ai_engine'")->fetch();
        if (!$row) {
            return;
        }
        $ai = json_decode((string)$row['value_json'], true);
        if (!is_array($ai)) {
            return;
        }
        $cfg = json_decode((string)file_get_contents(dirname(__DIR__) . '/config/models.json'), true) ?: [];
        $providers = $cfg['providers'] ?? [];
        $prov = (string)($ai['active_provider'] ?? '');
        $model = (string)($ai['active_model'] ?? '');
        if ($prov === '' || $prov === 'local' || $prov === 'ollama' || !isset($providers[$prov]) || $model === '') {
            return;
        }
        $valid = self::resolveModelId($providers[$prov], $prov, $model);
        if ($valid !== $model) {
            $ai['active_model'] = $valid;
            $pdo->prepare("UPDATE settings SET value_json = ?, updated_at = CURRENT_TIMESTAMP WHERE key = 'ai_engine'")
                ->execute([json_encode($ai, JSON_UNESCAPED_UNICODE)]);
        }
    }

    /** ID vigente para un modelo guardado (por id o nombre); si ya no existe, el equivalente anthropic por familia o el modelo por defecto del proveedor (igual que con los roles). */
    private static function resolveModelId(array $provider, string $providerId, string $model): string
    {
        foreach ($provider['models'] ?? [] as $m) {
            if (strcasecmp((string)$m['id'], $model) === 0 || strcasecmp((string)($m['name'] ?? ''), $model) === 0) {
                return (string)$m['id'];
            }
        }
        if ($providerId === 'anthropic') {
            return stripos($model, 'haiku') !== false ? 'claude-haiku-5-5'
                : (stripos($model, 'opus') !== false ? 'claude-opus-5-5' : 'claude-sonnet-5-5');
        }
        if ($providerId === 'google') {
            if (stripos($model, '2.5-pro') !== false || stripos($model, '2.5 pro') !== false) {
                return 'gemini-2.5-pro';
            }
            if (stripos($model, '2.5-flash') !== false || stripos($model, '2.5 flash') !== false) {
                return 'gemini-2.5-flash';
            }
            if (stripos($model, '3.1-pro') !== false || stripos($model, '3.1 pro') !== false) {
                return 'gemini-3.1-pro-preview';
            }
            if (stripos($model, '3.1-flash-lite') !== false || stripos($model, 'flash-lite') !== false) {
                return 'gemini-3.1-flash-lite';
            }
            if (stripos($model, '3-flash') !== false || stripos($model, '3.0-flash') !== false || stripos($model, '3 flash') !== false) {
                return 'gemini-3-flash-preview';
            }
            return stripos($model, 'argon') !== false ? 'gemini-4-argon'
                : (stripos($model, 'hydrogen') !== false ? 'gemini-4-hydrogen'
                : (stripos($model, '3.8') !== false ? 'gemini-3.8-flash' : (string)($provider['default_model'] ?? 'gemini-4-hydrogen')));
        }
        return (string)($provider['default_model'] ?? $model);
    }

    /** Tras importar datos antiguos (bin/migrate.php): modelos de roles + motor global + IDs de skills. */
    public static function normalizeImported(PDO $pdo): void
    {
        self::normalizeRoleEngines($pdo);
        self::normalizeGlobalEngine($pdo);
        self::remapSkillIds($pdo);
        self::syncSkillCatalog($pdo, true);
    }

    /** Convierte nombres visibles guardados ("Claude 3.7 Sonnet", "GPT-4o") en IDs de modelo válidos. */
    private static function normalizeRoleEngines(PDO $pdo): void
    {
        $cfg = json_decode((string)file_get_contents(dirname(__DIR__) . '/config/models.json'), true) ?: [];
        $providers = $cfg['providers'] ?? [];
        $upd = $pdo->prepare("UPDATE roles SET ai_provider = ?, ai_model = ? WHERE id = ?");
        foreach ($pdo->query("SELECT id, ai_provider, ai_model FROM roles")->fetchAll() as $r) {
            $prov = (string)($r['ai_provider'] ?? '');
            if ($prov === '' || $prov === 'local' || !isset($providers[$prov])) {
                continue;
            }
            $model = (string)($r['ai_model'] ?? '');
            $valid = self::resolveModelId($providers[$prov], $prov, $model);
            if ($valid !== $model) {
                $upd->execute([$prov, $valid, $r['id']]);
            }
        }
    }

    private static function cleanAiEngineSetting(PDO $pdo): void
    {
        $row = $pdo->query("SELECT value_json FROM settings WHERE key = 'ai_engine'")->fetch();
        $ai = $row ? (json_decode($row['value_json'], true) ?: []) : [];
        unset($ai['available_providers'], $ai['api_key_configured']);
        $model = (string)($ai['active_model'] ?? '');
        if ($model === '' || stripos($model, 'claude 3') !== false || stripos($model, 'claude-3') !== false) {
            $ai['active_provider'] = 'anthropic';
            $ai['active_model'] = 'claude-sonnet-5-5';
        }
        if (!array_key_exists('role_routing_enabled', $ai)) {
            $ai['role_routing_enabled'] = true;
        }
        $ai['execution_mode'] = $ai['execution_mode'] ?? 'api';
        $pdo->prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('ai_engine', ?, CURRENT_TIMESTAMP)
                       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP")
            ->execute([json_encode($ai, JSON_UNESCAPED_UNICODE)]);
    }
}
