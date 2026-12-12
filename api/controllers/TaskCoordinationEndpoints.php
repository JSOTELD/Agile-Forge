<?php
/**
 * AgileForge - Endpoints de coordinación multi-agente: siguiente historia, heartbeat, handoff, file leases, planes, git, alta en lote y uso
 * Trait extraído de TaskController.php (B-13).
 */

declare(strict_types=1);

namespace AgileForge\Controllers;

use AgileForge\Bootstrap;
use AgileForge\Database;
use AgileForge\Repository;
use AgileForge\Services\BoardService;
use AgileForge\Services\RoleRegistry;
use PDO;

trait TaskCoordinationEndpoints
{
    /** Siguiente historia en backlog sin dependencias bloqueantes. */
    public function next(array $filters = []): void
    {
        $project = isset($filters['project']) && $filters['project'] !== '' ? (string)$filters['project'] : null;
        $role = isset($filters['role']) && $filters['role'] !== '' ? (string)$filters['role'] : null;
        try {
            $res = $this->repo->getNextUnblockedTask($project, $role);
        } catch (\InvalidArgumentException $e) {
            Bootstrap::fail($e->getMessage(), 404);
        }
        Bootstrap::jsonResponse(['success' => true] + $res, 200, false);
    }

    /** Toma atómicamente la siguiente historia libre del rol (elegir + bloquear en una sola transacción). */
    public function claimNext(array $input, string $client = 'mcp'): void
    {
        $roleKey = trim((string)($input['role_key'] ?? $input['role'] ?? ''));
        if ($roleKey === '' || !$this->repo->roleExists($roleKey)) {
            Bootstrap::fail("El rol '{$roleKey}' no existe o está vacío", 422);
        }
        $project = isset($input['project']) && is_string($input['project']) && $input['project'] !== '' ? $input['project'] : null;
        if ($client !== 'web') {
            $active = (string)($this->repo->getActiveProject()['id'] ?? 'default');
            if ($project !== null && $project !== $active) {
                Bootstrap::fail("El proyecto '{$project}' no es el proyecto activo '{$active}'. Cambia de proyecto o usa el panel web.", 409);
            }
            $project = $active;
            $reg = $this->registryFor(['project_id' => $project]);
            if (!$reg->has($roleKey, 'can_claim_tasks')) {
                Bootstrap::fail("El rol '{$roleKey}' no tiene la capacidad can_claim_tasks: no puede tomar historias (pueden: {$this->rolesWith($reg, 'can_claim_tasks')}).", 403);
            }
        }
        try {
            $res = $this->repo->claimNextTask($project, $roleKey, $client, Bootstrap::agentId());
        } catch (\InvalidArgumentException $e) {
            Bootstrap::fail($e->getMessage(), 404);
        }
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 409), array_intersect_key($res, array_flip(['reason', 'budget', 'task_id'])));
        }
        $tid = (string)($res['task']['id'] ?? $res['task_id'] ?? '');
        $drift = $tid !== '' ? $this->repo->specDrift($tid) : null;
        if ($drift !== null && !$drift['ok']) {
            $res['spec_drift'] = $drift;
        }
        Bootstrap::jsonResponse($res);
    }

    /** Renueva el lock de una historia en progreso y sus reservas de archivos. */
    public function heartbeat(string $id, string $roleKey, string $client = 'mcp'): void
    {
        $roleKey = trim($roleKey);
        if ($roleKey === '' || !$this->repo->roleExists($roleKey)) {
            Bootstrap::fail("El rol '{$roleKey}' no existe o está vacío", 422);
        }
        $task = $this->repo->getTask($id);
        if (!$task) {
            Bootstrap::fail('Historia de usuario no encontrada', 404);
        }
        if ($client !== 'web') {
            $activeId = (string)($this->repo->getActiveProject()['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$id}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'.", 409);
            }
        }
        if ($client !== 'web') {
            // Con el presupuesto agotado el lock no se renueva: caduca en 30 min y la historia vuelve al equipo
            $b = $this->repo->budgetStatus($id);
            if ($b !== null && $b['state'] === 'exceeded') {
                Bootstrap::fail(implode(' ', $b['messages']) . ' El lock no se renueva: entrega lo hecho (submit_for_review o handoff_task) y pide a un humano que amplíe el presupuesto desde el panel web.', 409, ['reason' => 'budget_exceeded', 'budget' => $b]);
            }
        }
        $res = $this->repo->heartbeatTask($id, $roleKey, $client, Bootstrap::agentId());
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 409));
        }
        Bootstrap::jsonResponse($res + $this->budgetSignal($id));
    }

    /** Registra un traspaso estructurado (handoff) entre roles o sesiones. */
    public function handoff(string $id, array $input, string $client = 'mcp'): void
    {
        $fromRole = trim((string)($input['from_role'] ?? $input['role_key'] ?? ''));
        if ($fromRole === '' || !$this->repo->roleExists($fromRole)) {
            Bootstrap::fail("El rol origen '{$fromRole}' no existe o está vacío", 422);
        }
        $toRole = trim((string)($input['to_role'] ?? ''));
        if ($toRole !== '' && !$this->repo->roleExists($toRole)) {
            Bootstrap::fail("El rol destino '{$toRole}' no existe", 422);
        }
        $completed = self::handoffText($input['completed'] ?? '', 'completed');
        $remaining = self::handoffText($input['remaining'] ?? '', 'remaining');
        if ($completed === '' || $remaining === '') {
            Bootstrap::fail('completed y remaining son obligatorios para registrar un handoff', 422);
        }

        $task = $this->repo->getTask($id);
        if (!$task) {
            Bootstrap::fail('Historia de usuario no encontrada', 404);
        }
        if ($client !== 'web') {
            $activeId = (string)($this->repo->getActiveProject()['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$id}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'.", 409);
            }
            if (($task['status'] ?? '') === 'revision' && !empty($task['review_evidence']['qa_approved'])) {
                Bootstrap::fail('Aprobada por QA: espera la firma humana en el panel', 409);
            }
        }

        $strList = static function ($raw): array {
            if (!is_array($raw)) return [];
            $out = [];
            foreach ($raw as $v) {
                if (is_string($v) && trim($v) !== '') $out[] = trim($v);
            }
            return $out;
        };

        $data = [
            'to_role'           => $toRole !== '' ? $toRole : null,
            'completed'         => $completed,
            'remaining'         => $remaining,
            'files_touched'     => $strList($input['files_touched'] ?? []),
            'contracts_changed' => $strList($input['contracts_changed'] ?? []),
            'commands_verified' => $strList($input['commands_verified'] ?? []),
            'open_risks'        => $strList($input['open_risks'] ?? []),
            'git_meta'          => is_array($input['git_meta'] ?? null) ? $input['git_meta'] : null,
        ];

        $res = $this->repo->handoffTask($id, $fromRole, $data, $client, Bootstrap::agentId());
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 409));
        }
        Bootstrap::jsonResponse($res);
    }

    /** Lista reservas activas de archivos del proyecto. */
    public function listLeases(array $filters = []): void
    {
        $project = isset($filters['project']) && $filters['project'] !== '' ? (string)$filters['project'] : null;
        $taskId = isset($filters['task_id']) && $filters['task_id'] !== '' ? (string)$filters['task_id'] : null;
        try {
            $res = $this->repo->listFileLeases($project, $taskId);
        } catch (\InvalidArgumentException $e) {
            Bootstrap::fail($e->getMessage(), 404);
        }
        Bootstrap::jsonResponse(['success' => true] + $res, 200, false);
    }

    /** Reserva archivos para evitar colisiones entre agentes en paralelo. */
    public function reserveLeases(string $id, array $input, string $client = 'mcp'): void
    {
        $roleKey = trim((string)($input['role_key'] ?? $input['role'] ?? ''));
        if ($roleKey === '' || !$this->repo->roleExists($roleKey)) {
            Bootstrap::fail("El rol '{$roleKey}' no existe o está vacío", 422);
        }
        $files = $input['files'] ?? null;
        if (!is_array($files) || empty($files)) {
            Bootstrap::fail('files debe ser una lista no vacía de rutas de archivo', 422);
        }
        $task = $this->repo->getTask($id);
        if (!$task) {
            Bootstrap::fail('Historia de usuario no encontrada', 404);
        }
        if ($client !== 'web') {
            $activeId = (string)($this->repo->getActiveProject()['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$id}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'.", 409);
            }
        }
        $ttl = isset($input['ttl_minutes']) && is_numeric($input['ttl_minutes']) ? (int)$input['ttl_minutes'] : 60;
        $branch = isset($input['branch']) && is_string($input['branch']) && trim($input['branch']) !== '' ? trim($input['branch']) : null;
        $worktree = isset($input['worktree_path']) && is_string($input['worktree_path']) && trim($input['worktree_path']) !== '' ? trim($input['worktree_path']) : null;

        $res = $this->repo->reserveFiles($id, $roleKey, $files, $ttl, $branch, $worktree, $client, Bootstrap::agentId());
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 409), isset($res['conflicts']) ? ['conflicts' => $res['conflicts']] : []);
        }
        Bootstrap::jsonResponse($res);
    }

    /** Libera las reservas de archivos de una historia. */
    public function releaseLeases(string $id, array $input = [], string $client = 'mcp'): void
    {
        $task = $this->repo->getTask($id);
        if (!$task) {
            Bootstrap::fail('Historia de usuario no encontrada', 404);
        }
        if ($client !== 'web') {
            $activeId = (string)($this->repo->getActiveProject()['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$id}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'.", 409);
            }
        }
        $files = isset($input['files']) && is_array($input['files']) ? $input['files'] : null;
        $roleKey = trim((string)($input['role_key'] ?? $input['role'] ?? ''));
        $res = $this->repo->releaseFileLeases($id, $files, $roleKey !== '' ? $roleKey : null, $client, Bootstrap::agentId());
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 409));
        }
        Bootstrap::jsonResponse($res);
    }

    /** Plan Approval Gate: registra el plan técnico previo a escribir código. */
    public function submitPlan(string $id, array $input, string $client = 'mcp'): void
    {
        $roleKey = trim((string)($input['role_key'] ?? $input['role'] ?? ''));
        if ($roleKey === '' || !$this->repo->roleExists($roleKey)) {
            Bootstrap::fail("El rol '{$roleKey}' no existe o está vacío", 422);
        }
        $summary = trim((string)($input['summary'] ?? ''));
        if (mb_strlen($summary) < 10) {
            Bootstrap::fail('summary del plan debe tener al menos 10 caracteres', 422);
        }
        $task = $this->repo->getTask($id);
        if (!$task) {
            Bootstrap::fail('Historia de usuario no encontrada', 404);
        }
        if ($client !== 'web') {
            $activeId = (string)($this->repo->getActiveProject()['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$id}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'.", 409);
            }
        }
        $strList = static fn($raw): array => is_array($raw)
            ? array_values(array_filter(array_map(static fn($v) => is_string($v) ? trim($v) : '', $raw)))
            : [];

        $res = $this->repo->submitPlan($id, $roleKey, [
            'summary'        => $summary,
            'steps'          => $strList($input['steps'] ?? []),
            'files_to_touch' => $strList($input['files_to_touch'] ?? []),
            'risks'          => $strList($input['risks'] ?? []),
        ], $client, Bootstrap::agentId());
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 409));
        }
        Bootstrap::jsonResponse($res);
    }

    /** Plan Approval Gate: aprueba o solicita ajustes al plan técnico. */
    public function approvePlan(string $id, array $input, string $client = 'mcp'): void
    {
        $decision = trim((string)($input['decision'] ?? ''));
        if (!in_array($decision, ['approve', 'request_changes'], true)) {
            Bootstrap::fail('decision debe ser "approve" o "request_changes"', 422);
        }
        $reviewer = trim((string)($input['reviewer_role'] ?? $input['role_key'] ?? ''));
        if ($reviewer === '' || !$this->repo->roleExists($reviewer)) {
            Bootstrap::fail("El rol revisor '{$reviewer}' no existe o está vacío", 422);
        }
        $task = $this->repo->getTask($id);
        if (!$task) {
            Bootstrap::fail('Historia de usuario no encontrada', 404);
        }
        if ($client !== 'web') {
            $activeId = (string)($this->repo->getActiveProject()['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$id}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'.", 409);
            }
            // Revisan planes: QA (can_review_tasks), arquitectura (can_record_adr) u orquestación (can_orchestrate)
            $reg = $this->registryFor(['project_id' => $task['project_id'] ?? null]);
            if (!$reg->has($reviewer, 'can_review_tasks') && !$reg->has($reviewer, 'can_record_adr') && !$reg->has($reviewer, 'can_orchestrate')) {
                Bootstrap::fail("El rol '{$reviewer}' no puede revisar planes (requiere can_review_tasks, can_record_adr o can_orchestrate).", 403);
            }
        }
        $notes = trim((string)($input['notes'] ?? ''));
        $res = $this->repo->approvePlan($id, $decision, $reviewer, $notes, $client, Bootstrap::agentId());
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 409));
        }
        Bootstrap::jsonResponse($res);
    }

    /** Vincula metadatos Git/GitHub (branch, worktree_path, pr_url, issue_url, issue_number, commit_sha) a una historia. */
    public function linkGit(string $id, array $input, string $client = 'mcp'): void
    {
        $task = $this->repo->getTask($id);
        if (!$task) {
            Bootstrap::fail('Historia de usuario no encontrada', 404);
        }
        if ($client !== 'web') {
            $activeId = (string)($this->repo->getActiveProject()['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$id}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'.", 409);
            }
            // Solo el agente que tiene la historia tomada reescribe su rama, worktree o PR
            $owner = (string)($task['locked_agent'] ?? '');
            if ($owner !== '' && Bootstrap::agentId() !== $owner) {
                Bootstrap::fail("La historia '{$id}' la tiene tomada otro agente: solo él puede cambiar sus datos git.", 403);
            }
        }
        $allowed = ['branch', 'worktree_path', 'pr_url', 'issue_url', 'issue_number', 'commit_sha', 'base'];
        $meta = [];
        // PR por historia: se abre en borrador y QA lo promueve a listo (git_meta.pr_ready)
        if (array_key_exists('pr_draft', $input) && $input['pr_draft'] !== null) {
            if (!is_bool($input['pr_draft'])) {
                Bootstrap::fail('pr_draft debe ser booleano', 422);
            }
            $meta['pr_draft'] = $input['pr_draft'];
        }
        foreach ($allowed as $k) {
            if (array_key_exists($k, $input) && $input[$k] !== null && $input[$k] !== '') {
                if ($k === 'issue_number') {
                    if (!is_numeric($input[$k]) || (int)$input[$k] <= 0) {
                        Bootstrap::fail('issue_number debe ser un entero positivo', 422);
                    }
                    $meta[$k] = (int)$input[$k];
                    continue;
                }
                $val = trim((string)$input[$k]);
                if (str_contains($val, "\0")) {
                    Bootstrap::fail("{$k} contiene caracteres inválidos", 422);
                }
                if ($k === 'pr_url' || $k === 'issue_url') {
                    if (mb_strlen($val) > 500 || filter_var($val, FILTER_VALIDATE_URL) === false) {
                        Bootstrap::fail("{$k} debe ser una URL válida (http:// o https://, máximo 500 caracteres)", 422);
                    }
                    $scheme = strtolower((string)parse_url($val, PHP_URL_SCHEME));
                    if (!in_array($scheme, ['http', 'https'], true)) {
                        Bootstrap::fail("{$k} solo admite esquemas http:// o https://", 422);
                    }
                } elseif (mb_strlen($val) > 250) {
                    Bootstrap::fail("{$k} no puede superar los 250 caracteres", 422);
                }
                $meta[$k] = $val;
            }
        }
        // clear: quita campos (p. ej. worktree_path al borrar el worktree) sin tocar el resto de git_meta
        $clear = [];
        if (array_key_exists('clear', $input) && $input['clear'] !== null) {
            if (!is_array($input['clear'])) {
                Bootstrap::fail('clear debe ser una lista de campos git', 422);
            }
            foreach ($input['clear'] as $k) {
                if (!is_string($k) || !in_array($k, $allowed, true)) {
                    Bootstrap::fail('clear solo admite: ' . implode(', ', $allowed), 422);
                }
                if (array_key_exists($k, $meta)) {
                    Bootstrap::fail("{$k} no puede fijarse y borrarse a la vez", 422);
                }
                $clear[] = $k;
            }
        }
        if ($clear === [] && (empty($meta) || array_keys($meta) === ['pr_draft'])) {
            Bootstrap::fail('Debes indicar al menos un campo git: branch, worktree_path, pr_url, issue_url, issue_number o commit_sha', 422);
        }
        $roleKey = isset($input['role_key']) && is_string($input['role_key']) && trim($input['role_key']) !== '' ? trim($input['role_key']) : null;
        $res = $this->repo->linkGitMeta($id, $meta, $roleKey, $client, array_values(array_unique($clear)));
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 404));
        }
        Bootstrap::jsonResponse($res);
    }

    /** Importación por lote de historias (ej. desde PRD o issues) con resolución de dependencias relativas (#0, #1...). */
    /** completed/remaining admiten texto o lista de textos (los agentes suelen mandar listas). */
    private static function handoffText($value, string $field): string
    {
        if (is_array($value)) {
            foreach ($value as $item) {
                if (!is_string($item) && !is_numeric($item)) {
                    Bootstrap::fail("{$field} debe ser texto o una lista de textos", 422);
                }
            }
            return trim(implode("\n", array_map(static fn($v) => '- ' . trim((string)$v), $value)));
        }
        if (!is_scalar($value)) {
            Bootstrap::fail("{$field} debe ser texto o una lista de textos", 422);
        }
        return trim((string)$value);
    }

    public function batchCreate(array $input): void
    {
        $items = $input['tasks'] ?? null;
        if (!is_array($items) || empty($items) || count($items) > 30) {
            Bootstrap::fail('tasks debe ser una lista de entre 1 y 30 historias', 422);
        }
        $client = trim((string)($input['client'] ?? 'mcp')) ?: 'mcp';
        if (!Bootstrap::isWebClient()) {
            // Un agente solo planifica en el proyecto activo: importar un PRD en otro proyecto lo decide el panel web
            $activeId = (string)($this->repo->getActiveProject()['id'] ?? 'default');
            $wanted = [(string)($input['project_id'] ?? '')];
            foreach ($items as $it) {
                $wanted[] = is_array($it) ? (string)($it['project_id'] ?? '') : '';
            }
            foreach ($wanted as $pid) {
                if ($pid !== '' && $pid !== $activeId) {
                    Bootstrap::fail("Solo el panel web puede crear historias en otro proyecto ('{$pid}'); el proyecto activo es '{$activeId}'.", 409);
                }
            }
        }
        // batch_key: el agente la elige (p. ej. hash del PRD). Si la respuesta se pierde y reintenta con la misma
        // clave, recibe el lote ya creado en vez de duplicar historias.
        $batchKey = null;
        if (isset($input['batch_key']) && $input['batch_key'] !== '' && $input['batch_key'] !== null) {
            $batchKey = is_scalar($input['batch_key']) ? trim((string)$input['batch_key']) : '';
            if (!preg_match('/^[A-Za-z0-9._:-]{1,100}$/', $batchKey)) {
                Bootstrap::fail('batch_key debe tener entre 1 y 100 caracteres: letras, números, punto, guion, guion bajo o dos puntos', 422);
            }
        }
        $batchProject = trim((string)($input['project_id'] ?? '')) ?: (string)($this->repo->getActiveProject()['id'] ?? 'default');
        $created = [];
        $indexToId = [];
        $replayed = false;

        try {
            // Todo o nada: si falla la historia k no quedan creadas las 0..k-1 (un reintento no duplica).
            // BEGIN IMMEDIATE serializa dos importaciones simultáneas con la misma batch_key: la segunda ve el lote de la primera.
            Database::transaction(function (\PDO $pdo) use ($items, $client, $input, $batchKey, $batchProject, &$created, &$indexToId, &$replayed) {
            if ($batchKey !== null) {
                $prev = $pdo->prepare("SELECT project_id, created_json FROM prd_batches WHERE batch_key = ?");
                $prev->execute([$batchKey]);
                $row = $prev->fetch(\PDO::FETCH_ASSOC);
                if ($row) {
                    if ((string)$row['project_id'] !== $batchProject) {
                        throw new \RuntimeException("La batch_key '{$batchKey}' ya se usó en otro proyecto; elige otra.", 409);
                    }
                    $created = json_decode((string)$row['created_json'], true) ?: [];
                    $replayed = true;
                    return;
                }
            }
            foreach ($items as $idx => $item) {
                if (!is_array($item)) {
                    throw new \InvalidArgumentException("Elemento #{$idx} inválido");
                }
                if (!empty($item['depends_on']) && is_array($item['depends_on'])) {
                    $resolved = [];
                    foreach ($item['depends_on'] as $dep) {
                        $d = trim((string)$dep);
                        if (preg_match('/^#(\d+)$/', $d, $m)) {
                            $refIdx = (int)$m[1];
                            if (!isset($indexToId[$refIdx])) {
                                throw new \InvalidArgumentException("Dependencia relativa '{$d}' en historia #{$idx} apunta a un índice aún no creado");
                            }
                            $resolved[] = $indexToId[$refIdx];
                        } elseif ($d !== '') {
                            $resolved[] = $d;
                        }
                    }
                    $item['depends_on'] = $resolved;
                }
                if (!empty($input['project_id']) && empty($item['project_id'])) {
                    $item['project_id'] = (string)$input['project_id'];
                }
                $task = $this->board->createTask($item, $client, isset($input['created_by']) ? (string)$input['created_by'] : null);
                $indexToId[$idx] = $task['id'];
                $created[] = [
                    'id'          => $task['id'],
                    'title'       => $task['title'],
                    'assigned_to' => $task['assigned_to'],
                    'priority'    => $task['priority'],
                    'depends_on'  => $task['depends_on'] ?? [],
                    'complexity'  => isset($task['complexity']) ? (int)$task['complexity'] : null,
                ];
            }
            if ($batchKey !== null) {
                $pdo->prepare("INSERT INTO prd_batches (batch_key, project_id, created_json) VALUES (?, ?, ?)")
                    ->execute([$batchKey, $batchProject, json_encode($created, JSON_UNESCAPED_UNICODE)]);
            }
            });
        } catch (\InvalidArgumentException $e) {
            Bootstrap::fail($e->getMessage(), 422);
        } catch (\RuntimeException $e) {
            $code = $e->getCode() >= 400 && $e->getCode() < 600 ? $e->getCode() : 409;
            Bootstrap::fail($e->getMessage(), $code);
        }

        // Dependencias externas al lote: las ya completadas no retrasan la oleada (no bloquean nada)
        $batchIds = array_column($created, 'id');
        $external = [];
        foreach ($created as $t) {
            foreach ($t['depends_on'] as $dep) {
                if (!in_array($dep, $batchIds, true)) {
                    $external[$dep] = true;
                }
            }
        }
        // Profundidad real de cada externa: 0 si está hecha; si no, 1 + su cadena de dependencias pendientes
        $externalDepth = [];
        foreach (array_keys($external) as $dep) {
            $externalDepth[(string)$dep] = $this->pendingDepth((string)$dep);
        }

        $out = ['success' => true, 'count' => count($created), 'tasks' => $created, 'graph' => self::dependencyGraph($created, $externalDepth)];
        if ($batchKey !== null) {
            $out['batch_key'] = $batchKey;
            $out['replayed'] = $replayed;
        }
        // Reintento con la misma batch_key: 200 (nada nuevo creado) en lugar de 201
        Bootstrap::jsonResponse($out, $replayed ? 200 : 201);
    }

    /**
     * Grafo de dependencias del lote: aristas dep -> historia y oleadas (nivel topológico). Las historias de una
     * misma oleada pueden hacerse en paralelo; al completar una, las de la siguiente se desbloquean solas.
     */
    /**
     * Oleadas que hay que esperar antes de que $id termine: 0 si está completada (o no existe), si no
     * 1 + la mayor profundidad de sus dependencias. Tope de 50 niveles y corte de ciclos.
     */
    private function pendingDepth(string $id, array $seen = [], int $guard = 0): int
    {
        if ($guard >= 50 || isset($seen[$id])) {
            return 1;
        }
        $t = $this->repo->getTask($id);
        if (!$t || ($t['status'] ?? '') === 'completada') {
            return 0;
        }
        $seen[$id] = true;
        $max = 0;
        foreach ((array)($t['depends_on'] ?? []) as $dep) {
            if (is_string($dep) && $dep !== '') {
                $max = max($max, $this->pendingDepth($dep, $seen, $guard + 1));
            }
        }
        return 1 + $max;
    }

    /** @param array<string,int> $externalDepth profundidad pendiente de cada dependencia ajena al lote */
    private static function dependencyGraph(array $created, array $externalDepth = []): array
    {
        $level = [];
        $edges = [];
        foreach ($created as $t) {
            $lvl = 0;
            foreach ($t['depends_on'] as $dep) {
                $edges[] = ['from' => $dep, 'to' => $t['id']];
                if (isset($level[$dep])) {
                    $lvl = max($lvl, $level[$dep] + 1);
                } else {
                    // Externa: hay que esperar toda su cadena pendiente (0 si ya está completada)
                    $lvl = max($lvl, (int)($externalDepth[$dep] ?? 1));
                }
            }
            $level[$t['id']] = $lvl;
        }
        $waves = [];
        foreach ($level as $id => $l) {
            $waves[$l][] = $id;
        }
        ksort($waves);
        return ['edges' => $edges, 'waves' => array_values($waves), 'critical_path_length' => $waves ? max(array_keys($waves)) + 1 : 0];
    }

    /** Registra telemetría de uso de tokens/costo desde clientes MCP externos. */
    public function reportUsage(array $input): void
    {
        $invalid = Repository::usageError($input);
        if ($invalid !== null) {
            Bootstrap::fail($invalid, 422);
        }
        $taskId = isset($input['task_id']) && is_string($input['task_id']) && trim($input['task_id']) !== '' ? trim($input['task_id']) : null;
        if (isset($input['task_id']) && $input['task_id'] !== '' && $input['task_id'] !== null && $taskId === null) {
            Bootstrap::fail('task_id debe ser texto', 422);
        }
        if ($taskId !== null && !Bootstrap::isWebClient()) {
            // El gasto cuenta contra el presupuesto de la historia: un agente no puede cargarlo a historias
            // de otro proyecto ni a una que otro agente tiene tomada (agotaría su presupuesto)
            $task = $this->repo->getTask($taskId);
            if (!$task) {
                Bootstrap::fail("Historia '{$taskId}' no encontrada", 404);
            }
            $activeId = (string)($this->repo->getActiveProject()['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$taskId}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'.", 409);
            }
            // Solo el agente que tiene el lock carga gasto: sin lock, cualquiera podría agotar un presupuesto ajeno
            $owner = (string)($task['locked_agent'] ?? '');
            if ($owner === '' || $owner !== (string)Bootstrap::agentId()) {
                Bootstrap::fail($owner === ''
                    ? "La historia '{$taskId}' no está tomada: tómala con claim_task antes de registrar su uso, o regístralo sin task_id."
                    : "La historia '{$taskId}' la tiene tomada otro agente: registra el uso en tu propia historia.", 403);
            }
        }
        $input['task_id'] = $taskId;
        $record = $this->repo->recordExternalUsage($input);
        $taskId = $record['task_id'] ?? null;
        Bootstrap::jsonResponse(['success' => true, 'usage' => $record] + ($taskId !== null ? $this->budgetSignal((string)$taskId) : []), 201);
    }

    /**
     * Señal de presupuesto para respuestas de agente: budget_warning (>= 80 %) o budget_exceeded (>= 100 %),
     * con el mensaje que el agente debe leer. Vacío si la historia no tiene presupuesto o va holgada.
     */
    private function budgetSignal(string $taskId): array
    {
        $b = $this->repo->budgetStatus($taskId);
        if ($b === null || !in_array($b['state'], ['warning', 'exceeded'], true)) {
            return [];
        }
        $msg = implode(' ', $b['messages']);
        if ($b['state'] === 'exceeded') {
            return ['budget_exceeded' => true, 'budget_warning' => $msg . ' Termina o entrega lo hecho y pide a un humano que amplíe el presupuesto.', 'budget' => $b];
        }
        return ['budget_exceeded' => false, 'budget_warning' => $msg, 'budget' => $b];
    }
}
