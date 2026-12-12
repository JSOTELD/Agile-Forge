<?php
/**
 * AgileForge - Vistas de lectura del tablero: estado completo para la UI, consultas compactas para el MCP y resumen para la Vista.
 * Trait extraído de Repository.php (B-13). Lo usa solo la clase Repository y accede a su estado ($this->db, $this->llm).
 */

declare(strict_types=1);

namespace AgileForge;

use AgileForge\Services\EngineService;
use AgileForge\Services\LlmService;
use PDO;

trait RepositoryReadModels
{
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
}
