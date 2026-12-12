<?php
/**
 * AgileForge - Coordinación multi-agente: siguiente historia, búsqueda, heartbeats, handoffs, file leases, planes, git y uso externo.
 * Trait extraído de Repository.php (B-13). Lo usa solo la clase Repository y accede a su estado ($this->db, $this->llm).
 */

declare(strict_types=1);

namespace AgileForge;

use AgileForge\Services\EngineService;
use AgileForge\Services\LlmService;
use PDO;

trait RepositoryCoordination
{
    // ------------------------------------------------------------------
    // Coordinación multi-agente: siguiente historia desbloqueada, búsqueda global,
    // heartbeats, handoffs estructurados y reservas de archivos (file leases)
    // ------------------------------------------------------------------

    /** Siguiente historia libre (backlog, o en_progreso huérfana: sin lock o con lock vencido) sin dependencias pendientes, por prioridad y antigüedad. */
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

        $sql = "SELECT id, title, priority, story_points, assigned_to, user_story, dod, depends_on_json, handoff_json, created_at,
                       COALESCE(budget_usd, 0) AS budget_usd
                FROM tasks WHERE {$cl} AND (status = 'backlog'
                    OR (status = 'en_progreso' AND (locked_by IS NULL OR locked_by = '' OR locked_at < datetime('now', '-30 minutes'))))";
        $qParams = $params;
        if ($role !== null && trim($role) !== '') {
            $sql .= " AND assigned_to = ?";
            $qParams[] = trim($role);
        }
        $sql .= " ORDER BY CASE priority WHEN 'critica' THEN 0 WHEN 'alta' THEN 1 WHEN 'media' THEN 2 ELSE 3 END, created_at ASC, rowid ASC";
        $stmt = $this->db->prepare($sql);
        $stmt->execute($qParams);

        $blockedCount = 0;
        $budgetBlocked = 0;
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
            // Historia con su presupuesto agotado: no se puede tomar (claim daría 409), así que se salta
            if ($next === null && (float)$r['budget_usd'] > 0) {
                $b = $this->budgetStatus((string)$r['id']);
                if ($b !== null && ($b['task']['state'] ?? '') === 'exceeded') {
                    $budgetBlocked++;
                    continue;
                }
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
            'budget_blocked_count' => $budgetBlocked,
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

    /**
     * ¿Choca la petición con el lock vigente de la historia? Devuelve el mensaje de error o null si puede seguir.
     * Un lock vence a los 30 min. Otro rol choca siempre; dentro del mismo rol choca un agente distinto del que
     * tomó la historia (varios directores IA del mismo rol a la vez). El panel web (humano) no queda bloqueado por agente.
     */
    public static function lockConflict(array $task, string $roleKey, ?string $agentId, string $client): ?string
    {
        if (empty($task['locked_by'])) {
            return null;
        }
        // Sin fecha de lock no hay forma de saber cuándo vence: se trata como vencido (no bloquea para siempre)
        $lockedAt = self::utcTimestamp($task['locked_at'] ?? null) ?? 0;
        if ((time() - $lockedAt) >= 1800) {
            return null;
        }
        // Qué puede hacer el agente: esperar a que caduque o tomar otra historia
        $left = max(1, (int)ceil((1800 - (time() - $lockedAt)) / 60));
        $hint = $client === 'web'
            ? " El lock caduca en {$left} min."
            : " El lock caduca en {$left} min; mientras, toma otra con claim_next_task.";
        if ($task['locked_by'] !== $roleKey) {
            return "La historia está bloqueada por el rol: {$task['locked_by']}." . $hint
                . ($roleKey === '' ? ' Si eres el agente que la tomó, indica role_key.' : '');
        }
        $holder = trim((string)($task['locked_agent'] ?? ''));
        if ($client === 'web') {
            return null;
        }
        // Un lock sin agente (de antes de exigir agent_id) no es un comodín para cualquier agente del rol
        if ($holder === '') {
            return "La historia tiene un lock del rol {$task['locked_by']} sin agente registrado." . $hint;
        }
        if ($agentId !== $holder) {
            return "La historia está bloqueada por otro agente del rol {$task['locked_by']}." . $hint
                . ' Si eres ese mismo director tras reiniciar, fija AGILEFORGE_AGENT_ID para conservar tu identidad.';
        }
        return null;
    }

    /**
     * Para trabajar sobre una historia (reservar archivos, enviar plan, entregar) un agente necesita el lock
     * vigente de su rol y a su nombre. Devuelve el error a mostrar o null si puede seguir. El panel web no lo necesita.
     */
    public static function requireLiveLock(array $task, string $roleKey, ?string $agentId, string $client): ?string
    {
        if ($client === 'web') {
            return null;
        }
        $id = (string)($task['id'] ?? '');
        $locker = trim((string)($task['locked_by'] ?? ''));
        if ($locker === '') {
            return "Nadie tiene el lock de la historia {$id}: tómala con claim_task antes de trabajar en ella.";
        }
        if ($locker !== $roleKey) {
            return "La historia {$id} la tiene el rol '{$locker}' (rol indicado: '{$roleKey}').";
        }
        $lockedAt = self::utcTimestamp($task['locked_at'] ?? null) ?? 0;
        if ((time() - $lockedAt) >= 1800) {
            return "Tu lock de la historia {$id} venció (30 min sin heartbeat): tómala de nuevo con claim_task.";
        }
        $holder = trim((string)($task['locked_agent'] ?? ''));
        if ($agentId === null || $holder === '' || $holder !== $agentId) {
            return "La historia {$id} la tiene otro agente del rol {$locker}. Solo ese agente puede trabajar en ella.";
        }
        return null;
    }

    /** Renueva el lock activo de una historia (TTL 30 min) y extiende sus file_leases activos. */
    public function heartbeatTask(string $id, string $roleKey, string $client = 'mcp', ?string $agentId = null): array
    {
        return Database::transaction(function (PDO $pdo) use ($id, $roleKey, $client, $agentId) {
            $stmt = $pdo->prepare("SELECT id, status, locked_by, locked_at, locked_agent FROM tasks WHERE id = ?");
            $stmt->execute([$id]);
            $task = $stmt->fetch();
            $stmt->closeCursor();
            if (!$task) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            if (($task['status'] ?? '') !== 'en_progreso') {
                return ['success' => false, 'error' => "Solo se puede renovar heartbeat de historias en_progreso (estado actual: {$task['status']}).", 'code' => 409];
            }
            // Heartbeat renueva, no toma: sin lock propio hay que pasar por claim_task (dependencias y capacidades)
            if ($client !== 'web' && (string)($task['locked_by'] ?? '') !== $roleKey) {
                return ['success' => false, 'error' => "La historia {$id} no está tomada por el rol {$roleKey}: tómala con claim_task antes de renovarla.", 'code' => 409];
            }
            if (($err = self::lockConflict($task, $roleKey, $agentId, $client)) !== null) {
                return ['success' => false, 'error' => $err, 'code' => 409];
            }
            // Solo renueva el agente que tiene el lock (vigente o vencido): un lock ajeno o sin agente se toma con claim_task
            $holder = trim((string)($task['locked_agent'] ?? ''));
            if ($client !== 'web' && ($agentId === null || $holder !== $agentId)) {
                return ['success' => false, 'error' => "El lock de la historia {$id} no es de este agente: tómala con claim_task.", 'code' => 409];
            }
            $newAgent = $holder !== '' ? $holder : null;

            $pdo->prepare("UPDATE tasks SET locked_by = ?, locked_agent = ?, locked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                ->execute([$roleKey, $newAgent, $id]);

            $newExpiry = gmdate('Y-m-d H:i:s', time() + 3600);
            $lStmt = $pdo->prepare("UPDATE file_leases SET expires_at = ? WHERE task_id = ? AND role_key = ?");
            $lStmt->execute([$newExpiry, $id, $roleKey]);
            $leasesRenewed = $lStmt->rowCount();

            return [
                'success'        => true,
                'task_id'        => $id,
                'locked_by'      => $roleKey,
                'locked_agent'   => $newAgent,
                'ttl_seconds'    => 1800,
                'leases_renewed' => $leasesRenewed,
            ];
        });
    }

    /** Registra un contrato de traspaso estructurado (handoff), libera lock y leases de archivos. */
    public function handoffTask(string $id, string $fromRole, array $data, string $client = 'mcp', ?string $agentId = null): array
    {
        return Database::transaction(function (PDO $pdo) use ($id, $fromRole, $data, $client, $agentId) {
            $stmt = $pdo->prepare("SELECT * FROM tasks WHERE id = ?");
            $stmt->execute([$id]);
            $task = $stmt->fetch();
            $stmt->closeCursor();
            if (!$task) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            if (($err = self::lockConflict($task, $fromRole, $agentId, $client)) !== null) {
                return ['success' => false, 'error' => $err, 'code' => 409];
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
                "UPDATE tasks SET handoff_json = ?, git_meta_json = ?, assigned_to = ?, locked_by = NULL, locked_agent = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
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
        // Solo se quita el prefijo "./" o "/": ltrim con "./" borraba también el punto de ".github" o ".env"
        $p = preg_replace('#^(?:\./)+#', '', $p) ?? $p;
        return ltrim($p, '/');
    }

    /** Ruta de reserva no válida: absoluta con unidad o UNC, o con un segmento ".." que sale del repositorio. */
    private static function leasePathInvalid(string $raw): bool
    {
        $slashed = str_replace('\\', '/', trim($raw));
        $normalized = self::normalizeLeasePath($raw);
        return preg_match('#^[A-Za-z]:#', $normalized) === 1
            || str_starts_with($slashed, '//')
            || in_array('..', explode('/', $normalized), true);
    }

    /**
     * ¿Se solapan dos rutas de reserva? Iguales o una es carpeta de la otra ("src/api/" cubre "src/api/x.php").
     * Sin distinguir mayúsculas: en Windows y macOS "Src/A.php" y "src/a.php" son el mismo archivo.
     */
    private static function leasePathsOverlap(string $a, string $b): bool
    {
        $a = mb_strtolower(rtrim($a, '/'));
        $b = mb_strtolower(rtrim($b, '/'));
        return $a === $b || str_starts_with($a, $b . '/') || str_starts_with($b, $a . '/');
    }

    /** Lista reservas activas de archivos (limpia primero las expiradas). */
    public function listFileLeases(?string $projectId = null, ?string $taskId = null): array
    {
        $pid = (string)($this->resolveProject($projectId)['id'] ?? 'default');
        $now = gmdate('Y-m-d H:i:s');
        $this->db->prepare("DELETE FROM file_leases WHERE expires_at <= ?")->execute([$now]);

        $sql = "SELECT id, project_id, task_id, role_key, agent_id, file_path, branch, worktree_path, expires_at, created_at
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
                'agent_id'      => $r['agent_id'] ?: null,
                'file_path'     => $r['file_path'],
                'branch'        => $r['branch'] ?: null,
                'worktree_path' => $r['worktree_path'] ?: null,
                'expires_at'    => self::iso($r['expires_at']),
            ];
        }
        return ['project_id' => $pid, 'count' => count($leases), 'leases' => $leases];
    }

    /** Reserva archivos para una historia evitando colisiones entre agentes en paralelo. */
    public function reserveFiles(string $taskId, string $roleKey, array $files, int $ttlMinutes = 60, ?string $branch = null, ?string $worktreePath = null, string $client = 'mcp', ?string $agentId = null): array
    {
        $ttlMinutes = max(5, min(240, $ttlMinutes));
        $normalized = [];
        foreach ($files as $f) {
            $np = self::normalizeLeasePath((string)$f);
            if ($np !== '' && self::leasePathInvalid((string)$f)) {
                return ['success' => false, 'error' => "Ruta no válida: '{$np}'. Usa rutas relativas a la raíz del repositorio, sin '..' ni unidad.", 'code' => 422];
            }
            if ($np !== '' && !in_array($np, $normalized, true)) {
                $normalized[] = $np;
            }
        }
        if (empty($normalized)) {
            return ['success' => false, 'error' => 'files debe contener al menos una ruta de archivo válida', 'code' => 422];
        }

        return Database::transaction(function (PDO $pdo) use ($taskId, $roleKey, $normalized, $ttlMinutes, $branch, $worktreePath, $client, $agentId) {
            $stmt = $pdo->prepare("SELECT id, project_id, git_meta_json, locked_by, locked_at, locked_agent FROM tasks WHERE id = ?");
            $stmt->execute([$taskId]);
            $task = $stmt->fetch();
            $stmt->closeCursor();
            if (!$task) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            // Solo quien tiene el lock vigente de la historia reserva archivos en su nombre
            if (($err = self::lockConflict($task, $roleKey, $agentId, $client) ?? self::requireLiveLock($task, $roleKey, $agentId, $client)) !== null) {
                return ['success' => false, 'error' => $err, 'code' => 409];
            }
            $pid = (string)($task['project_id'] ?: 'default');
            $now = gmdate('Y-m-d H:i:s');
            $expiresAt = gmdate('Y-m-d H:i:s', time() + ($ttlMinutes * 60));

            // Purgar expirados
            $pdo->prepare("DELETE FROM file_leases WHERE expires_at <= ?")->execute([$now]);

            // Conflictos con otras historias del mismo proyecto, con el mismo criterio que el guard:
            // carpeta que cubre al archivo (o al revés) y sin distinguir mayúsculas
            $cStmt = $pdo->prepare(
                "SELECT file_path, task_id, role_key, agent_id, expires_at FROM file_leases
                 WHERE project_id = ? AND task_id != ?"
            );
            $cStmt->execute([$pid, $taskId]);
            $conflicts = [];
            foreach ($cStmt->fetchAll() as $l) {
                foreach ($normalized as $fp) {
                    if (self::leasePathsOverlap($fp, (string)$l['file_path'])) {
                        $conflicts[] = $l;
                        break;
                    }
                }
            }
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
                "INSERT INTO file_leases (project_id, task_id, role_key, agent_id, file_path, branch, worktree_path, expires_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(project_id, file_path) DO UPDATE SET
                   task_id = excluded.task_id,
                   role_key = excluded.role_key,
                   agent_id = excluded.agent_id,
                   branch = COALESCE(excluded.branch, file_leases.branch),
                   worktree_path = COALESCE(excluded.worktree_path, file_leases.worktree_path),
                   expires_at = excluded.expires_at"
            );
            foreach ($normalized as $fp) {
                $upsert->execute([$pid, $taskId, $roleKey, $agentId, $fp, $branch, $worktreePath, $expiresAt]);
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
                'agent_id'   => $agentId,
                'reserved'   => $normalized,
                'expires_at' => self::iso($expiresAt),
            ];
        });
    }

    /** Libera las reservas de archivos de una historia (todas o una lista específica). */
    public function releaseFileLeases(string $taskId, ?array $files = null, ?string $roleKey = null, string $client = 'mcp', ?string $agentId = null): array
    {
        return Database::transaction(function (PDO $pdo) use ($taskId, $files, $roleKey, $client, $agentId) {
            // Liberar es cosa de quien tiene la historia (o del panel web): un director ajeno no suelta reservas de otro
            if ($client !== 'web') {
                $tStmt = $pdo->prepare("SELECT locked_by, locked_at, locked_agent FROM tasks WHERE id = ?");
                $tStmt->execute([$taskId]);
                $task = $tStmt->fetch() ?: [];
                $tStmt->closeCursor();
                // Sin role_key solo vale ser el agente que tiene el lock; si no, se exige el rol (antes se suplía con locked_by y nunca fallaba)
                $holder = trim((string)($task['locked_agent'] ?? ''));
                $who = $roleKey !== null && $roleKey !== ''
                    ? $roleKey
                    : (($agentId !== null && $holder !== '' && $agentId === $holder) ? (string)($task['locked_by'] ?? '') : '');
                if ($task && ($err = self::lockConflict($task, $who, $agentId, $client)) !== null) {
                    return ['success' => false, 'error' => $err, 'code' => 409];
                }
            }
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
    public function submitPlan(string $id, string $roleKey, array $planData, string $client = 'mcp', ?string $agentId = null): array
    {
        return Database::transaction(function (PDO $pdo) use ($id, $roleKey, $planData, $client, $agentId) {
            $stmt = $pdo->prepare("SELECT id, status, locked_by, locked_at, locked_agent FROM tasks WHERE id = ?");
            $stmt->execute([$id]);
            $task = $stmt->fetch();
            $stmt->closeCursor();
            if (!$task) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            // El plan lo envía quien tiene el lock vigente de la historia (rol y agente concretos)
            if (($err = self::lockConflict($task, $roleKey, $agentId, $client) ?? self::requireLiveLock($task, $roleKey, $agentId, $client)) !== null) {
                return ['success' => false, 'error' => $err, 'code' => 409];
            }
            $plan = [
                'status'         => 'pending',
                'submitted_by'   => $roleKey,
                'submitted_agent' => ($agentId !== null && $agentId !== '') ? $agentId : null,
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
    public function approvePlan(string $id, string $decision, string $reviewerRole, string $notes = '', string $client = 'mcp', ?string $agentId = null): array
    {
        return Database::transaction(function (PDO $pdo) use ($id, $decision, $reviewerRole, $notes, $client, $agentId) {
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
            if (($plan['status'] ?? 'pending') !== 'pending') {
                return ['success' => false, 'error' => "El plan de {$id} ya fue revisado ({$plan['status']}): el autor debe enviar uno nuevo con submit_plan.", 'code' => 409];
            }
            if ($client !== 'web' && ($plan['submitted_by'] ?? null) === $reviewerRole) {
                return ['success' => false, 'error' => "El rol '{$reviewerRole}' envió este plan: no puede revisarse a sí mismo.", 'code' => 403];
            }
            // Mismo agente cambiando de rol para aprobarse: también es autorrevisión. Un agente anónimo o un plan
            // sin autor registrado no permiten comprobarlo, así que solo el panel web puede revisarlos.
            $author = (string)($plan['submitted_agent'] ?? '');
            if ($client !== 'web' && ($agentId === null || $author === '')) {
                return ['success' => false, 'error' => 'Para revisar un plan el agente debe identificarse (agent_id) y el plan debe tener autor; si no, revísalo desde el panel web.', 'code' => 403];
            }
            if ($client !== 'web' && $agentId === $author) {
                return ['success' => false, 'error' => 'Este agente envió el plan: otro agente debe revisarlo.', 'code' => 403];
            }
            $plan['status'] = $decision === 'approve' ? 'approved' : 'changes_requested';
            // Ancla la spec aprobada: si después cambia, spec_drift lo marca como deriva
            $plan['spec_hash'] = $decision === 'approve' ? $this->currentSpecHash($pdo, $id) : ($plan['spec_hash'] ?? null);
            $plan['spec_snapshot'] = $decision === 'approve' ? $this->currentSpecSnapshot($pdo, $id) : ($plan['spec_snapshot'] ?? null);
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
    public function linkGitMeta(string $id, array $gitMeta, ?string $roleKey = null, string $client = 'mcp', array $clear = []): array
    {
        return Database::transaction(function (PDO $pdo) use ($id, $gitMeta, $roleKey, $client, $clear) {
            $stmt = $pdo->prepare("SELECT id, git_meta_json FROM tasks WHERE id = ?");
            $stmt->execute([$id]);
            $task = $stmt->fetch();
            $stmt->closeCursor();
            if (!$task) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            $existing = json_decode((string)($task['git_meta_json'] ?? ''), true) ?: [];
            $merged = array_merge($existing, $gitMeta);
            foreach ($clear as $k) {
                unset($merged[$k]);
            }
            // La aprobación de QA vale para un PR, una rama y un commit concretos: si cambian, el PR deja de estar listo
            $revoked = false;
            if (!empty($existing['pr_ready'])) {
                foreach (['pr_url', 'branch', 'commit_sha'] as $k) {
                    if (($merged[$k] ?? null) !== ($existing[$k] ?? null)) {
                        $revoked = true;
                    }
                }
            }
            if ($revoked) {
                $merged['pr_ready'] = false;
                unset($merged['pr_ready_by'], $merged['pr_ready_at'], $merged['pr_ready_url'], $merged['pr_ready_sha']);
                $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'pr_ready_revoked', ?)")
                    ->execute([$id, $roleKey, $client, json_encode(['pr_url' => $merged['pr_url'] ?? null, 'reason' => 'git_meta_changed'], JSON_UNESCAPED_UNICODE)]);
            }
            $merged['updated_at'] = gmdate('Y-m-d\TH:i:s\Z');

            $pdo->prepare("UPDATE tasks SET git_meta_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                ->execute([json_encode($merged, JSON_UNESCAPED_UNICODE), $id]);
            $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'git_linked', ?)")
                ->execute([$id, $roleKey, $client, json_encode($clear === [] ? $gitMeta : $gitMeta + ['cleared' => $clear], JSON_UNESCAPED_UNICODE)]);
            return ['success' => true, 'task_id' => $id, 'git_meta' => $merged];
        });
    }

    /** Topes de la telemetría de uso: un valor fuera de rango agotaría (o falsearía) cualquier presupuesto. */
    /** Tope de coste por reporte de uso (USD). Método y no const: PHP < 8.2 no admite constantes en traits. */
    public static function usageMaxCostUsd(): float
    {
        return 1000.0;
    }

    /** Tope de tokens por campo en un reporte de uso. */
    public static function usageMaxTokens(): int
    {
        return 10000000;
    }

    /** Valida un registro de uso (report_usage o evidence.usage). Devuelve el motivo del rechazo o null. */
    public static function usageError(array $u): ?string
    {
        $model = $u['model'] ?? null;
        if (!is_string($model) || trim($model) === '' || mb_strlen($model) > 200) {
            return 'model es obligatorio (texto de 1 a 200 caracteres)';
        }
        foreach (['provider' => 80, 'role_key' => 80, 'agent_role' => 80, 'context_source' => 40] as $k => $max) {
            if (isset($u[$k]) && (!is_string($u[$k]) || mb_strlen($u[$k]) > $max)) {
                return "{$k} debe ser texto de como mucho {$max} caracteres";
            }
        }
        foreach (['input_tokens', 'output_tokens', 'total_tokens'] as $k) {
            if (!isset($u[$k])) {
                continue;
            }
            $v = $u[$k];
            if (!(is_int($v) || (is_float($v) && is_finite($v) && floor($v) === $v)) || $v < 0 || $v > self::usageMaxTokens()) {
                return sprintf('%s debe ser un entero entre 0 y %d', $k, self::usageMaxTokens());
            }
        }
        if (isset($u['estimated_cost_usd'])) {
            $c = $u['estimated_cost_usd'];
            if (!(is_int($c) || is_float($c)) || !is_finite((float)$c) || $c < 0 || $c > self::usageMaxCostUsd()) {
                return sprintf('estimated_cost_usd debe ser un número entre 0 y %.0f', self::usageMaxCostUsd());
            }
        }
        return null;
    }

    /**
     * Precio de referencia en USD por millón de tokens [entrada, salida] según la familia del modelo.
     * Es un suelo: el coste que cuenta es el mayor entre el declarado y el calculado con esta tabla,
     * así un agente no puede vaciar su gasto declarando 0. AGILEFORGE_MODEL_PRICES (JSON
     * {"fragmento": [entrada, salida]}) añade o sustituye precios. Modelo desconocido: null (cuenta el declarado).
     */
    public static function modelPrice(string $model): ?array
    {
        $table = [
            'opus'    => [5.0, 25.0],
            'sonnet'  => [3.0, 15.0],
            'haiku'   => [1.0, 5.0],
            'fable'   => [1.0, 5.0],
            'gpt-4o-mini' => [0.15, 0.6],
            'gpt-4o'  => [2.5, 10.0],
            'gpt-5'   => [1.25, 10.0],
            'gemini'  => [0.3, 2.5],
        ];
        $override = getenv('AGILEFORGE_MODEL_PRICES');
        if (is_string($override) && $override !== '') {
            $extra = json_decode($override, true);
            if (is_array($extra)) {
                foreach ($extra as $k => $v) {
                    if (is_string($k) && $k !== '' && is_array($v) && count($v) === 2 && is_numeric($v[0]) && is_numeric($v[1])) {
                        $table = [strtolower($k) => [max(0.0, (float)$v[0]), max(0.0, (float)$v[1])]] + $table;
                    }
                }
            } else {
                error_log('AgileForge: AGILEFORGE_MODEL_PRICES no es JSON válido; se usa la tabla por defecto');
            }
        }
        $m = strtolower($model);
        foreach ($table as $needle => $price) {
            if (strpos($m, (string)$needle) !== false) {
                return $price;
            }
        }
        return null;
    }

    /** Registra telemetría de tokens/costo reportada por un cliente MCP externo en ai_token_usage. Valida antes con usageError(). */
    public function recordExternalUsage(array $u): array
    {
        $role = trim((string)($u['role_key'] ?? $u['agent_role'] ?? 'mcp_agent'));
        $taskId = isset($u['task_id']) && trim((string)$u['task_id']) !== '' ? trim((string)$u['task_id']) : null;
        $provider = trim((string)($u['provider'] ?? 'external'));
        $model = trim((string)($u['model'] ?? 'unknown'));
        $inTokens = min(self::usageMaxTokens(), max(0, (int)($u['input_tokens'] ?? 0)));
        $outTokens = min(self::usageMaxTokens(), max(0, (int)($u['output_tokens'] ?? 0)));
        $totalTokens = min(2 * self::usageMaxTokens(), max($inTokens + $outTokens, (int)($u['total_tokens'] ?? 0)));
        $rawCost = (float)($u['estimated_cost_usd'] ?? 0.0);
        $declared = is_finite($rawCost) ? round(min(self::usageMaxCostUsd(), max(0.0, $rawCost)), 6) : 0.0;
        $price = self::modelPrice($model);
        $computed = $price === null ? 0.0 : round(min(self::usageMaxCostUsd(), ($inTokens * $price[0] + $outTokens * $price[1]) / 1000000), 6);
        $cost = max($declared, $computed);
        $costSource = $computed > $declared ? 'computed' : 'declared';
        $source = trim((string)($u['context_source'] ?? 'mcp')) ?: 'mcp';

        $pid = null;
        if ($taskId !== null) {
            $tp = $this->db->prepare("SELECT COALESCE(NULLIF(project_id, ''), 'default') FROM tasks WHERE id = ?");
            $tp->execute([$taskId]);
            $found = $tp->fetchColumn();
            $pid = $found === false ? null : (string)$found;
        }
        if ($pid === null) {
            $pid = (string)($this->getActiveProject()['id'] ?? 'default');
        }
        // Las historias no guardan sprint: su gasto cuenta en el sprint activo del proyecto de la historia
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
            'declared_cost_usd'  => $declared,
            'computed_cost_usd'  => $computed,
            'cost_source'        => $costSource,
        ];
    }
}
