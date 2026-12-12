<?php
/**
 * AgileForge - Vistas de lectura del tablero: consultas compactas para el MCP, eventos y resumen para la Vista.
 * Trait extraído de Repository.php (B-13). Lo usa solo la clase Repository y accede a su estado ($this->db, $this->llm).
 */

declare(strict_types=1);

namespace AgileForge;

use AgileForge\Services\EngineService;

trait RepositoryReadModels
{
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
                       t.locked_by, t.locked_at, t.locked_agent, t.depends_on_json, t.handoff_json, t.plan_json, t.updated_at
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
                'locked_agent' => ($r['locked_agent'] ?? '') !== '' ? $r['locked_agent'] : null,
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
            foreach (['locked_by', 'locked_at', 'locked_agent'] as $k) {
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
