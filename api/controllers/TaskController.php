<?php
/**
 * AgileForge - TaskController
 * Controlador para la gestión integral de historias, estados, bloqueos (locks) y revisiones.
 */

declare(strict_types=1);

namespace AgileForge\Controllers;

use AgileForge\Bootstrap;
use AgileForge\Database;
use AgileForge\Repository;
use AgileForge\Services\BoardService;
use AgileForge\Services\DoDEvidenceVerifier;
use AgileForge\Services\RoleRegistry;
use AgileForge\Services\TaskReviewService;
use PDO;

require_once dirname(__DIR__) . '/services/BoardService.php';
require_once dirname(__DIR__) . '/services/TaskReviewService.php';
require_once __DIR__ . '/TaskCoordinationEndpoints.php';
require_once __DIR__ . '/TaskInnovationEndpoints.php';

class TaskController
{
    use TaskCoordinationEndpoints;
    use TaskInnovationEndpoints;

    private Repository $repo;
    private BoardService $board;
    private TaskReviewService $reviews;

    public function __construct()
    {
        $this->repo = new Repository();
        $this->board = new BoardService($this->repo);
        $this->reviews = new TaskReviewService($this->repo, $this->board);
    }

    /** Registro de roles del proyecto de la historia (RFC-001). */
    private function registryFor(array $task): RoleRegistry
    {
        return $this->reviews->registryFor($task);
    }

    /** Roles del tablero con la capacidad, para los mensajes de error. */
    private function rolesWith(RoleRegistry $reg, string $capability): string
    {
        return $this->reviews->rolesWith($reg, $capability);
    }

    public function list(array $filters = []): void
    {
        if (!empty($filters['compact']) && $filters['compact'] !== '0' && $filters['compact'] !== 'false') {
            try {
                $tasks = $this->repo->getCompactTasks(isset($filters['project']) ? (string)$filters['project'] : null, $filters, 200);
            } catch (\InvalidArgumentException $e) {
                Bootstrap::fail($e->getMessage(), 404);
            }
            Bootstrap::jsonResponse(['success' => true, 'count' => count($tasks), 'tasks' => $tasks], 200, false);
        }
        $tasks = $this->repo->getTasks($filters);
        $tasks = array_map([Bootstrap::class, 'maskTaskAgents'], $tasks);
        Bootstrap::jsonResponse(['success' => true, 'count' => count($tasks), 'tasks' => $tasks]);
    }

    public function show(string $id): void
    {
        $task = $this->repo->getTask($id);
        if (!$task) {
            Bootstrap::jsonResponse(['error' => 'Historia de usuario no encontrada'], 404);
        }
        Bootstrap::jsonResponse(['success' => true, 'task' => Bootstrap::maskTaskAgents($task)]);
    }

    public function create(array $input): void
    {
        try {
            $client = (string)($input['client'] ?? '') !== '' ? (string)$input['client'] : 'api';
            $task = $this->board->createTask($input, $client, isset($input['created_by']) ? (string)$input['created_by'] : null);
        } catch (\InvalidArgumentException $e) {
            Bootstrap::fail($e->getMessage(), 422);
        } catch (\RuntimeException $e) {
            $code = $e->getCode() >= 400 && $e->getCode() < 600 ? $e->getCode() : 409;
            Bootstrap::fail($e->getMessage(), $code);
        }
        Bootstrap::jsonResponse(['success' => true, 'task' => $task], 201);
    }

    /** Edita una historia (título, agente, prioridad, puntos, textos o estado). */
    public function update(array $input): void
    {
        $id = (string)($input['task_id'] ?? $input['id'] ?? '');
        $fields = is_array($input['fields'] ?? null) ? $input['fields'] : $input;
        $client = (string)($input['client'] ?? '') !== '' ? (string)$input['client'] : 'api';

        $task = $this->repo->getTask($id);
        if (!$task) {
            Bootstrap::fail('Historia de usuario no encontrada', 404);
        }

        // Bug 5: OTRO PROYECTO (clientes no web no pueden operar historias de otro proyecto)
        if ($client !== 'web') {
            $activeProj = $this->repo->getActiveProject();
            $activeId = (string)($activeProj['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$id}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'. Cambia de proyecto o usa el panel web.", 409);
            }
        }

        // Bug 6: REVISION SIN ENTREGA
        if (isset($fields['status']) && (string)$fields['status'] === 'revision' && $client !== 'web') {
            Bootstrap::fail('No se puede mover directamente a revisión sin evidencia: usa submit_for_review con las pruebas ejecutadas.', 409);
        }

        // Mientras una historia esté en "revision" con qa_approved, los clientes que no sean web NO pueden editarla
        if (($task['status'] ?? '') === 'revision' && !empty($task['review_evidence']['qa_approved'])) {
            if ($client !== 'web') {
                Bootstrap::fail('Aprobada por QA: espera la firma humana en el panel', 409);
            }
        }

        // Bug 1: LOCKS (solo el rol dueño del lock vigente o la web pueden editarla)
        $actorRole = trim((string)($input['role'] ?? $input['role_key'] ?? ''));
        if ($client !== 'web' && !empty($task['locked_by'])) {
            $lockedAt = Repository::utcTimestamp($task['locked_at'] ?? null) ?? 0;
            if ((time() - $lockedAt) < 1800) {
                if ($actorRole === '' || $actorRole !== $task['locked_by']) {
                    Bootstrap::fail("La historia está bloqueada por el rol: {$task['locked_by']}", 409);
                }
            }
        }

        try {
            $task = $this->board->updateTask($id, $fields, $client, $actorRole !== '' ? $actorRole : 'user', $client === 'web');
        } catch (\InvalidArgumentException $e) {
            Bootstrap::jsonResponse(['success' => false, 'error' => $e->getMessage()], 422);
        }
        Bootstrap::jsonResponse(['success' => true, 'task' => $task]);
    }

    public function delete(array $input): void
    {
        $id = (string)($input['task_id'] ?? '');
        if (($input['client'] ?? 'api') !== 'web' || empty($input['confirm'])) {
            Bootstrap::jsonResponse(['success' => false, 'error' => 'Eliminar una historia requiere confirmación desde el tablero.'], 403);
        }
        try {
            $this->board->deleteTask($id);
        } catch (\InvalidArgumentException $e) {
            Bootstrap::jsonResponse(['success' => false, 'error' => $e->getMessage()], 404);
        }
        Bootstrap::jsonResponse(['success' => true, 'deleted' => $id]);
    }

    public function updateStatus(string $id, string $status, ?string $note = null, ?string $roleKey = null, ?string $client = 'api'): void
    {
        $validStatuses = ['backlog', 'en_progreso', 'revision', 'completada'];
        if (!in_array($status, $validStatuses, true)) {
            Bootstrap::jsonResponse([
                'error'          => "Estado inválido: '{$status}'.",
                'valid_statuses' => $validStatuses
            ], 422);
        }

        $task = $this->repo->getTask($id);
        if (!$task) {
            Bootstrap::fail('Historia de usuario no encontrada', 404);
        }

        // Bug 5: OTRO PROYECTO
        if ($client !== 'web') {
            $activeProj = $this->repo->getActiveProject();
            $activeId = (string)($activeProj['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$id}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'. Cambia de proyecto o usa el panel web.", 409);
            }
        }

        // Bug 6: REVISION SIN ENTREGA
        if ($status === 'revision' && $client !== 'web') {
            Bootstrap::fail('No se puede mover directamente a revisión sin evidencia: usa submit_for_review con las pruebas ejecutadas.', 409);
        }

        // ADR-004: "completada" solo la fija un humano desde la web (client: "web") o review_task approve de QA.
        // human_approved ya no se lee de la petición: no es una credencial.
        if ($status === 'completada' && $client !== 'web') {
            Bootstrap::fail(
                'Transición rechazada: pasar a "completada" requiere aprobación humana desde el panel web '
                . 'o review_task con decision "approve" de un rol con la capacidad can_review_tasks.',
                403
            );
        }

        // Mientras una historia esté en "revision" con qa_approved, los clientes que no sean web NO pueden moverla
        if (($task['status'] ?? '') === 'revision' && !empty($task['review_evidence']['qa_approved'])) {
            if ($client !== 'web') {
                Bootstrap::fail('Aprobada por QA: espera la firma humana en el panel', 409);
            }
            // Si la web la mueve a cualquier estado que no sea "completada", también se borra qa_approved y se registra qa_approval_revoked
            if ($status !== 'completada') {
                $evidence = $task['review_evidence'];
                unset($evidence['qa_approved']);
                $this->repo->updateReviewEvidence($id, $evidence);
                $this->repo->recordEvent($id, $roleKey ?? 'human', 'qa_approval_revoked', [
                    'previous_status' => 'revision',
                    'new_status'      => $status,
                    'reason'          => 'moved_by_web'
                ], 'web');
            }
        }

        // Bug 1: LOCKS. Solo el rol y el agente dueños del lock vigente (o la web) pueden moverla.
        // La comprobación va dentro de la transacción de updateTaskStatus para que no haya carreras.
        $res = $this->repo->updateTaskStatus($id, $status, $note, $roleKey, $client, Bootstrap::agentId());
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 500));
        }

        if ($status === 'completada') {
            $completedTask = $this->repo->getTask($id);
            if ($completedTask) {
                $this->consolidateTaskCompletionMemory($completedTask);
            }
        } else {
            $memId = 'MEM-TASK-' . preg_replace('/[^A-Za-z0-9_-]/', '-', $id);
            $this->repo->toggleMemory($memId, false);
        }

        $out = ['success' => true, 'id' => $id, 'status' => $status];
        if (!empty($res['unblocked'])) {
            // Historias que dependían de esta y ya no tienen dependencias pendientes
            $out['unblocked'] = $res['unblocked'];
        }
        Bootstrap::jsonResponse($out);
    }

    public function claim(string $id, string $roleKey, string $client = 'mcp'): void
    {
        $roleKey = trim($roleKey);
        if ($roleKey === '') {
            Bootstrap::jsonResponse(['error' => 'roleKey es obligatorio para tomar una tarea'], 422);
        }

        // Bug 2: ROL INEXISTENTE EN CLAIM (validar ANTES de cualquier otra comprobación)
        if (!$this->repo->roleExists($roleKey)) {
            Bootstrap::fail("El rol '{$roleKey}' no existe", 422);
        }

        $task = $this->repo->getTask($id);
        if (!$task) {
            Bootstrap::fail('Historia de usuario no encontrada', 404);
        }

        // Bug 5: OTRO PROYECTO
        if ($client !== 'web') {
            $activeProj = $this->repo->getActiveProject();
            $activeId = (string)($activeProj['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$id}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'. Cambia de proyecto o usa el panel web.", 409);
            }
        }

        if (($task['status'] ?? '') === 'revision' && !empty($task['review_evidence']['qa_approved'])) {
            if ($client !== 'web') {
                Bootstrap::fail('Aprobada por QA: espera la firma humana en el panel', 409);
            }
        }

        // RFC-001: tomar historias es una capacidad del rol (el Director orquesta, no ejecuta)
        if ($client !== 'web') {
            $reg = $this->registryFor($task);
            if (!$reg->has($roleKey, 'can_claim_tasks')) {
                Bootstrap::fail("El rol '{$roleKey}' no tiene la capacidad can_claim_tasks: no puede tomar historias (pueden: {$this->rolesWith($reg, 'can_claim_tasks')}).", 403);
            }
        }

        $res = $this->repo->claimTask($id, $roleKey, $client, Bootstrap::agentId());
        if (!$res['success']) {
            $extra = array_intersect_key($res, array_flip(['reason', 'budget', 'blockers']));
            Bootstrap::jsonResponse(['error' => $res['error']] + $extra, $res['code'] ?? 400);
        }
        // La deriva se avisa al tomar la historia, no solo al entregarla
        $drift = $this->repo->specDrift($id);
        if ($drift !== null && !$drift['ok']) {
            $res['spec_drift'] = $drift;
        }

        Bootstrap::jsonResponse($res);
    }

    /**
     * Entrega a revisión (H6). Exige: historia en "en_progreso" (409 si no) y que quien entrega sea el rol que tiene
     * el lock (403 si no). Todo se comprueba dentro de la transacción para que no haya carreras con claim/review.
     */
    public function submitForReview(string $id, array $evidence, string $roleKey, string $client = 'mcp'): void
    {
        $roleKey = trim($roleKey);
        $task = $this->repo->getTask($id);
        if (!$task) {
            Bootstrap::jsonResponse(['error' => 'Tarea no encontrada'], 404);
        }

        // Bug 5: OTRO PROYECTO
        if ($client !== 'web') {
            $activeProj = $this->repo->getActiveProject();
            $activeId = (string)($activeProj['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$id}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'. Cambia de proyecto o usa el panel web.", 409);
            }
        }

        if ($client !== 'web') {
            $reg = $this->registryFor($task);
            if (!$reg->has($roleKey, 'can_submit_evidence')) {
                Bootstrap::fail("El rol '{$roleKey}' no tiene la capacidad can_submit_evidence: no puede entregar a revisión.", 403);
            }
        }

        $rawFiles = $evidence['files_changed'] ?? [];
        if (!is_array($rawFiles)) {
            Bootstrap::fail('evidence.files_changed debe ser una lista de rutas de archivo.', 422);
        }
        $filesChanged = [];
        foreach ($rawFiles as $f) {
            if (!is_string($f) || trim($f) === '') {
                Bootstrap::fail('evidence.files_changed debe contener solo cadenas de texto no vacías.', 422);
            }
            $filesChanged[] = trim($f);
        }
        if (isset($evidence['usage'])) {
            if (!is_array($evidence['usage'])) {
                Bootstrap::fail('evidence.usage debe ser un objeto con model, tokens y estimated_cost_usd.', 422);
            }
            $usageInvalid = Repository::usageError($evidence['usage']);
            if ($usageInvalid !== null) {
                Bootstrap::fail('evidence.usage: ' . $usageInvalid, 422);
            }
        }
        $summary = trim((string)($evidence['summary'] ?? ''));
        $rawTests = $evidence['tests_run'] ?? null;

        if (!is_array($rawTests) || empty($rawTests)) {
            Bootstrap::fail('Se requiere evidencia de pruebas ejecutadas (evidence.tests_run no puede estar vacío).', 422);
        }
        $testsRun = [];
        foreach ($rawTests as $t) {
            if (!is_string($t) || trim($t) === '') {
                Bootstrap::fail('evidence.tests_run debe contener solo cadenas de texto no vacías.', 422);
            }
            $testsRun[] = trim($t);
        }

        if (mb_strlen($summary) < 20) {
            Bootstrap::fail('El resumen de entrega (evidence.summary) debe tener al menos 20 caracteres.', 422);
        }

        $evidence['files_changed'] = $filesChanged;
        $evidence['tests_run'] = $testsRun;
        $evidence['summary'] = $summary;

        // Verificación opcional de existencia real de archivos en el workspace del proyecto (AUD-02: anti path-traversal)
        if (!empty($evidence['verify_git'])) {
            // Misma resolución que review_task: una ruta relativa cuelga de la raíz de la app, no del cwd de PHP
            $ws = DoDEvidenceVerifier::workspacePath($this->repo->resolveProject($task['project_id'] ?? null));
            $wsReal = realpath($ws) ?: $ws;
            $wsNorm = rtrim(str_replace('\\', '/', $wsReal), '/') . '/';
            $missing = [];
            $outside = [];
            foreach ($filesChanged as $fp) {
                if (str_contains($fp, "\0") || preg_match('#(^|[\\\\/])\.\.([\\\\/]|$)#', $fp)) {
                    $outside[] = $fp;
                    continue;
                }
                $isAbs = str_starts_with($fp, '/') || str_starts_with($fp, '\\') || (bool)preg_match('#^[A-Za-z]:[\\\\/]#', $fp);
                $candidate = $isAbs ? $fp : rtrim($wsReal, '/\\') . DIRECTORY_SEPARATOR . ltrim($fp, '/\\');
                $candNorm = str_replace('\\', '/', $candidate);
                $inPrefix = DIRECTORY_SEPARATOR === '\\'
                    ? str_starts_with(strtolower($candNorm), strtolower($wsNorm))
                    : str_starts_with($candNorm, $wsNorm);
                if (!$inPrefix) {
                    $outside[] = $fp;
                    continue;
                }
                $resolved = realpath($candidate);
                if ($resolved === false) {
                    $missing[] = $fp;
                    continue;
                }
                $resNorm = str_replace('\\', '/', $resolved);
                $inside = DIRECTORY_SEPARATOR === '\\'
                    ? str_starts_with(strtolower($resNorm), strtolower($wsNorm))
                    : str_starts_with($resNorm, $wsNorm);
                if (!$inside) {
                    $outside[] = $fp;
                }
            }
            $evidence['git_verification'] = [
                'checked'           => true,
                'workspace'         => $wsReal,
                'missing_files'     => $missing,
                'outside_workspace' => $outside,
                'all_exist'         => empty($missing) && empty($outside),
            ];
        }

        // Spec ligada a ADR: con deriva (ADR derogada o spec cambiada tras aprobar el plan) no se entrega,
        // salvo que el agente la reconozca de forma explícita y razonada; el reconocimiento viaja en la evidencia para QA.
        $drift = $this->repo->specDrift($id);
        if ($drift !== null && !$drift['ok']) {
            $rawAck = $evidence['acknowledge_drift'] ?? '';
            if (!is_string($rawAck)) {
                Bootstrap::fail('evidence.acknowledge_drift debe ser texto.', 422);
            }
            $ack = trim($rawAck);
            if (mb_strlen($ack) < 20) {
                Bootstrap::fail('La spec de la historia tiene deriva: corrígela (set_task_spec / submit_plan) o reconócela con evidence.acknowledge_drift (motivo de al menos 20 caracteres).', 409, ['reason' => 'spec_drift', 'spec_drift' => $drift]);
            }
            $evidence['acknowledge_drift'] = mb_substr($ack, 0, 2000);
            $evidence['spec_drift'] = $drift;
        } else {
            unset($evidence['acknowledge_drift']);
        }

        // Generar sello de procedencia de autoría (AI Attribution & IP Provenance)
        $provHash = hash('sha256', "{$id}|{$roleKey}|" . microtime(true) . '|' . json_encode($evidence));
        $evidence['provenance'] = [
            'watermark'         => 'AF-PROV-' . strtoupper(substr($provHash, 0, 12)),
            'provenance_hash'   => $provHash,
            'attributable_role' => $roleKey,
            'certified_at'      => date('c')
        ];

        $agentId = Bootstrap::agentId();
        $result = Database::transaction(function (PDO $pdo) use ($id, $evidence, $roleKey, $summary, $client, $agentId) {
            $stmt = $pdo->prepare("SELECT id, status, locked_by, locked_at, locked_agent, plan_json, git_meta_json FROM tasks WHERE id = ?");
            $stmt->execute([$id]);
            $row = $stmt->fetch();
            $stmt->closeCursor();
            if (!$row) {
                return ['error' => 'Tarea no encontrada', 'code' => 404];
            }
            if (($row['status'] ?? '') !== 'en_progreso') {
                return ['error' => "La historia está en '{$row['status']}': solo se entrega a revisión una historia en 'en_progreso' (tómala antes con claim_task).", 'code' => 409];
            }
            $locker = (string)($row['locked_by'] ?? '');
            if ($locker === '' || $locker !== $roleKey) {
                return ['error' => $locker === ''
                    ? "Nadie tiene el lock de esta historia: tómala con claim_task antes de entregarla (rol indicado: '{$roleKey}')."
                    : "Solo el rol que tiene el lock ('{$locker}') puede entregar esta historia (rol indicado: '{$roleKey}').", 'code' => 403];
            }
            // Entrega solo el agente que tiene el lock vigente (no uno vencido, ajeno o sin agente)
            if (($err = Repository::requireLiveLock($row, $roleKey, $agentId, $client)) !== null) {
                return ['error' => $err, 'code' => 409];
            }
            // Plan Approval Gate: si la historia tiene plan, debe estar aprobado antes de entregar
            $plan = json_decode((string)($row['plan_json'] ?? 'null'), true);
            if ($client !== 'web' && is_array($plan) && !empty($plan['summary']) && ($plan['status'] ?? 'pending') !== 'approved') {
                $st = (string)($plan['status'] ?? 'pending');
                return ['error' => "El plan de la historia {$id} está '{$st}': debe aprobarse (approve_plan) antes de entregarla a revisión.", 'code' => 409];
            }

            // El commit que QA va a revisar: solo ese podrá sacar el PR de borrador (worktree ready)
            $gm = json_decode((string)($row['git_meta_json'] ?? 'null'), true);
            $evidence['reviewed_commit_sha'] = is_array($gm) && isset($gm['commit_sha']) && is_string($gm['commit_sha']) ? $gm['commit_sha'] : null;

            $pdo->prepare("UPDATE tasks SET status = 'revision', review_evidence_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                ->execute([json_encode($evidence, JSON_UNESCAPED_UNICODE), $id]);
            // Las reservas de archivos siguen vivas en revisión: si QA pide cambios el mismo agente retoma el código
            // sin que otro lo haya tocado. Se liberan al completarse o volver a backlog (o por caducidad).

            $this->repo->recordEvent($id, $roleKey, 'submitted_for_review', $evidence, 'mcp');
            $this->repo->fireColumnTriggers($pdo, $id, 'revision', $roleKey, $client);
            $this->repo->addComment($id, $roleKey, $roleKey, '📤', "Entregado a Revisión (Sello {$evidence['provenance']['watermark']}): {$summary}");
            return ['ok' => true];
        });

        if (isset($result['error'])) {
            Bootstrap::fail($result['error'], (int)$result['code']);
        }
        if (!empty($evidence['usage']) && is_array($evidence['usage'])) {
            $this->repo->recordExternalUsage($evidence['usage'] + ['task_id' => $id, 'role_key' => $roleKey, 'context_source' => 'mcp_submit']);
        }
        $git = $this->repo->getTask($id)['git_meta'] ?? null;
        $git = is_string($git) ? json_decode($git, true) : $git;
        $git = is_array($git) ? $git : [];
        Bootstrap::jsonResponse([
            'success'          => true,
            'task_id'          => $id,
            'status'           => 'revision',
            'git_verification' => $evidence['git_verification'] ?? null,
            'qa_requested'     => true,
            'spec_drift'       => $this->repo->specDrift($id),
            'pr_url'           => $git['pr_url'] ?? null,
            'pr_draft'         => isset($git['pr_url']) ? !empty($git['pr_draft']) : null,
            'pr_notice'        => $this->prNoticeOnSubmit($id, $git),
        ]);
    }

    /** Qué falta en el PR de la historia al entregarla: QA revisa el diff del PR, no solo la evidencia. */
    private function prNoticeOnSubmit(string $id, array $git): ?string
    {
        if (!empty($git['pr_url'])) {
            return 'PR ' . $git['pr_url'] . (!empty($git['pr_draft']) ? ' en borrador' : '')
                . ': si hiciste commits después de abrirlo, súbelos con npm run worktree -- pr ' . $id
                . '. Tras la aprobación de QA sale de borrador con npm run worktree -- ready ' . $id . '.';
        }
        if (!empty($git['branch'])) {
            return 'La rama ' . $git['branch'] . ' no tiene PR: ábrelo en borrador con npm run worktree -- pr ' . $id . ' para que QA revise el diff.';
        }
        return null;
    }

    /** Revisión de una historia: ver TaskReviewService::review (ADR-004, RFC-002). */
    public function review(string $id, string $decision, array $checklist, string $reviewerRole, ?array $verification = null, string $client = 'mcp'): void
    {
        $this->reviews->review($id, $decision, $checklist, $reviewerRole, $verification, $client);
    }

    /** Auto-consolidación determinista de memoria nodular al completar una historia. */
    public function consolidateTaskCompletionMemory(array $task): void
    {
        $this->reviews->consolidateCompletionMemory($task);
    }

    public function addComment(string $taskId, array $input): void
    {
        $task = $this->repo->getTask($taskId);
        if (!$task) {
            Bootstrap::jsonResponse(['error' => 'Tarea no encontrada'], 404);
        }

        $client = (string)($input['client'] ?? 'api');

        // Bug 5: OTRO PROYECTO
        if ($client !== 'web') {
            $activeProj = $this->repo->getActiveProject();
            $activeId = (string)($activeProj['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$taskId}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'. Cambia de proyecto o usa el panel web.", 409);
            }
        }

        $content = trim((string)($input['content'] ?? $input['message'] ?? ''));
        if ($content === '') {
            Bootstrap::jsonResponse(['error' => 'Contenido del comentario vacío'], 422);
        }

        // Bug 7: comentario <= 5000
        if (mb_strlen($content) > 5000) {
            Bootstrap::fail('El contenido del comentario no puede superar los 5000 caracteres', 422);
        }

        $role = trim((string)($input['role'] ?? ''));
        if ($role === '') {
            // Sin rol indicado: comenta quien facilita el sprint
            $role = $this->registryFor($task)->firstWith('can_facilitate_sprint', $this->board->roleIds(), 'project_manager') ?? 'project_manager';
        }
        // Bug 7: rol existente
        if (!$this->repo->roleExists($role)) {
            Bootstrap::fail("El rol '{$role}' no existe", 422);
        }

        $name = trim((string)($input['name'] ?? $role));
        $avatar = trim((string)($input['avatar'] ?? '💬'));

        $commentId = $this->repo->addComment($taskId, $role, $name, $avatar, $content);
        $this->repo->recordEvent($taskId, $role, 'comment_added', ['comment_id' => $commentId], $client);

        Bootstrap::jsonResponse(['success' => true, 'comment_id' => $commentId]);
    }

}

