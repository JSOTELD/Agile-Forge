<?php
/**
 * AgileForge - Repositorio de Datos
 * Abstracción sobre SQLite que proporciona métodos de consulta relacionales
 * y mantiene compatibilidad con la estructura completa de datos requerida por el frontend.
 */

declare(strict_types=1);

namespace AgileForge;

require_once __DIR__ . '/services/LlmService.php';
require_once __DIR__ . '/services/EngineService.php';
require_once __DIR__ . '/services/RoleRegistry.php';
require_once __DIR__ . '/services/TeamCatalog.php';

use AgileForge\Services\EngineService;
use AgileForge\Services\LlmService;
use PDO;

class Repository
{
    private PDO $db;
    private LlmService $llm;

    public function __construct(?PDO $pdo = null)
    {
        $this->db = $pdo ?? Database::getPdo();
        $this->llm = new LlmService();
    }

    /**
     * Devuelve el estado completo del equipo y tablero (equivalente al antiguo team.json)
     */
    public function getProjects(): array
    {
        $stmt = $this->db->query("SELECT * FROM projects ORDER BY created_at ASC");
        return $stmt->fetchAll() ?: [];
    }

    /** Carpetas raíz de los proyectos registrados: únicos destinos donde la API puede escribir archivos. */
    public function projectRoots(): array
    {
        $roots = array_column($this->getProjects(), 'path');
        $roots[] = (string)$this->getSetting('active_workspace', '');
        return array_values(array_filter($roots, static fn($r) => is_string($r) && trim($r) !== ''));
    }

    public function getActiveProject(): array
    {
        $stmt = $this->db->query("SELECT * FROM projects WHERE active = 1 LIMIT 1");
        $proj = $stmt->fetch();
        $stmt->closeCursor();
        if ($proj) {
            return $proj;
        }
        $all = $this->getProjects();
        if (!empty($all)) {
            return $all[0];
        }
        return [
            'id'     => 'default',
            'name'   => 'AgileForge Default',
            'path'   => dirname(__DIR__),
            'active' => 1
        ];
    }

    public function getFullState(): array
    {
        $settings = $this->getAllSettings();

        $projects = $this->getProjects();
        $currentProject = $this->getActiveProject();
        $activeProjectId = $currentProject['id'] ?? 'default';
        $currentProject['human_signoff'] = $this->isHumanSignoffEnabled($activeProjectId);

        $activeWorkspace = $currentProject['path'] ?? ($settings['active_workspace'] ?? dirname(__DIR__));
        $orgName = $settings['org_name'] ?? 'AgileForge Ecosystem';
        $jurisdiction = $settings['jurisdiction'] ?? [
            'country_code'  => 'PE',
            'country_name'  => 'Perú',
            'flag'          => '🇵🇪',
            'auto_detected' => false,
            'regulations'   => ['Ley 29733 (Protección de Datos)', 'Código de Protección al Consumidor']
        ];
        $aiEngine = $settings['ai_engine'] ?? [];
        if (empty($aiEngine['active_provider'])) $aiEngine['active_provider'] = 'anthropic';
        if (empty($aiEngine['active_model']) || $aiEngine['active_model'] === 'Claude 3.7 Sonnet') {
            $aiEngine['active_model'] = 'claude-sonnet-5-5';
        }
        $aiEngine['provider_name'] = $aiEngine['provider_name'] ?? 'Anthropic Claude';
        $aiEngine['icon'] = $aiEngine['icon'] ?? '🟣';
        $aiEngine['execution_mode'] = $aiEngine['execution_mode'] ?? 'cli';
        $aiEngine['role_routing_enabled'] = !array_key_exists('role_routing_enabled', $aiEngine) || !empty($aiEngine['role_routing_enabled']);
        // Cargar proveedores dinámicos desde config/models.json con estado real de api_key_configured
        $aiEngine['available_providers'] = $this->llm->getProviders();
        $aiEngine['api_key_configured'] = $this->llm->isProviderConfigured((string)$aiEngine['active_provider']);
        $localAi = $this->getLocalAiState($settings);

        // Sprint activo del proyecto
        $sprintStmt = $this->db->prepare("SELECT * FROM sprints WHERE project_id = ? AND status = 'active' ORDER BY number DESC LIMIT 1");
        $sprintStmt->execute([$activeProjectId]);
        $sprintRow = $sprintStmt->fetch();
        $sprintStmt->closeCursor();
        // Sin sprint activo en ESTE proyecto no se toma prestado el de otro proyecto: se muestra uno genérico

        if ($sprintRow) {
            $sprint = [
                'id'              => $sprintRow['id'],
                'number'          => (int)$sprintRow['number'],
                'name'            => $sprintRow['name'],
                'goal'            => $sprintRow['goal'],
                'days_remaining'  => self::sprintDaysLeft($sprintRow),
                'velocity_points' => (int)$sprintRow['velocity_points'],
                'budget_usd'      => (float)($sprintRow['budget_usd'] ?? 0.0),
            ];
        } else {
            $sprint = [
                'id'              => 'default',
                'number'          => 1,
                'name'            => 'Sprint 1',
                'goal'            => 'Sin sprint activo: inicia uno desde Claude Code (/sprint) o con el Director.',
                'days_remaining'  => 0,
                'velocity_points' => 20,
                'budget_usd'      => 0.0,
            ];
        }

        // Resumen contable de costos y tokens del sprint activo
        $costSummary = $this->llm->getUsageSummary($sprint['id']);
        $uiPreferences = $settings['ui_preferences'] ?? [
            'theme'      => 'obsidian',
            'density'    => 'compact',
            'ux_score'   => 94
        ];
        $skillsPool = $settings['available_skills_pool'] ?? [];

        // Roles
        // RFC-001: capacidades desde los archivos de rol; quien orquesta va primero
        $registry = \AgileForge\Services\RoleRegistry::forProject($currentProject ?: null);
        $rolesStmt = $this->db->query("SELECT * FROM roles ORDER BY id ASC");
        $roles = [];
        while ($row = $rolesStmt->fetch()) {
            $def = $registry->get($row['id']);
            $roles[] = [
                'capabilities'    => $registry->capabilities($row['id']),
                'role_source'     => $def['source'] ?? 'db',
                'engine'          => EngineService::describe($row, $aiEngine, $aiEngine['available_providers'], $localAi),
                'id'              => $row['id'],
                'name'            => $row['name'],
                'alias'           => $row['alias'],
                'avatar'          => $row['avatar'],
                'ai_provider'     => $row['ai_provider'],
                'ai_model'        => $row['ai_model'],
                'description'     => $row['description'],
                'specialty'       => $row['specialty'],
                'assigned_skills' => json_decode($row['assigned_skills_json'] ?? '[]', true) ?: []
            ];
        }
        usort($roles, fn($a, $b) => [(int)!in_array('can_orchestrate', $a['capabilities'], true), $a['id']] <=> [(int)!in_array('can_orchestrate', $b['capabilities'], true), $b['id']]);
        $roleProblems = array_map(fn($p) => ['file' => basename($p['file']), 'errors' => $p['errors']], $registry->problems());

        // Skills catalog (Única Fuente de Verdad: plugin/agileforge/skills/*/SKILL.md)
        $skillsCatalog = $this->getSkillsCatalog();

        // Tasks del proyecto activo
        $tasksStmt = $this->db->prepare("SELECT * FROM tasks WHERE project_id = ? ORDER BY created_at DESC");
        $tasksStmt->execute([$activeProjectId]);
        $tasks = [];
        while ($row = $tasksStmt->fetch()) {
            $tasks[] = [
                'id'              => $row['id'],
                'title'           => $row['title'],
                'story_points'    => (int)$row['story_points'],
                'assigned_to'     => $row['assigned_to'],
                'ai_provider'     => $row['ai_provider'],
                'ai_model'        => $row['ai_model'],
                'priority'        => $row['priority'],
                'status'          => $row['status'],
                'created_at'      => $row['created_at'],
                'user_story'      => $row['user_story'],
                'dod'             => $row['dod'],
                'description'     => $row['description'],
                'skills'          => json_decode($row['skills_json'] ?? '[]', true) ?: [],
                'prompt_template' => $row['prompt_template'],
                'locked_by'       => $row['locked_by'] ?? null,
                'locked_at'       => $row['locked_at'] ?? null,
                'review_evidence' => json_decode((string)($row['review_evidence_json'] ?? ''), true) ?: null,
            ];
        }

        // Si el proyecto activo es 'default' y no hay tareas con ese project_id exacto, cargar las que no tienen project_id
        if (empty($tasks) && $activeProjectId === 'default') {
            $defTasksStmt = $this->db->query("SELECT * FROM tasks WHERE project_id IS NULL OR project_id = '' OR project_id = 'default' ORDER BY created_at DESC");
            while ($row = $defTasksStmt->fetch()) {
                $tasks[] = [
                    'id'              => $row['id'],
                    'title'           => $row['title'],
                    'story_points'    => (int)$row['story_points'],
                    'assigned_to'     => $row['assigned_to'],
                    'ai_provider'     => $row['ai_provider'],
                    'ai_model'        => $row['ai_model'],
                    'priority'        => $row['priority'],
                    'status'          => $row['status'],
                    'created_at'      => $row['created_at'],
                    'user_story'      => $row['user_story'],
                    'dod'             => $row['dod'],
                    'description'     => $row['description'],
                    'skills'          => json_decode($row['skills_json'] ?? '[]', true) ?: [],
                    'prompt_template' => $row['prompt_template'],
                    'locked_by'       => $row['locked_by'] ?? null,
                    'locked_at'       => $row['locked_at'] ?? null,
                    'review_evidence' => json_decode((string)($row['review_evidence_json'] ?? ''), true) ?: null,
                ];
            }
        }

        // Equipo elegido para el proyecto; quien ya tiene historias sigue visible aunque no sea del equipo
        $teamId = $this->getTeamId($activeProjectId);
        $visible = array_merge(\AgileForge\Services\TeamCatalog::members($teamId, array_column($roles, 'id'), $registry), array_column($tasks, 'assigned_to'));
        foreach ($roles as &$r) {
            $r['in_team'] = in_array($r['id'], $visible, true);
        }
        unset($r);

        // Meetings del proyecto activo
        $meetingsStmt = $this->db->prepare("SELECT * FROM meetings WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 30");
        $meetingsStmt->execute([$activeProjectId]);
        $meetings = [];
        $meetingRows = $meetingsStmt->fetchAll();
        // AUD-B-10: todos los turnos de las reuniones listadas en una sola consulta (antes, una por reunión)
        $turnsByMeeting = [];
        if ($meetingRows) {
            $ph = implode(',', array_fill(0, count($meetingRows), '?'));
            $turnsStmt = $this->db->prepare("SELECT * FROM meeting_turns WHERE meeting_id IN ($ph) ORDER BY meeting_id, turn_index ASC");
            $turnsStmt->execute(array_column($meetingRows, 'id'));
            while ($tRow = $turnsStmt->fetch()) {
                $turnsByMeeting[$tRow['meeting_id']][] = $tRow;
            }
        }
        foreach ($meetingRows as $mRow) {
            $turns = [];
            foreach ($turnsByMeeting[$mRow['id']] ?? [] as $tRow) {
                $turns[] = [
                    'role_id'   => $tRow['role_id'],
                    'name'      => $tRow['name'],
                    'alias'     => $tRow['alias'],
                    'avatar'    => $tRow['avatar'],
                    'ai_model'  => $tRow['ai_model'],
                    'statement' => $tRow['statement'],
                    'timestamp' => $tRow['timestamp'],
                ];
            }

            $meetings[] = [
                'id'           => $mRow['id'],
                'title'        => $mRow['title'],
                'type'         => $mRow['type'],
                'topic'        => $mRow['topic'],
                'created_at'   => $mRow['created_at'],
                'participants' => json_decode($mRow['participants_json'] ?? '[]', true) ?: [],
                'turns'        => $turns,
                'summary'      => $mRow['summary'],
                'resolution'   => $mRow['resolution'],
                'action_items' => json_decode($mRow['action_items_json'] ?? '[]', true) ?: [],
                'converted'    => (bool)$mRow['converted']
            ];
        }

        // Chat messages (últimos 50)
        $chatStmt = $this->db->query(
            "SELECT * FROM (SELECT rowid AS _rid, * FROM chat_messages ORDER BY created_at DESC, rowid DESC LIMIT 50)
             ORDER BY created_at ASC, _rid ASC"
        );
        $chatMessages = [];
        while ($cRow = $chatStmt->fetch()) {
            $chatMessages[] = [
                'id'          => $cRow['id'],
                'sender_role' => $cRow['sender_role'],
                'sender_name' => $cRow['sender_name'],
                'avatar'      => $cRow['avatar'],
                'timestamp'   => $cRow['timestamp'],
                'text'        => $cRow['text'],
                'ai_model'    => $cRow['ai_model'] ?? null,
                'ai_provider' => $cRow['ai_provider'] ?? null,
                'meta'        => !empty($cRow['meta_json']) ? json_decode($cRow['meta_json'], true) : null,
            ];
        }

        // Trazabilidad de eventos recientes (Audit Feed para MCP & Web)
        // Solo los eventos de historias del proyecto activo (antes se mezclaban los de todos los proyectos)
        $eventsStmt = $this->db->prepare(
            "SELECT e.*, t.title AS task_title
             FROM task_events e
             JOIN tasks t ON e.task_id = t.id
             WHERE t.project_id = ?" . ($activeProjectId === 'default' ? " OR t.project_id IS NULL OR t.project_id = ''" : '') . "
             ORDER BY e.created_at DESC, e.id DESC LIMIT 30"
        );
        $eventsStmt->execute([$activeProjectId]);
        $recentEvents = [];
        while ($eRow = $eventsStmt->fetch()) {
            $eRow['payload'] = json_decode($eRow['payload_json'] ?? '{}', true);
            unset($eRow['payload_json']);
            $recentEvents[] = $eRow;
        }

        $heuristics = $this->getSetting('ux_heuristics_evaluation', null);

        return [
            'org_name'              => $orgName,
            'active_workspace'      => $activeWorkspace,
            'projects'              => $projects,
            'current_project'       => $currentProject,
            'jurisdiction'          => $jurisdiction,
            'ai_engine'             => $aiEngine,
            'local_ai'              => $localAi,
            'decisions'             => $this->getRecentDecisions($activeProjectId),
            'sprint'                => $sprint,
            'available_skills_pool' => $skillsPool,
            'skills_catalog'        => $skillsCatalog,
            'roles'                 => $roles,
            'team'                  => ['active' => $teamId, 'catalog' => \AgileForge\Services\TeamCatalog::all()],
            'role_registry'         => ['capabilities' => \AgileForge\Services\RoleRegistry::CAPABILITIES, 'problems' => $roleProblems],
            'tasks'                 => $tasks,
            'chat_messages'         => $chatMessages,
            'ui_preferences'        => $uiPreferences,
            'ux_heuristics'         => $heuristics,
            'meetings'              => $meetings,
            'recent_events'         => $recentEvents,
            'costs_summary'         => $costSummary,
            'human_signoff'         => [
                'enabled'  => $this->isHumanSignoffEnabled($activeProjectId),
                'settings' => $this->getSetting('human_signoff', ['default' => true, 'projects' => []]),
            ],
        ];
    }

    private function getRecentDecisions(string $projectId): array
    {
        $stmt = $this->db->prepare("SELECT id, title, context, decision, consequences, status, created_at FROM decisions WHERE project_id = ? ORDER BY created_at DESC LIMIT 20");
        $stmt->execute([$projectId]);
        return $stmt->fetchAll() ?: [];
    }

    /** Estado guardado de la IA local (sin consultar Ollama: la web lo refresca con detect_local_ai). */
    private function getLocalAiState(array $settings): array
    {
        $state = is_array($settings['local_ai'] ?? null) ? $settings['local_ai'] : [];
        return array_merge([
            'enabled'      => false,
            'runtime'      => 'ollama',
            'model'        => null,
            'num_ctx'      => 8192,
            'detected'     => false,
            'available'    => false,
            'runtimes'     => [],
            'last_checked' => null,
        ], $state);
    }

    public function getSetting(string $key, $default = null)
    {
        $stmt = $this->db->prepare("SELECT value_json FROM settings WHERE key = ?");
        $stmt->execute([$key]);
        $row = $stmt->fetch();
        $stmt->closeCursor();
        if (!$row) {
            return $default;
        }
        return json_decode($row['value_json'], true) ?? $default;
    }

    public function setSetting(string $key, $value): void
    {
        $stmt = $this->db->prepare(
            "INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP"
        );
        $stmt->execute([$key, json_encode($value, JSON_UNESCAPED_UNICODE)]);
    }

    public function getAllSettings(): array
    {
        $stmt = $this->db->query("SELECT key, value_json FROM settings");
        $out = [];
        while ($row = $stmt->fetch()) {
            $out[$row['key']] = json_decode($row['value_json'], true);
        }
        return $out;
    }

    public function isHumanSignoffEnabled(?string $projectId = null): bool
    {
        $setting = $this->getSetting('human_signoff', null);
        if (!is_array($setting)) {
            return true;
        }
        if ($projectId !== null && isset($setting['projects']) && is_array($setting['projects']) && array_key_exists($projectId, $setting['projects'])) {
            return (bool)$setting['projects'][$projectId];
        }
        return isset($setting['default']) ? (bool)$setting['default'] : true;
    }

    public function setHumanSignoff(?string $projectId, bool $enabled): void
    {
        $setting = $this->getSetting('human_signoff', null);
        if (!is_array($setting)) {
            $setting = ['default' => true, 'projects' => []];
        }
        if (!isset($setting['projects']) || !is_array($setting['projects'])) {
            $setting['projects'] = [];
        }
        if ($projectId === null || $projectId === '') {
            $setting['default'] = $enabled;
        } else {
            $setting['projects'][$projectId] = $enabled;
        }
        $this->setSetting('human_signoff', $setting);
    }

    /** Equipo predefinido del proyecto; sin elección, o si el elegido ya no existe, el equipo por defecto. */
    public function getTeamId(string $projectId): string
    {
        $setting = $this->getSetting('active_team', null);
        $id = is_array($setting) ? (string)($setting['projects'][$projectId] ?? '') : '';
        return \AgileForge\Services\TeamCatalog::exists($id) ? $id : \AgileForge\Services\TeamCatalog::defaultId();
    }

    public function setTeamId(string $projectId, string $teamId): void
    {
        $setting = $this->getSetting('active_team', null);
        $setting = is_array($setting) ? $setting : [];
        $setting['projects'] = (array)($setting['projects'] ?? []);
        $setting['projects'][$projectId] = $teamId;
        $this->setSetting('active_team', $setting);
    }

    public function getLastSubmissionEvent(string $taskId): ?array
    {
        $stmt = $this->db->prepare(
            "SELECT *, (strftime('%s', 'now') - strftime('%s', created_at)) AS elapsed_seconds
             FROM task_events
             WHERE task_id = ? AND event_type = 'submitted_for_review'
             ORDER BY id DESC LIMIT 1"
        );
        $stmt->execute([$taskId]);
        $row = $stmt->fetch();
        $stmt->closeCursor();
        return $row ?: null;
    }

    /**
     * Catálogo de Skills: Lee directamente de plugin/agileforge/skills/ (Única fuente de verdad)
     */
    public function getSkillsCatalog(): array
    {
        $fromFiles = self::skillsFromFiles();
        if ($fromFiles) {
            // + las skills personalizadas creadas desde la interfaz (is_custom = 1), que no tienen SKILL.md:
            // antes se guardaban pero nunca aparecían en el catálogo
            $known = array_flip(array_column($fromFiles, 'id'));
            $customStmt = $this->db->query("SELECT * FROM skills WHERE is_custom = 1 ORDER BY name ASC");
            while ($row = $customStmt->fetch()) {
                if (isset($known[$row['id']])) {
                    continue;
                }
                $fromFiles[] = [
                    'id'        => $row['id'],
                    'name'      => $row['name'],
                    'level'     => $row['level'] ?? 'Principal',
                    'category'  => $row['category'] ?? 'Custom',
                    'desc'      => $row['description'] ?? '',
                    'tags'      => json_decode($row['tags_json'] ?? '[]', true) ?: [],
                    'status'    => 'active',
                    'is_custom' => true,
                ];
            }
            return $fromFiles;
        }

        $skillsStmt = $this->db->query("SELECT * FROM skills ORDER BY name ASC");
        $skills = [];
        while ($row = $skillsStmt->fetch()) {
            $row['tags'] = json_decode($row['tags_json'] ?? '[]', true) ?: [];
            $skills[] = $row;
        }
        return $skills;
    }

    /**
     * Normaliza una lista de skills: solo IDs con forma de slug que existan en el catálogo (archivos + personalizadas),
     * sin repetidos. Evita IDs inventados (ADR-005) y texto arbitrario que luego se pinta en la interfaz.
     */
    public function cleanSkillIds(array $skills): array
    {
        $valid = array_flip(array_column($this->getSkillsCatalog(), 'id'));
        $out = [];
        foreach ($skills as $s) {
            $s = trim((string)$s);
            if ($s !== '' && preg_match('/^[a-z0-9][a-z0-9._-]{0,63}$/i', $s) && isset($valid[$s]) && !in_array($s, $out, true)) {
                $out[] = $s;
            }
        }
        return $out;
    }

    /**
     * Lee los SKILL.md de plugin/agileforge/skills/*: una entrada por skill (id, name, level, category, desc, tags, status, is_custom).
     * Devuelve [] si no hay ninguno. También lo usa Database::syncSkillCatalog() para sincronizar la tabla skills.
     */
    public static function skillsFromFiles(): array
    {
        $skillsDir = dirname(__DIR__) . '/plugin/agileforge/skills';
        $skillFiles = glob($skillsDir . '/*/SKILL.md') ?: [];
        if (!$skillFiles) {
            return [];
        }
        $catalog = [];
        foreach ($skillFiles as $file) {
            $content = str_replace("\r\n", "\n", (string)file_get_contents($file));
            $id = basename(dirname($file));
            $name = $id;
            $category = 'general';
            $level = 'Principal';
            $tags = [$category];
            $status = 'active';
            $desc = '';

            if (preg_match('/^---[ \t]*\n(.*?)\n---[ \t]*\n(.*)$/s', $content, $matches)) {
                $frontmatter = $matches[1];
                $body = trim($matches[2]);

                // Claves ancladas al inicio de línea: "description: … name: …" no se confunde con la clave name:
                $field = static function (string $key) use ($frontmatter): ?string {
                    if (preg_match('/^' . $key . ':[ \t]*(.+)$/m', $frontmatter, $m)) {
                        $v = trim($m[1], " \t\"'");
                        return $v === '' ? null : $v;
                    }
                    return null;
                };

                $id = $field('name') ?? $id;
                $name = $field('title') ?? $name;
                $category = $field('category') ?? $category;
                $level = $field('level') ?? $level;
                $status = $field('status') ?? $status;
                $desc = $field('description') ?? '';
                if (preg_match('/^tags:[ \t]*(\[[^\]]*\])[ \t]*$/m', $frontmatter, $m)) {
                    $parsedTags = json_decode($m[1], true);
                    if (is_array($parsedTags)) $tags = $parsedTags;
                }

                if ($desc === '' && preg_match('/>[^\n]+\n\n([^\n#]+)/', $body, $m)) {
                    $desc = trim($m[1]);
                }
            }

            $catalog[] = [
                'id'        => $id,
                'name'      => $name,
                'level'     => $level,
                'category'  => $category,
                'desc'      => $desc ?: "Skill {$name}",
                'tags'      => $tags,
                'status'    => $status,
                'is_custom' => ($status === 'draft')
            ];
        }

        usort($catalog, fn($a, $b) => strcmp($a['name'], $b['name']));
        return $catalog;
    }

    // --- Métodos de Tareas ---

    public function getTasks(array $filters = []): array
    {
        $sql = "SELECT * FROM tasks WHERE 1=1";
        $params = [];

        if (!empty($filters['status'])) {
            $sql .= " AND status = ?";
            $params[] = $filters['status'];
        }
        if (!empty($filters['role'])) {
            $sql .= " AND assigned_to = ?";
            $params[] = $filters['role'];
        }
        if (!empty($filters['priority'])) {
            $sql .= " AND priority = ?";
            $params[] = $filters['priority'];
        }
        if (!empty($filters['project'])) {
            $sql .= " AND project_id = ?";
            $params[] = trim((string)$filters['project']);
        }

        $sql .= " ORDER BY created_at DESC";
        $stmt = $this->db->prepare($sql);
        $stmt->execute($params);

        $tasks = [];
        while ($row = $stmt->fetch()) {
            $row['skills'] = json_decode($row['skills_json'] ?? '[]', true) ?: [];
            $row['review_evidence'] = json_decode((string)($row['review_evidence_json'] ?? ''), true) ?: null;
            $row['depends_on'] = json_decode((string)($row['depends_on_json'] ?? '[]'), true) ?: [];
            $row['handoff'] = json_decode((string)($row['handoff_json'] ?? ''), true) ?: null;
            $row['git_meta'] = json_decode((string)($row['git_meta_json'] ?? ''), true) ?: null;
            $row['plan'] = json_decode((string)($row['plan_json'] ?? ''), true) ?: null;
            unset($row['skills_json'], $row['review_evidence_json'], $row['depends_on_json'], $row['handoff_json'], $row['git_meta_json'], $row['plan_json']);
            $tasks[] = $row;
        }
        return $tasks;
    }

    public function getTask(string $id): ?array
    {
        $stmt = $this->db->prepare("SELECT * FROM tasks WHERE id = ?");
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        $stmt->closeCursor();
        if (!$row) {
            return null;
        }
        $row['skills'] = json_decode($row['skills_json'] ?? '[]', true) ?: [];
        $row['review_evidence'] = json_decode($row['review_evidence_json'] ?? 'null', true);
        $row['depends_on'] = json_decode((string)($row['depends_on_json'] ?? '[]'), true) ?: [];
        $row['handoff'] = json_decode((string)($row['handoff_json'] ?? 'null'), true);
        $row['git_meta'] = json_decode((string)($row['git_meta_json'] ?? 'null'), true);
        $row['plan'] = json_decode((string)($row['plan_json'] ?? 'null'), true);
        unset($row['skills_json'], $row['review_evidence_json'], $row['depends_on_json'], $row['handoff_json'], $row['git_meta_json'], $row['plan_json']);

        // Agregar comentarios y eventos
        $cStmt = $this->db->prepare("SELECT * FROM comments WHERE task_id = ? ORDER BY created_at ASC");
        $cStmt->execute([$id]);
        $row['comments'] = $cStmt->fetchAll();

        $eStmt = $this->db->prepare("SELECT * FROM task_events WHERE task_id = ? ORDER BY created_at ASC");
        $eStmt->execute([$id]);
        $row['events'] = $eStmt->fetchAll();

        return $row;
    }

    public function updateTaskStatus(string $id, string $status, ?string $note = null, ?string $roleKey = null, ?string $client = 'api'): bool
    {
        $validStatuses = ['backlog', 'en_progreso', 'revision', 'completada'];
        if (!in_array($status, $validStatuses, true)) {
            return false;
        }

        return Database::transaction(function (PDO $pdo) use ($id, $status, $note, $roleKey, $client) {
            // ADR-004: el lock se libera al pasar a completada o backlog
            $release = in_array($status, ['completada', 'backlog'], true) ? ', locked_by = NULL, locked_at = NULL' : '';
            $stmt = $pdo->prepare("UPDATE tasks SET status = ?{$release}, updated_at = CURRENT_TIMESTAMP WHERE id = ?");
            $stmt->execute([$status, $id]);
            if (in_array($status, ['completada', 'backlog'], true)) {
                $pdo->prepare("DELETE FROM file_leases WHERE task_id = ?")->execute([$id]);
            }

            // Registrar evento en historial
            $eStmt = $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, ?, ?)");
            $payload = json_encode(['status' => $status, 'note' => $note], JSON_UNESCAPED_UNICODE);
            $eStmt->execute([$id, $roleKey, $client, 'status_change', $payload]);

            if ($note) {
                $cStmt = $pdo->prepare("INSERT INTO comments (id, task_id, author_role, author_name, avatar, content) VALUES (?, ?, ?, ?, ?, ?)");
                $cStmt->execute([
                    'COM-' . uniqid('', true),
                    $id,
                    $roleKey ?? 'system',
                    $roleKey ?? 'AgileForge System',
                    '🤖',
                    $note
                ]);
            }

            return true;
        });
    }

    public function roleExists(string $roleId): bool
    {
        $stmt = $this->db->prepare("SELECT COUNT(*) FROM roles WHERE id = ?");
        $stmt->execute([$roleId]);
        return (int)$stmt->fetchColumn() > 0;
    }

    public function claimTask(string $id, string $roleKey, string $client = 'mcp'): array
    {
        if (!$this->roleExists($roleKey)) {
            return ['success' => false, 'error' => "El rol '{$roleKey}' no existe", 'code' => 422];
        }

        return Database::transaction(function (PDO $pdo) use ($id, $roleKey, $client) {
            $stmt = $pdo->prepare("SELECT * FROM tasks WHERE id = ?");
            $stmt->execute([$id]);
            $task = $stmt->fetch();
            $stmt->closeCursor();

            if (!$task) {
                return ['success' => false, 'error' => 'Tarea no encontrada', 'code' => 404];
            }

            // Una historia completada no se reabre tomándola (H6): hace falta que un humano la mueva desde el tablero
            if (($task['status'] ?? '') === 'completada') {
                return ['success' => false, 'error' => "La historia {$id} ya está completada: no se puede tomar (si hay que reabrirla, que un humano la mueva desde el tablero).", 'code' => 409];
            }

            // Mientras una historia esté en "revision" con qa_approved, los clientes que no sean web NO pueden tomarla (claim_task)
            $evidence = json_decode((string)($task['review_evidence_json'] ?? ''), true) ?: [];
            if (($task['status'] ?? '') === 'revision' && !empty($evidence['qa_approved'])) {
                if ($client !== 'web') {
                    return [
                        'success' => false,
                        'error'   => 'Aprobada por QA: espera la firma humana en el panel',
                        'code'    => 409
                    ];
                }
            }

            // Dependencias bloqueantes: no se puede tomar la historia hasta que sus dependencias estén completadas
            $deps = json_decode((string)($task['depends_on_json'] ?? '[]'), true) ?: [];
            if ($client !== 'web' && !empty($deps)) {
                $placeholders = implode(',', array_fill(0, count($deps), '?'));
                $dStmt = $pdo->prepare("SELECT id, status FROM tasks WHERE id IN ({$placeholders})");
                $dStmt->execute($deps);
                $byId = [];
                foreach ($dStmt->fetchAll() as $dr) {
                    $byId[(string)$dr['id']] = (string)$dr['status'];
                }
                $blocking = [];
                foreach ($deps as $depId) {
                    $depStatus = $byId[$depId] ?? null;
                    if ($depStatus !== null && $depStatus !== 'completada') {
                        $blocking[] = "{$depId} ({$depStatus})";
                    }
                }
                if (!empty($blocking)) {
                    return [
                        'success'  => false,
                        'error'    => "La historia {$id} está bloqueada por dependencias sin completar: " . implode(', ', $blocking),
                        'blockers' => $blocking,
                        'code'     => 409,
                    ];
                }
            }

            // Verificar lock existente
            if (!empty($task['locked_by']) && $task['locked_by'] !== $roleKey) {
                // locked_at es CURRENT_TIMESTAMP de SQLite (UTC): se interpreta como UTC, no con la zona horaria de PHP
                $lockedAt = self::utcTimestamp($task['locked_at'] ?? null) ?? time();
                // Lock expira en 30 minutos si no se renueva
                if ((time() - $lockedAt) < 1800) {
                    return [
                        'success' => false,
                        'error'   => "La tarea ya está bloqueada por el rol: {$task['locked_by']}",
                        'code'    => 409
                    ];
                }
            }

            $uStmt = $pdo->prepare("UPDATE tasks SET locked_by = ?, locked_at = CURRENT_TIMESTAMP, status = 'en_progreso', assigned_to = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?");
            $uStmt->execute([$roleKey, $roleKey, $id]);

            $eStmt = $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, ?, ?)");
            $payload = json_encode(['action' => 'claim_task', 'role' => $roleKey], JSON_UNESCAPED_UNICODE);
            $eStmt->execute([$id, $roleKey, $client, 'claimed', $payload]);

            return ['success' => true, 'task_id' => $id, 'locked_by' => $roleKey];
        });
    }

    public function recordEvent(string $taskId, ?string $roleKey, string $eventType, array $payload, string $client = 'api'): void
    {
        $stmt = $this->db->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, ?, ?)");
        $stmt->execute([$taskId, $roleKey, $client, $eventType, json_encode($payload, JSON_UNESCAPED_UNICODE)]);
    }

    public function updateReviewEvidence(string $taskId, ?array $evidence): void
    {
        $json = $evidence !== null ? json_encode($evidence, JSON_UNESCAPED_UNICODE) : null;
        $stmt = $this->db->prepare("UPDATE tasks SET review_evidence_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?");
        $stmt->execute([$json, $taskId]);
    }

    public function addComment(string $taskId, string $authorRole, string $authorName, string $avatar, string $content): string
    {
        $id = 'COM-' . uniqid('', true);
        $stmt = $this->db->prepare("INSERT INTO comments (id, task_id, author_role, author_name, avatar, content) VALUES (?, ?, ?, ?, ?, ?)");
        $stmt->execute([$id, $taskId, $authorRole, $authorName, $avatar, $content]);
        $this->db->prepare("UPDATE tasks SET updated_at = CURRENT_TIMESTAMP WHERE id = ?")->execute([$taskId]);
        return $id;
    }

    public function recordDecision(string $id, string $title, string $context, string $decision, string $consequences, string $status = 'accepted', ?string $projectId = null): void
    {
        $projectId = ($projectId !== null && trim($projectId) !== '') ? trim($projectId) : (string)($this->getActiveProject()['id'] ?? 'default');
        $chk = $this->db->prepare("SELECT project_id FROM decisions WHERE id = ?");
        $chk->execute([$id]);
        $existingProj = $chk->fetchColumn();
        $chk->closeCursor();
        if ($existingProj !== false && (string)$existingProj !== '' && (string)$existingProj !== $projectId) {
            throw new \RuntimeException(
                "La decisión '{$id}' pertenece al proyecto '{$existingProj}' y no puede sobrescribirse desde '{$projectId}'.",
                409
            );
        }

        $stmt = $this->db->prepare(
            "INSERT INTO decisions (id, project_id, code, title, context, decision, consequences, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title, context = excluded.context, decision = excluded.decision,
                consequences = excluded.consequences, status = excluded.status"
        );
        $stmt->execute([$id, $projectId, $id, $title, $context, $decision, $consequences, $status]);
    }

    public function projectExists(string $id): bool
    {
        if ($id === 'default') {
            return true; // proyecto implícito aunque la tabla esté vacía
        }
        $stmt = $this->db->prepare("SELECT 1 FROM projects WHERE id = ?");
        $stmt->execute([$id]);
        $found = (bool)$stmt->fetchColumn();
        $stmt->closeCursor();
        return $found;
    }

    /**
     * Roles que tienen o tuvieron el lock de una historia (lock actual + quienes la tomaron o la entregaron).
     * Sirve para la regla ADR-004 "el revisor no es quien la tomó".
     */
    public function getLockRoles(string $taskId): array
    {
        $roles = [];
        $stmt = $this->db->prepare("SELECT locked_by FROM tasks WHERE id = ?");
        $stmt->execute([$taskId]);
        $lock = (string)($stmt->fetchColumn() ?: '');
        $stmt->closeCursor();
        if ($lock !== '') {
            $roles[] = $lock;
        }
        $ev = $this->db->prepare("SELECT DISTINCT role_key FROM task_events WHERE task_id = ? AND event_type IN ('claimed', 'submitted_for_review') AND role_key IS NOT NULL AND role_key != ''");
        $ev->execute([$taskId]);
        foreach ($ev->fetchAll(PDO::FETCH_COLUMN) as $r) {
            $roles[] = (string)$r;
        }
        return array_values(array_unique($roles));
    }

    // ------------------------------------------------------------------
    // Vistas ligeras de solo lectura (overview, eventos, reuniones, decisiones, historias compactas)
    // ------------------------------------------------------------------

    private static function clip(?string $text, int $max): string
    {
        $text = trim(preg_replace('/\s+/u', ' ', (string)$text) ?? '');
        return mb_strlen($text) > $max ? rtrim(mb_substr($text, 0, $max - 1)) . '…' : $text;
    }

    private static function iso(?string $sqlDate): ?string
    {
        if ($sqlDate === null || $sqlDate === '') {
            return null;
        }
        $ts = self::utcTimestamp($sqlDate);
        return $ts === null ? $sqlDate : gmdate('Y-m-d\TH:i:s\Z', $ts);
    }

    /** Timestamp Unix de una fecha de SQLite (CURRENT_TIMESTAMP guarda UTC sin zona). */
    public static function utcTimestamp(?string $sqlDate): ?int
    {
        if ($sqlDate === null || trim($sqlDate) === '') {
            return null;
        }
        $ts = strtotime($sqlDate . (preg_match('/[zZ]|[+-]\d\d:?\d\d$/', $sqlDate) ? '' : ' UTC'));
        return $ts === false ? null : $ts;
    }

    /**
     * Días que le quedan a un sprint. Con ends_at (fecha de cierre en UTC) se calculan con el reloj;
     * sin ella (bases antiguas) se usa el número guardado.
     */
    public static function sprintDaysLeft(array $sprintRow): int
    {
        $end = self::utcTimestamp($sprintRow['ends_at'] ?? null);
        if ($end === null) {
            return max(0, (int)($sprintRow['days_remaining'] ?? 0));
        }
        return max(0, (int)ceil(($end - time()) / 86400));
    }

    /** Proyecto por id, o el activo. Lanza InvalidArgumentException si el id no existe. */
    public function resolveProject(?string $projectId): array
    {
        if ($projectId === null || trim($projectId) === '') {
            return $this->getActiveProject();
        }
        $stmt = $this->db->prepare("SELECT * FROM projects WHERE id = ?");
        $stmt->execute([trim($projectId)]);
        $row = $stmt->fetch();
        $stmt->closeCursor();
        if (!$row) {
            if (trim($projectId) === 'default') {
                return $this->getActiveProject(); // base vacía: proyecto 'default' implícito
            }
            throw new \InvalidArgumentException("El proyecto '{$projectId}' no existe");
        }
        return $row;
    }

    /** Fragmento SQL + parámetros para filtrar por proyecto (el proyecto 'default' incluye filas sin project_id). */
    private function projectClause(string $col, string $projectId): array
    {
        if ($projectId === 'default') {
            return ["({$col} = ? OR {$col} IS NULL OR {$col} = '')", [$projectId]];
        }
        return ["{$col} = ?", [$projectId]];
    }

    /** Historias en forma compacta (overview.tasks). Filtros opcionales: status, role, priority. */
    public function getCompactTasks(?string $projectId = null, array $filters = [], int $limit = 200, bool $recentFirst = false): array
    {
        $pid = (string)($this->resolveProject($projectId)['id'] ?? 'default');
        [$cl, $params] = $this->projectClause('t.project_id', $pid);
        $sql = "SELECT t.id, t.title, t.status, t.assigned_to, r.name AS role_name, r.avatar, t.story_points, t.priority,
                       t.locked_by, t.locked_at, t.depends_on_json, t.handoff_json, t.plan_json, t.updated_at
                FROM tasks t LEFT JOIN roles r ON r.id = t.assigned_to WHERE {$cl}";
        foreach (['status' => 't.status', 'role' => 't.assigned_to', 'priority' => 't.priority'] as $f => $col) {
            if (!empty($filters[$f]) && is_string($filters[$f])) {
                $sql .= " AND {$col} = ?";
                $params[] = $filters[$f];
            }
        }
        $sql .= $recentFirst ? " ORDER BY t.updated_at DESC, t.rowid DESC LIMIT " . max(1, min(200, $limit)) : " ORDER BY CASE t.status WHEN 'en_progreso' THEN 0 WHEN 'revision' THEN 1 WHEN 'backlog' THEN 2 ELSE 3 END,
                  CASE t.priority WHEN 'critica' THEN 0 WHEN 'alta' THEN 1 WHEN 'media' THEN 2 ELSE 3 END, t.created_at DESC, t.rowid DESC
                  LIMIT " . max(1, min(200, $limit));
        $stmt = $this->db->prepare($sql);
        $stmt->execute($params);
        $out = [];
        foreach ($stmt->fetchAll() as $r) {
            $deps = json_decode((string)($r['depends_on_json'] ?? '[]'), true) ?: [];
            $plan = json_decode((string)($r['plan_json'] ?? 'null'), true);
            $item = [
                'id'           => $r['id'],
                'title'        => self::clip($r['title'], 160),
                'status'       => $r['status'],
                'assigned_to'  => $r['assigned_to'],
                'role_name'    => $r['role_name'] ?? $r['assigned_to'],
                'avatar'       => $r['avatar'] ?? '🤖',
                'story_points' => (int)$r['story_points'],
                'priority'     => $r['priority'],
                'locked_by'    => ($r['locked_by'] ?? '') !== '' ? $r['locked_by'] : null,
                'locked_at'    => self::iso($r['locked_at'] ?? null),
                'updated_at'   => self::iso($r['updated_at'] ?? null),
            ];
            if (!empty($deps)) {
                $item['depends_on'] = $deps;
            }
            if (!empty($r['handoff_json'])) {
                $item['has_handoff'] = true;
            }
            if (is_array($plan) && !empty($plan['status'])) {
                $item['plan_status'] = $plan['status'];
            }
            $out[] = $item;
        }
        return $out;
    }

    /** Reuniones en forma compacta (overview.meetings): sin turnos completos, con los 3 últimos. */
    public function getCompactMeetings(?string $projectId = null, int $limit = 5, int $lastTurns = 3, int $clip = 280): array
    {
        $pid = (string)($this->resolveProject($projectId)['id'] ?? 'default');
        [$cl, $params] = $this->projectClause('project_id', $pid);
        $stmt = $this->db->prepare(
            "SELECT m.id, m.title, m.type, m.resolution, m.created_at, m.updated_at,
                    (SELECT COUNT(*) FROM meeting_turns mt WHERE mt.meeting_id = m.id) AS turns_count
             FROM meetings m WHERE {$cl} ORDER BY m.created_at DESC, m.rowid DESC LIMIT " . max(1, min(50, $limit))
        );
        $stmt->execute($params);
        $turnStmt = $this->db->prepare(
            "SELECT role_id, name, avatar, statement, timestamp FROM meeting_turns WHERE meeting_id = ? ORDER BY turn_index DESC LIMIT " . max(0, min(10, $lastTurns))
        );
        $out = [];
        foreach ($stmt->fetchAll() as $m) {
            $turnStmt->execute([$m['id']]);
            $turns = [];
            foreach (array_reverse($turnStmt->fetchAll()) as $t) {
                $turns[] = [
                    'role_id'   => $t['role_id'],
                    'name'      => $t['name'] ?: $t['role_id'],
                    'avatar'    => $t['avatar'] ?: '🤖',
                    'statement' => self::clip($t['statement'], $clip),
                    'timestamp' => $t['timestamp'],
                ];
            }
            $out[] = [
                'id'          => $m['id'],
                'title'       => self::clip($m['title'], 160),
                'type'        => $m['type'],
                'resolution'  => self::clip($m['resolution'], $clip),
                'turns_count' => (int)$m['turns_count'],
                'created_at'  => self::iso($m['created_at']),
                'updated_at'  => self::iso($m['updated_at']),
                'last_turns'  => $turns,
            ];
        }
        return $out;
    }

    /** Decisiones (ADR) en forma compacta del proyecto especificado. */
    public function getCompactDecisions(?string $projectId = null, int $limit = 10, int $clip = 280): array
    {
        $pid = (string)($this->resolveProject($projectId)['id'] ?? 'default');
        $stmt = $this->db->prepare(
            "SELECT id, title, decision, status, created_at FROM decisions
             WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT " . max(1, min(200, $limit))
        );
        $stmt->execute([$pid]);
        $out = [];
        foreach ($stmt->fetchAll() as $d) {
            $out[] = [
                'id'         => $d['id'],
                'title'      => self::clip($d['title'], 160),
                'decision'   => self::clip($d['decision'], $clip),
                'status'     => $d['status'],
                'created_at' => self::iso($d['created_at']),
            ];
        }
        return $out;
    }

    private static function eventMessage(array $e, array $payload): string
    {
        $task = (string)$e['task_id'];
        $title = $e['task_title'] ? ' (' . self::clip($e['task_title'], 70) . ')' : '';
        switch ($e['event_type']) {
            case 'task_created':
                $msg = "{$task} creada{$title}";
                break;
            case 'claimed':
                $msg = "{$task} tomada por " . ($payload['role'] ?? $e['role_key'] ?? 'un rol') . $title;
                break;
            case 'status_change':
                $msg = "{$task} pasó a " . ($payload['status'] ?? '?') . $title;
                break;
            case 'submitted_for_review':
                $msg = "{$task} entregada a revisión{$title}";
                break;
            case 'task_reviewed':
                $msg = "{$task} revisada: " . ($payload['decision'] ?? '?') . $title;
                break;
            case 'comment_added':
                $msg = "{$task}: nuevo comentario{$title}";
                break;
            case 'task_updated':
                $msg = "{$task} actualizada{$title}";
                break;
            default:
                $msg = "{$task}: {$e['event_type']}{$title}";
        }
        return self::clip($msg, 200);
    }

    /** Eventos recientes (misma tabla que alimenta recent_events: task_events) en forma ligera y saneada. */
    public function getEvents(int $limit = 30, ?string $projectId = null): array
    {
        $pid = (string)($this->resolveProject($projectId)['id'] ?? 'default');
        [$cl, $params] = $this->projectClause('t.project_id', $pid);
        $stmt = $this->db->prepare(
            "SELECT e.id, e.task_id, e.role_key, e.client, e.event_type, e.payload_json, e.created_at, t.title AS task_title
             FROM task_events e JOIN tasks t ON t.id = e.task_id
             WHERE {$cl} ORDER BY e.created_at DESC, e.id DESC LIMIT " . max(1, min(100, $limit))
        );
        $stmt->execute($params);
        $out = [];
        foreach ($stmt->fetchAll() as $e) {
            $payload = json_decode((string)($e['payload_json'] ?? ''), true);
            $payload = is_array($payload) ? $payload : [];
            $out[] = [
                'id'         => (int)$e['id'],
                'type'       => $e['event_type'],
                'message'    => self::eventMessage($e, $payload),
                'actor'      => ($e['role_key'] ?? '') !== '' ? $e['role_key'] : ($e['client'] ?: 'system'),
                'task_id'    => $e['task_id'],
                'created_at' => self::iso($e['created_at']),
            ];
        }
        return $out;
    }

    /**
     * Crea un sprint activo nuevo (número = último + 1) y cierra el activo anterior del proyecto.
     * Lanza InvalidArgumentException si el proyecto no existe.
     */
    public function startSprint(?string $projectId, string $name, string $goal = '', ?int $days = null, ?int $velocity = null): array
    {
        $project = $this->resolveProject($projectId);
        $pid = (string)($project['id'] ?? 'default');
        $name = trim($name);
        if (mb_strlen($name) > 200) {
            throw new \InvalidArgumentException('El nombre del sprint no puede superar 200 caracteres');
        }
        $result = [];
        Database::transaction(function (\PDO $pdo) use ($pid, $name, $goal, $days, $velocity, &$result) {
            $q = $pdo->prepare("SELECT COALESCE(MAX(number), 0) FROM sprints WHERE project_id = ?");
            $q->execute([$pid]);
            $number = (int)$q->fetchColumn() + 1;
            $closed = $pdo->prepare("SELECT number FROM sprints WHERE project_id = ? AND status = 'active'");
            $closed->execute([$pid]);
            $closedNumbers = array_map('intval', $closed->fetchAll(\PDO::FETCH_COLUMN));
            $pdo->prepare("UPDATE sprints SET status = 'closed', updated_at = CURRENT_TIMESTAMP WHERE project_id = ? AND status = 'active'")->execute([$pid]);
            $id = sprintf('SPRINT-%s-%02d', $pid, $number);
            $chk = $pdo->prepare("SELECT COUNT(*) FROM sprints WHERE id = ?");
            $chk->execute([$id]);
            if ((int)$chk->fetchColumn() > 0) {
                $id .= '-' . bin2hex(random_bytes(2));
            }
            $name = $name !== '' ? $name : "Sprint {$number}";
            $goal = trim($goal);
            $days = max(0, min(60, $days ?? 10));
            $velocity = max(1, min(500, $velocity ?? 20));
            // ends_at: fecha de cierre (UTC) para que los días restantes bajen solos con el calendario
            $pdo->prepare("INSERT INTO sprints (id, project_id, number, name, goal, days_remaining, velocity_points, status, ends_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, 'active', datetime('now', ?))")
                ->execute([$id, $pid, $number, $name, $goal, $days, $velocity, '+' . $days . ' days']);
            $result = [
                'id' => $id, 'project_id' => $pid, 'number' => $number, 'name' => $name, 'goal' => $goal,
                'days_remaining' => $days, 'velocity_points' => $velocity, 'status' => 'active',
                'closed_sprints' => $closedNumbers,
            ];
        });
        return $result;
    }

    public function getSprint(string $id): ?array
    {
        $stmt = $this->db->prepare("SELECT * FROM sprints WHERE id = ?");
        $stmt->execute([$id]);
        return $stmt->fetch() ?: null;
    }

    public function getActiveSprint(?string $projectId = null): ?array
    {
        $pid = $projectId ?: ($this->getActiveProject()['id'] ?? 'default');
        $stmt = $this->db->prepare("SELECT * FROM sprints WHERE project_id = ? AND status = 'active' ORDER BY number DESC LIMIT 1");
        $stmt->execute([$pid]);
        return $stmt->fetch() ?: null;
    }

    /**
     * Resumen ligero del tablero para vistas de solo lectura (contrato API ↔ MCP ↔ Vista).
     * Sin claves, rutas de disco, settings ni chat. Lanza InvalidArgumentException si el proyecto no existe.
     */
    public function getOverview(?string $projectId = null): array
    {
        $project = $this->resolveProject($projectId);
        $pid = (string)($project['id'] ?? 'default');

        // Sprint activo del proyecto (o el primero activo, como en getFullState)
        $sp = $this->db->prepare("SELECT * FROM sprints WHERE project_id = ? AND status = 'active' ORDER BY number DESC LIMIT 1");
        $sp->execute([$pid]);
        $sprintRow = $sp->fetch();
        $sp->closeCursor();

        // Columnas (sobre todas las historias del proyecto, no solo las 200 listadas)
        [$cl, $cp] = $this->projectClause('project_id', $pid);
        $cs = $this->db->prepare("SELECT status, COUNT(*) AS n, COALESCE(SUM(story_points), 0) AS pts FROM tasks WHERE {$cl} GROUP BY status");
        $cs->execute($cp);
        $columns = [
            'backlog'     => ['count' => 0, 'points' => 0],
            'en_progreso' => ['count' => 0, 'points' => 0],
            'revision'    => ['count' => 0, 'points' => 0],
            'completada'  => ['count' => 0, 'points' => 0],
        ];
        $total = 0;
        foreach ($cs->fetchAll() as $r) {
            if (isset($columns[$r['status']])) {
                $columns[$r['status']] = ['count' => (int)$r['n'], 'points' => (int)$r['pts']];
            }
            $total += (int)$r['pts'];
        }
        $done = $columns['completada']['points'];

        // Sin sprint activo en el proyecto → null (la Vista muestra «Sin sprint activo»)
        $sprint = $sprintRow ? [
            'number'          => (int)$sprintRow['number'],
            'name'            => $sprintRow['name'],
            'goal'            => self::clip($sprintRow['goal'] ?? '', 280),
            'days_remaining'  => self::sprintDaysLeft($sprintRow),
            'velocity_points' => (int)$sprintRow['velocity_points'],
            'points_done'     => $done,
            'points_total'    => $total,
            'progress_pct'    => $total > 0 ? (int)round($done * 100 / $total) : 0,
        ] : null;

        // Tamaño acotado: todas las no completadas + las 10 completadas más recientes (las columnas cuentan todo)
        $tasks = array_merge(
            $this->getCompactTasks($pid, ['status' => 'en_progreso'], 200),
            $this->getCompactTasks($pid, ['status' => 'revision'], 200),
            $this->getCompactTasks($pid, ['status' => 'backlog'], 200),
            $this->getCompactTasks($pid, ['status' => 'completada'], 10, true)
        );
        // Forma mínima por historia (el lock solo cuando existe; sin updated_at; título ≤ 64; rol abreviado)
        $tasks = array_map(static function (array $t): array {
            $t['title'] = self::clip($t['title'], 64);
            $t['role_name'] = trim(preg_split('/\s*[&,\/]\s*/u', (string)$t['role_name'])[0]);
            unset($t['updated_at']);
            foreach (['locked_by', 'locked_at'] as $k) {
                if ($t[$k] === null) {
                    unset($t[$k]);
                }
            }
            return $t;
        }, $tasks);

        // Quién trabaja ahora: historias en progreso con lock vigente
        $roleStmt = $this->db->query("SELECT id, name, avatar FROM roles");
        $roleMap = [];
        foreach ($roleStmt->fetchAll() as $r) {
            $roleMap[$r['id']] = $r;
        }
        $working = [];
        foreach ($tasks as $t) {
            if ($t['status'] === 'en_progreso' && !empty($t['locked_by'])) {
                $r = $roleMap[$t['locked_by']] ?? null;
                $working[] = [
                    'role_id'    => $t['locked_by'],
                    'name'       => $r['name'] ?? $t['locked_by'],
                    'avatar'     => $r['avatar'] ?? '🤖',
                    'task_id'    => $t['id'],
                    'task_title' => $t['title'],
                    'since'      => $t['locked_at'],
                ];
            }
        }

        // Cuentas de las últimas 24 h
        $since = gmdate('Y-m-d H:i:s', time() - 86400);
        $count = function (string $sql, array $params) {
            $st = $this->db->prepare($sql);
            $st->execute($params);
            return (int)$st->fetchColumn();
        };
        [$dcl, $dcp] = $this->projectClause('project_id', $pid);
        $sinceYesterday = [
            'completed'  => $count("SELECT COUNT(*) FROM tasks WHERE {$dcl} AND status = 'completada' AND updated_at >= ?", array_merge($dcp, [$since])),
            'to_review'  => $count("SELECT COUNT(*) FROM tasks WHERE {$dcl} AND status = 'revision' AND updated_at >= ?", array_merge($dcp, [$since])),
            'decisions'  => $count("SELECT COUNT(*) FROM decisions WHERE ({$dcl} OR project_id = 'default') AND created_at >= ?", array_merge($dcp, [$since])),
            'meetings'   => $count("SELECT COUNT(*) FROM meetings WHERE {$dcl} AND created_at >= ?", array_merge($dcp, [$since])),
        ];

        // Motor: modo plugin = ningún rol con motor listo y la IA local apagada
        $settings = $this->getAllSettings();
        $aiEngine = is_array($settings['ai_engine'] ?? null) ? $settings['ai_engine'] : [];
        $localAi = $this->getLocalAiState($settings);
        $providers = $this->llm->getProviders();
        $anyReady = false;
        foreach ($this->db->query("SELECT * FROM roles")->fetchAll() as $row) {
            if (!empty(EngineService::describe($row, $aiEngine, $providers, $localAi)['ready'])) {
                $anyReady = true;
                break;
            }
        }
        $localOn = !empty($localAi['enabled']);

        // Reuniones: forma mínima (sin created_at, título ≤ 70, nombre de rol abreviado, sin hora del turno)
        $meetings = array_map(static function (array $m): array {
            $m['title'] = self::clip($m['title'], 70);
            unset($m['created_at']);
            foreach ($m['last_turns'] as &$t) {
                $t['name'] = trim(preg_split('/\s*[&,\/]\s*/u', (string)$t['name'])[0]);
                unset($t['timestamp']);
            }
            unset($t);
            return $m;
        }, $this->getCompactMeetings($pid, 2, 1, 100));

        // Resumen de memoria nodular del proyecto
        $memStmt = $this->db->prepare("SELECT node_type, COUNT(*) as cnt FROM agent_memories WHERE project_id = ? AND is_active = 1 GROUP BY node_type");
        $memStmt->execute([$pid]);
        $memRows = $memStmt->fetchAll();
        $memSummary = ['total_active' => 0, 'by_type' => []];
        foreach ($memRows as $mr) {
            $memSummary['by_type'][$mr['node_type']] = (int)$mr['cnt'];
            $memSummary['total_active'] += (int)$mr['cnt'];
        }

        return [
            'success'         => true,
            'generated_at'    => gmdate('Y-m-d\TH:i:s\Z'),
            'project'         => ['id' => $pid, 'name' => $project['name'] ?? $pid],
            'projects'        => array_map(
                static fn(array $p): array => ['id' => (string)$p['id'], 'name' => (string)$p['name'], 'active' => (int)($p['active'] ?? 0) === 1],
                $this->getProjects()
            ),
            'sprint'          => $sprint,
            'columns'         => $columns,
            'tasks'           => $tasks,
            'working'         => $working,
            'meetings'        => $meetings,
            'decisions'       => $this->getCompactDecisions($pid, 5, 160),
            'events'          => $this->getEvents(15, $pid),
            'since_yesterday' => $sinceYesterday,
            'engine'          => ['plugin_mode' => !$anyReady && !$localOn, 'local_ai_enabled' => $localOn],
            'memories'        => $memSummary,
        ];
    }

    /**
     * Gestión de Memoria Nodular por Proyecto y Rol
     */
    public function getMemories(?string $projectId = null, ?string $roleId = null, ?string $nodeType = null, bool $activeOnly = false, int $limit = 50): array
    {
        $clauses = [];
        $params = [];

        // Si no se especifica proyecto, usar siempre el proyecto activo
        $pid = ($projectId !== null && $projectId !== '') ? $projectId : ($this->getActiveProject()['id'] ?? 'default');
        $clauses[] = 'project_id = ?';
        $params[] = $pid;

        if ($roleId !== null && $roleId !== '') {
            $clauses[] = '(role_id = ? OR role_id = \'all\')';
            $params[] = $roleId;
        }
        if ($nodeType !== null && $nodeType !== '') {
            $clauses[] = 'node_type = ?';
            $params[] = $nodeType;
        }
        if ($activeOnly) {
            $clauses[] = 'is_active = 1';
        }

        $where = $clauses ? 'WHERE ' . implode(' AND ', $clauses) : '';
        $sql = "SELECT * FROM agent_memories {$where} ORDER BY importance_score DESC, updated_at DESC LIMIT " . max(1, min(200, $limit));
        $stmt = $this->db->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();
        return array_map(function ($r) {
            $r['importance_score'] = (int)$r['importance_score'];
            $r['is_active'] = (int)$r['is_active'];
            return $r;
        }, $rows ?: []);
    }

    public function getMemory(string $id): ?array
    {
        $stmt = $this->db->prepare("SELECT * FROM agent_memories WHERE id = ?");
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) return null;
        $row['importance_score'] = (int)$row['importance_score'];
        $row['is_active'] = (int)$row['is_active'];
        return $row;
    }

    public function saveMemory(array $data, bool $allowProjectMove = false): ?array
    {
        $id = trim((string)($data['id'] ?? ''));
        if ($id === '') {
            $id = 'MEM-' . strtoupper(substr(bin2hex(random_bytes(4)), 0, 8));
        } elseif (!preg_match('/^[A-Za-z0-9_-]{1,80}$/', $id)) {
            throw new \InvalidArgumentException('El id de la memoria solo admite letras, números, guiones y guion bajo (máx. 80).');
        }

        // Sin project_id usa el proyecto activo
        $projectId = trim((string)($data['project_id'] ?? ''));
        if ($projectId === '') {
            $active = $this->getActiveProject();
            $projectId = (string)($active['id'] ?? 'default');
        }

        // Valida que el proyecto exista
        if (!$this->projectExists($projectId)) {
            throw new \InvalidArgumentException("El proyecto '{$projectId}' no existe");
        }

        // Un id existente solo se actualiza dentro de su propio proyecto (no se «mueve» la memoria de otro)
        $existing = $this->getMemory($id);
        if ($existing && !$allowProjectMove && (string)$existing['project_id'] !== $projectId) {
            throw new \InvalidArgumentException("La memoria '{$id}' pertenece a otro proyecto.");
        }

        // Valida que el rol exista o sea 'all'
        $roleId = trim((string)($data['role_id'] ?? 'all'));
        if ($roleId === '') $roleId = 'all';
        if ($roleId !== 'all') {
            if (!$this->roleExists($roleId)) {
                throw new \InvalidArgumentException("El rol '{$roleId}' no existe");
            }
        }

        $validTypes = ['progress', 'decision', 'learning', 'scratchpad', 'domain'];
        $nodeType = trim((string)($data['node_type'] ?? 'progress'));
        if (!in_array($nodeType, $validTypes, true)) {
            $nodeType = 'progress';
        }

        // Límites: título ≤ 200 caracteres, contenido ≤ 4000
        $title = trim((string)($data['title'] ?? ''));
        if ($title === '') {
            throw new \InvalidArgumentException('El título de la memoria es obligatorio.');
        }
        if (mb_strlen($title) > 200) {
            throw new \InvalidArgumentException('El título no puede superar los 200 caracteres.');
        }

        $contentText = trim((string)($data['content_text'] ?? $data['content'] ?? ''));
        if ($contentText === '') {
            throw new \InvalidArgumentException('El contenido de la memoria es obligatorio.');
        }
        if (mb_strlen($contentText) > 4000) {
            throw new \InvalidArgumentException('El contenido no puede superar los 4000 caracteres.');
        }

        $importance = isset($data['importance_score']) ? max(1, min(10, (int)$data['importance_score'])) : (isset($data['importance']) ? max(1, min(10, (int)$data['importance'])) : 5);

        // is_active con filter_var(FILTER_VALIDATE_BOOLEAN)
        $isActive = 1;
        if (array_key_exists('is_active', $data)) {
            $b = filter_var($data['is_active'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
            $isActive = ($b === null) ? (!empty($data['is_active']) ? 1 : 0) : ($b ? 1 : 0);
        }

        $stmt = $this->db->prepare(
            "INSERT INTO agent_memories (id, project_id, role_id, node_type, title, content_text, importance_score, is_active, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(id) DO UPDATE SET
                project_id = excluded.project_id,
                role_id = excluded.role_id,
                node_type = excluded.node_type,
                title = excluded.title,
                content_text = excluded.content_text,
                importance_score = excluded.importance_score,
                is_active = excluded.is_active,
                updated_at = CURRENT_TIMESTAMP"
        );
        $stmt->execute([$id, $projectId, $roleId, $nodeType, $title, $contentText, $importance, $isActive]);

        return $this->getMemory($id);
    }

    public function toggleMemory(string $id, mixed $active = null): ?array
    {
        $existing = $this->getMemory($id);
        if (!$existing) {
            return null;
        }
        if ($active !== null) {
            $b = filter_var($active, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
            $newActive = ($b === null) ? (!empty($active) ? 1 : 0) : ($b ? 1 : 0);
        } else {
            $newActive = $existing['is_active'] ? 0 : 1;
        }
        $stmt = $this->db->prepare("UPDATE agent_memories SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?");
        $stmt->execute([$newActive, $id]);
        return $this->getMemory($id);
    }

    public function deleteMemory(string $id): bool
    {
        $stmt = $this->db->prepare("DELETE FROM agent_memories WHERE id = ?");
        $stmt->execute([$id]);
        return $stmt->rowCount() > 0;
    }

    public function getCompactMemoriesForPrompt(string $projectId, string $roleId, int $maxChars = 1500): string
    {
        $sql = "SELECT node_type, title, content_text, importance_score FROM agent_memories 
                WHERE project_id = ? AND (role_id = ? OR role_id = 'all') AND is_active = 1 
                ORDER BY importance_score DESC, updated_at DESC LIMIT 10";
        $stmt = $this->db->prepare($sql);
        $stmt->execute([$projectId, $roleId]);
        $rows = $stmt->fetchAll();
        if (empty($rows)) {
            return '';
        }

        $lines = [];
        $totalLen = 0;
        foreach ($rows as $r) {
            $t = self::clip($r['title'], 60);
            $c = self::clip(preg_replace('/\s+/', ' ', $r['content_text']), 180);
            $line = "• [{$r['node_type']}] {$t}: {$c}";
            if ($totalLen + strlen($line) + 2 > $maxChars) {
                break;
            }
            $lines[] = $line;
            $totalLen += strlen($line) + 2;
        }

        if (empty($lines)) {
            return '';
        }
        return "[MEMORIA NODULAR DEL PROYECTO ({$projectId})]\n" . implode("\n", $lines);
    }

    // ------------------------------------------------------------------
    // Coordinación multi-agente: siguiente historia desbloqueada, búsqueda global,
    // heartbeats, handoffs estructurados y reservas de archivos (file leases)
    // ------------------------------------------------------------------

    /** Siguiente historia en backlog sin dependencias pendientes, ordenada por prioridad y antigüedad. */
    public function getNextUnblockedTask(?string $projectId = null, ?string $role = null): array
    {
        $pid = (string)($this->resolveProject($projectId)['id'] ?? 'default');
        [$cl, $params] = $this->projectClause('project_id', $pid);

        $statusStmt = $this->db->prepare("SELECT id, status FROM tasks WHERE {$cl}");
        $statusStmt->execute($params);
        $statusMap = [];
        foreach ($statusStmt->fetchAll() as $sr) {
            $statusMap[(string)$sr['id']] = (string)$sr['status'];
        }

        $sql = "SELECT id, title, priority, story_points, assigned_to, user_story, dod, depends_on_json, handoff_json, created_at
                FROM tasks WHERE {$cl} AND status = 'backlog'";
        $qParams = $params;
        if ($role !== null && trim($role) !== '') {
            $sql .= " AND assigned_to = ?";
            $qParams[] = trim($role);
        }
        $sql .= " ORDER BY CASE priority WHEN 'critica' THEN 0 WHEN 'alta' THEN 1 WHEN 'media' THEN 2 ELSE 3 END, created_at ASC, rowid ASC";
        $stmt = $this->db->prepare($sql);
        $stmt->execute($qParams);

        $blockedCount = 0;
        $next = null;
        foreach ($stmt->fetchAll() as $r) {
            $deps = json_decode((string)($r['depends_on_json'] ?? '[]'), true) ?: [];
            $unmet = [];
            foreach ($deps as $depId) {
                $st = $statusMap[$depId] ?? null;
                if ($st !== null && $st !== 'completada') {
                    $unmet[] = $depId;
                }
            }
            if (!empty($unmet)) {
                $blockedCount++;
                continue;
            }
            if ($next === null) {
                $next = [
                    'id'           => $r['id'],
                    'title'        => $r['title'],
                    'priority'     => $r['priority'],
                    'story_points' => (int)$r['story_points'],
                    'assigned_to'  => $r['assigned_to'],
                    'user_story'   => self::clip($r['user_story'] ?? '', 280),
                    'dod'          => self::clip($r['dod'] ?? '', 280),
                    'depends_on'   => $deps,
                    'handoff'      => json_decode((string)($r['handoff_json'] ?? 'null'), true),
                ];
            }
        }

        return [
            'project_id'    => $pid,
            'role'          => $role !== null && trim($role) !== '' ? trim($role) : null,
            'task'          => $next,
            'blocked_count' => $blockedCount,
        ];
    }

    /** Búsqueda transversal en historias, memorias, decisiones (ADR) y reuniones. */
    public function searchBoard(string $query, string $scope = 'all', ?string $projectId = null, int $limit = 15): array
    {
        $q = trim($query);
        $limit = max(1, min(50, $limit));
        $pid = (string)($this->resolveProject($projectId)['id'] ?? 'default');
        $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q) . '%';
        $scopes = $scope === 'all' ? ['tasks', 'memories', 'decisions', 'meetings'] : [$scope];
        $results = [];

        if (in_array('tasks', $scopes, true)) {
            [$cl, $p] = $this->projectClause('project_id', $pid);
            $stmt = $this->db->prepare(
                "SELECT id, title, status, priority, assigned_to, user_story, description, updated_at
                 FROM tasks WHERE {$cl}
                   AND (id LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\' OR user_story LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR dod LIKE ? ESCAPE '\\')
                 ORDER BY updated_at DESC LIMIT ?"
            );
            $stmt->execute([...$p, $like, $like, $like, $like, $like, $limit]);
            foreach ($stmt->fetchAll() as $r) {
                $results[] = [
                    'kind'    => 'task',
                    'id'      => $r['id'],
                    'title'   => self::clip($r['title'], 140),
                    'snippet' => self::clip(($r['user_story'] ?: $r['description'] ?: ''), 200),
                    'meta'    => ['status' => $r['status'], 'priority' => $r['priority'], 'assigned_to' => $r['assigned_to']],
                ];
            }
        }

        if (in_array('memories', $scopes, true)) {
            $stmt = $this->db->prepare(
                "SELECT id, title, node_type, role_id, content_text, importance_score, updated_at
                 FROM agent_memories WHERE project_id = ? AND is_active = 1
                   AND (title LIKE ? ESCAPE '\\' OR content_text LIKE ? ESCAPE '\\')
                 ORDER BY importance_score DESC, updated_at DESC LIMIT ?"
            );
            $stmt->execute([$pid, $like, $like, $limit]);
            foreach ($stmt->fetchAll() as $r) {
                $results[] = [
                    'kind'    => 'memory',
                    'id'      => $r['id'],
                    'title'   => self::clip($r['title'], 140),
                    'snippet' => self::clip($r['content_text'], 200),
                    'meta'    => ['node_type' => $r['node_type'], 'role_id' => $r['role_id'], 'importance' => (int)$r['importance_score']],
                ];
            }
        }

        if (in_array('decisions', $scopes, true)) {
            [$cl, $p] = $this->projectClause('project_id', $pid);
            $stmt = $this->db->prepare(
                "SELECT id, code, title, context, decision, status, created_at
                 FROM decisions WHERE {$cl}
                   AND (id LIKE ? ESCAPE '\\' OR code LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\' OR context LIKE ? ESCAPE '\\' OR decision LIKE ? ESCAPE '\\')
                 ORDER BY created_at DESC LIMIT ?"
            );
            $stmt->execute([...$p, $like, $like, $like, $like, $like, $limit]);
            foreach ($stmt->fetchAll() as $r) {
                $results[] = [
                    'kind'    => 'decision',
                    'id'      => $r['id'],
                    'title'   => self::clip(($r['code'] ? "{$r['code']}: " : '') . $r['title'], 140),
                    'snippet' => self::clip($r['decision'] ?: $r['context'] ?: '', 200),
                    'meta'    => ['status' => $r['status']],
                ];
            }
        }

        if (in_array('meetings', $scopes, true)) {
            [$cl, $p] = $this->projectClause('project_id', $pid);
            $stmt = $this->db->prepare(
                "SELECT id, title, type, resolution, created_at
                 FROM meetings WHERE {$cl}
                   AND (id LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\' OR resolution LIKE ? ESCAPE '\\')
                 ORDER BY created_at DESC LIMIT ?"
            );
            $stmt->execute([...$p, $like, $like, $like, $limit]);
            foreach ($stmt->fetchAll() as $r) {
                $results[] = [
                    'kind'    => 'meeting',
                    'id'      => $r['id'],
                    'title'   => self::clip($r['title'], 140),
                    'snippet' => self::clip($r['resolution'] ?? '', 200),
                    'meta'    => ['type' => $r['type']],
                ];
            }
        }

        return [
            'project_id' => $pid,
            'query'      => $q,
            'scope'      => $scope,
            'count'      => count($results),
            'results'    => array_slice($results, 0, $limit),
        ];
    }

    /** Renueva el lock activo de una historia (TTL 30 min) y extiende sus file_leases activos. */
    public function heartbeatTask(string $id, string $roleKey, string $client = 'mcp'): array
    {
        return Database::transaction(function (PDO $pdo) use ($id, $roleKey, $client) {
            $stmt = $pdo->prepare("SELECT id, status, locked_by, locked_at FROM tasks WHERE id = ?");
            $stmt->execute([$id]);
            $task = $stmt->fetch();
            $stmt->closeCursor();
            if (!$task) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            if (($task['status'] ?? '') !== 'en_progreso') {
                return ['success' => false, 'error' => "Solo se puede renovar heartbeat de historias en_progreso (estado actual: {$task['status']}).", 'code' => 409];
            }
            if (!empty($task['locked_by']) && $task['locked_by'] !== $roleKey) {
                $lockedAt = self::utcTimestamp($task['locked_at'] ?? null) ?? time();
                if ((time() - $lockedAt) < 1800) {
                    return ['success' => false, 'error' => "La historia está bloqueada por el rol: {$task['locked_by']}", 'code' => 409];
                }
            }

            $pdo->prepare("UPDATE tasks SET locked_by = ?, locked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                ->execute([$roleKey, $id]);

            $newExpiry = gmdate('Y-m-d H:i:s', time() + 3600);
            $lStmt = $pdo->prepare("UPDATE file_leases SET expires_at = ? WHERE task_id = ? AND role_key = ?");
            $lStmt->execute([$newExpiry, $id, $roleKey]);
            $leasesRenewed = $lStmt->rowCount();

            return [
                'success'        => true,
                'task_id'        => $id,
                'locked_by'      => $roleKey,
                'ttl_seconds'    => 1800,
                'leases_renewed' => $leasesRenewed,
            ];
        });
    }

    /** Registra un contrato de traspaso estructurado (handoff), libera lock y leases de archivos. */
    public function handoffTask(string $id, string $fromRole, array $data, string $client = 'mcp'): array
    {
        return Database::transaction(function (PDO $pdo) use ($id, $fromRole, $data, $client) {
            $stmt = $pdo->prepare("SELECT * FROM tasks WHERE id = ?");
            $stmt->execute([$id]);
            $task = $stmt->fetch();
            $stmt->closeCursor();
            if (!$task) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            if (!empty($task['locked_by']) && $task['locked_by'] !== $fromRole) {
                $lockedAt = self::utcTimestamp($task['locked_at'] ?? null) ?? time();
                if ((time() - $lockedAt) < 1800) {
                    return ['success' => false, 'error' => "La historia está bloqueada por el rol: {$task['locked_by']}", 'code' => 409];
                }
            }

            $toRole = !empty($data['to_role']) ? trim((string)$data['to_role']) : null;
            $handoff = [
                'from_role'         => $fromRole,
                'to_role'           => $toRole,
                'completed'         => $data['completed'],
                'remaining'         => $data['remaining'],
                'files_touched'     => $data['files_touched'] ?? [],
                'contracts_changed' => $data['contracts_changed'] ?? [],
                'commands_verified' => $data['commands_verified'] ?? [],
                'open_risks'        => $data['open_risks'] ?? [],
                'handed_off_at'     => gmdate('Y-m-d\TH:i:s\Z'),
            ];

            $newAssignee = $toRole ?? (string)$task['assigned_to'];
            $gitMetaJson = $task['git_meta_json'] ?? null;
            if (!empty($data['git_meta']) && is_array($data['git_meta'])) {
                $existingGit = json_decode((string)$gitMetaJson, true) ?: [];
                $gitMetaJson = json_encode(array_merge($existingGit, $data['git_meta']), JSON_UNESCAPED_UNICODE);
            }

            $uStmt = $pdo->prepare(
                "UPDATE tasks SET handoff_json = ?, git_meta_json = ?, assigned_to = ?, locked_by = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
            );
            $uStmt->execute([json_encode($handoff, JSON_UNESCAPED_UNICODE), $gitMetaJson, $newAssignee, $id]);

            $pdo->prepare("DELETE FROM file_leases WHERE task_id = ?")->execute([$id]);

            $eStmt = $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'task_handoff', ?)");
            $eStmt->execute([$id, $fromRole, $client, json_encode($handoff, JSON_UNESCAPED_UNICODE)]);

            $commentLines = [
                "🤝 Handoff de {$fromRole}" . ($toRole ? " → {$toRole}" : ''),
                "Hecho: {$handoff['completed']}",
                "Pendiente: {$handoff['remaining']}",
            ];
            if (!empty($handoff['open_risks'])) {
                $commentLines[] = 'Riesgos: ' . implode('; ', $handoff['open_risks']);
            }
            $cStmt = $pdo->prepare("INSERT INTO comments (id, task_id, author_role, author_name, avatar, content) VALUES (?, ?, ?, ?, ?, ?)");
            $cStmt->execute(['COM-' . uniqid('', true), $id, $fromRole, $fromRole, '🤝', implode("\n", $commentLines)]);

            return [
                'success'     => true,
                'task_id'     => $id,
                'assigned_to' => $newAssignee,
                'handoff'     => $handoff,
            ];
        });
    }

    private static function normalizeLeasePath(string $path): string
    {
        $p = str_replace('\\', '/', trim($path));
        $p = preg_replace('#/+#', '/', $p) ?? $p;
        return ltrim($p, './');
    }

    /** Lista reservas activas de archivos (limpia primero las expiradas). */
    public function listFileLeases(?string $projectId = null, ?string $taskId = null): array
    {
        $pid = (string)($this->resolveProject($projectId)['id'] ?? 'default');
        $now = gmdate('Y-m-d H:i:s');
        $this->db->prepare("DELETE FROM file_leases WHERE expires_at <= ?")->execute([$now]);

        $sql = "SELECT id, project_id, task_id, role_key, file_path, branch, worktree_path, expires_at, created_at
                FROM file_leases WHERE project_id = ?";
        $params = [$pid];
        if ($taskId !== null && trim($taskId) !== '') {
            $sql .= " AND task_id = ?";
            $params[] = trim($taskId);
        }
        $sql .= " ORDER BY file_path ASC";
        $stmt = $this->db->prepare($sql);
        $stmt->execute($params);
        $leases = [];
        foreach ($stmt->fetchAll() as $r) {
            $leases[] = [
                'task_id'       => $r['task_id'],
                'role_key'      => $r['role_key'],
                'file_path'     => $r['file_path'],
                'branch'        => $r['branch'] ?: null,
                'worktree_path' => $r['worktree_path'] ?: null,
                'expires_at'    => self::iso($r['expires_at']),
            ];
        }
        return ['project_id' => $pid, 'count' => count($leases), 'leases' => $leases];
    }

    /** Reserva archivos para una historia evitando colisiones entre agentes en paralelo. */
    public function reserveFiles(string $taskId, string $roleKey, array $files, int $ttlMinutes = 60, ?string $branch = null, ?string $worktreePath = null, string $client = 'mcp'): array
    {
        $ttlMinutes = max(5, min(240, $ttlMinutes));
        $normalized = [];
        foreach ($files as $f) {
            $np = self::normalizeLeasePath((string)$f);
            if ($np !== '' && !in_array($np, $normalized, true)) {
                $normalized[] = $np;
            }
        }
        if (empty($normalized)) {
            return ['success' => false, 'error' => 'files debe contener al menos una ruta de archivo válida', 'code' => 422];
        }

        return Database::transaction(function (PDO $pdo) use ($taskId, $roleKey, $normalized, $ttlMinutes, $branch, $worktreePath, $client) {
            $stmt = $pdo->prepare("SELECT id, project_id, git_meta_json FROM tasks WHERE id = ?");
            $stmt->execute([$taskId]);
            $task = $stmt->fetch();
            $stmt->closeCursor();
            if (!$task) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            $pid = (string)($task['project_id'] ?: 'default');
            $now = gmdate('Y-m-d H:i:s');
            $expiresAt = gmdate('Y-m-d H:i:s', time() + ($ttlMinutes * 60));

            // Purgar expirados
            $pdo->prepare("DELETE FROM file_leases WHERE expires_at <= ?")->execute([$now]);

            // Detectar conflictos con otras historias del mismo proyecto
            $placeholders = implode(',', array_fill(0, count($normalized), '?'));
            $cStmt = $pdo->prepare(
                "SELECT file_path, task_id, role_key, expires_at FROM file_leases
                 WHERE project_id = ? AND file_path IN ({$placeholders}) AND task_id != ?"
            );
            $cStmt->execute([$pid, ...$normalized, $taskId]);
            $conflicts = $cStmt->fetchAll();
            if (!empty($conflicts)) {
                $details = array_map(
                    fn($c) => "{$c['file_path']} (reservado por {$c['task_id']} / {$c['role_key']})",
                    $conflicts
                );
                return [
                    'success'   => false,
                    'error'     => 'Conflicto de reserva de archivos: ' . implode(', ', $details),
                    'conflicts' => $conflicts,
                    'code'      => 409,
                ];
            }

            $upsert = $pdo->prepare(
                "INSERT INTO file_leases (project_id, task_id, role_key, file_path, branch, worktree_path, expires_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(project_id, file_path) DO UPDATE SET
                   task_id = excluded.task_id,
                   role_key = excluded.role_key,
                   branch = COALESCE(excluded.branch, file_leases.branch),
                   worktree_path = COALESCE(excluded.worktree_path, file_leases.worktree_path),
                   expires_at = excluded.expires_at"
            );
            foreach ($normalized as $fp) {
                $upsert->execute([$pid, $taskId, $roleKey, $fp, $branch, $worktreePath, $expiresAt]);
            }

            if ($branch !== null || $worktreePath !== null) {
                $gitMeta = json_decode((string)($task['git_meta_json'] ?? ''), true) ?: [];
                if ($branch !== null) $gitMeta['branch'] = $branch;
                if ($worktreePath !== null) $gitMeta['worktree_path'] = $worktreePath;
                $pdo->prepare("UPDATE tasks SET git_meta_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                    ->execute([json_encode($gitMeta, JSON_UNESCAPED_UNICODE), $taskId]);
            }

            return [
                'success'    => true,
                'task_id'    => $taskId,
                'role_key'   => $roleKey,
                'reserved'   => $normalized,
                'expires_at' => self::iso($expiresAt),
            ];
        });
    }

    /** Libera las reservas de archivos de una historia (todas o una lista específica). */
    public function releaseFileLeases(string $taskId, ?array $files = null): array
    {
        return Database::transaction(function (PDO $pdo) use ($taskId, $files) {
            if (is_array($files) && !empty($files)) {
                $normalized = array_values(array_filter(array_map([self::class, 'normalizeLeasePath'], $files)));
                if (empty($normalized)) {
                    return ['success' => true, 'task_id' => $taskId, 'released' => 0];
                }
                $placeholders = implode(',', array_fill(0, count($normalized), '?'));
                $stmt = $pdo->prepare("DELETE FROM file_leases WHERE task_id = ? AND file_path IN ({$placeholders})");
                $stmt->execute([$taskId, ...$normalized]);
                return ['success' => true, 'task_id' => $taskId, 'released' => $stmt->rowCount()];
            }
            $stmt = $pdo->prepare("DELETE FROM file_leases WHERE task_id = ?");
            $stmt->execute([$taskId]);
            return ['success' => true, 'task_id' => $taskId, 'released' => $stmt->rowCount()];
        });
    }

    /** Plan Approval Gate: registra el plan técnico previo a la implementación. */
    public function submitPlan(string $id, string $roleKey, array $planData, string $client = 'mcp'): array
    {
        return Database::transaction(function (PDO $pdo) use ($id, $roleKey, $planData, $client) {
            $stmt = $pdo->prepare("SELECT id, status, locked_by, locked_at FROM tasks WHERE id = ?");
            $stmt->execute([$id]);
            $task = $stmt->fetch();
            $stmt->closeCursor();
            if (!$task) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            if (!empty($task['locked_by']) && $task['locked_by'] !== $roleKey) {
                $lockedAt = self::utcTimestamp($task['locked_at'] ?? null) ?? time();
                if ((time() - $lockedAt) < 1800) {
                    return ['success' => false, 'error' => "La historia está bloqueada por el rol: {$task['locked_by']}", 'code' => 409];
                }
            }
            $plan = [
                'status'         => 'pending',
                'submitted_by'   => $roleKey,
                'submitted_at'   => gmdate('Y-m-d\TH:i:s\Z'),
                'summary'        => $planData['summary'],
                'steps'          => $planData['steps'] ?? [],
                'files_to_touch' => $planData['files_to_touch'] ?? [],
                'risks'          => $planData['risks'] ?? [],
                'reviewed_by'    => null,
                'reviewed_at'    => null,
                'review_notes'   => null,
            ];
            $pdo->prepare("UPDATE tasks SET plan_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                ->execute([json_encode($plan, JSON_UNESCAPED_UNICODE), $id]);
            $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'plan_submitted', ?)")
                ->execute([$id, $roleKey, $client, json_encode($plan, JSON_UNESCAPED_UNICODE)]);
            return ['success' => true, 'task_id' => $id, 'plan' => $plan];
        });
    }

    /** Plan Approval Gate: aprueba o solicita cambios sobre el plan registrado. */
    public function approvePlan(string $id, string $decision, string $reviewerRole, string $notes = '', string $client = 'mcp'): array
    {
        return Database::transaction(function (PDO $pdo) use ($id, $decision, $reviewerRole, $notes, $client) {
            $stmt = $pdo->prepare("SELECT id, plan_json FROM tasks WHERE id = ?");
            $stmt->execute([$id]);
            $task = $stmt->fetch();
            $stmt->closeCursor();
            if (!$task) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            $plan = json_decode((string)($task['plan_json'] ?? 'null'), true);
            if (!is_array($plan) || empty($plan['summary'])) {
                return ['success' => false, 'error' => "La historia {$id} no tiene un plan registrado (usa submit_plan primero).", 'code' => 409];
            }
            $plan['status'] = $decision === 'approve' ? 'approved' : 'changes_requested';
            $plan['reviewed_by'] = $reviewerRole;
            $plan['reviewed_at'] = gmdate('Y-m-d\TH:i:s\Z');
            $plan['review_notes'] = $notes !== '' ? $notes : null;

            $pdo->prepare("UPDATE tasks SET plan_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                ->execute([json_encode($plan, JSON_UNESCAPED_UNICODE), $id]);
            $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'plan_reviewed', ?)")
                ->execute([$id, $reviewerRole, $client, json_encode(['decision' => $decision, 'notes' => $notes], JSON_UNESCAPED_UNICODE)]);
            return ['success' => true, 'task_id' => $id, 'plan' => $plan];
        });
    }

    /** Vincula metadatos Git/GitHub (rama, worktree, PR, issue, commit) a una historia. */
    public function linkGitMeta(string $id, array $gitMeta, ?string $roleKey = null, string $client = 'mcp'): array
    {
        return Database::transaction(function (PDO $pdo) use ($id, $gitMeta, $roleKey, $client) {
            $stmt = $pdo->prepare("SELECT id, git_meta_json FROM tasks WHERE id = ?");
            $stmt->execute([$id]);
            $task = $stmt->fetch();
            $stmt->closeCursor();
            if (!$task) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            $existing = json_decode((string)($task['git_meta_json'] ?? ''), true) ?: [];
            $merged = array_merge($existing, $gitMeta);
            $merged['updated_at'] = gmdate('Y-m-d\TH:i:s\Z');

            $pdo->prepare("UPDATE tasks SET git_meta_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                ->execute([json_encode($merged, JSON_UNESCAPED_UNICODE), $id]);
            $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'git_linked', ?)")
                ->execute([$id, $roleKey, $client, json_encode($gitMeta, JSON_UNESCAPED_UNICODE)]);
            return ['success' => true, 'task_id' => $id, 'git_meta' => $merged];
        });
    }

    /** Registra telemetría de tokens/costo reportada por un cliente MCP externo en ai_token_usage. */
    public function recordExternalUsage(array $u): array
    {
        $role = trim((string)($u['role_key'] ?? $u['agent_role'] ?? 'mcp_agent'));
        $taskId = isset($u['task_id']) && trim((string)$u['task_id']) !== '' ? trim((string)$u['task_id']) : null;
        $provider = trim((string)($u['provider'] ?? 'external'));
        $model = trim((string)($u['model'] ?? 'unknown'));
        $inTokens = max(0, (int)($u['input_tokens'] ?? 0));
        $outTokens = max(0, (int)($u['output_tokens'] ?? 0));
        $totalTokens = max($inTokens + $outTokens, (int)($u['total_tokens'] ?? 0));
        $cost = max(0.0, (float)($u['estimated_cost_usd'] ?? 0.0));
        $source = trim((string)($u['context_source'] ?? 'mcp')) ?: 'mcp';

        $activeProj = $this->getActiveProject();
        $pid = (string)($activeProj['id'] ?? 'default');
        $spStmt = $this->db->prepare("SELECT id FROM sprints WHERE project_id = ? AND status = 'active' ORDER BY number DESC LIMIT 1");
        $spStmt->execute([$pid]);
        $sprintId = (string)($spStmt->fetchColumn() ?: 'default');

        $stmt = $this->db->prepare(
            "INSERT INTO ai_token_usage (agent_role, task_id, sprint_id, provider, model, input_tokens, output_tokens, total_tokens, estimated_cost_usd, context_source)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        );
        $stmt->execute([$role, $taskId, $sprintId, $provider, $model, $inTokens, $outTokens, $totalTokens, $cost, $source]);

        return [
            'id'                 => (int)$this->db->lastInsertId(),
            'sprint_id'          => $sprintId,
            'task_id'            => $taskId,
            'agent_role'         => $role,
            'provider'           => $provider,
            'model'              => $model,
            'total_tokens'       => $totalTokens,
            'estimated_cost_usd' => $cost,
        ];
    }
}