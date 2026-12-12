<?php
/**
 * AgileForge - Estado completo del tablero para la UI web (getFullState) y sus auxiliares.
 * Trait separado de RepositoryReadModels (B-13). Lo usa solo la clase Repository y accede a su estado ($this->db, $this->llm).
 * Sin constantes: los traits no admiten constantes antes de PHP 8.2.
 */

declare(strict_types=1);

namespace AgileForge;

use AgileForge\Services\EngineService;

trait RepositoryFullState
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
                'locked_agent'    => Bootstrap::visibleAgent($row['locked_agent'] ?? null),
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
                    'locked_agent'    => Bootstrap::visibleAgent($row['locked_agent'] ?? null),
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
}
