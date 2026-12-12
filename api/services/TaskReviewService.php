<?php
/**
 * AgileForge - TaskReviewService
 * Revisión independiente de historias (ADR-004, RFC-002): validación del dictamen, barreras de
 * verificación y tiempo mínimo, comprobación de la DoD contra el workspace y consolidación de memoria.
 * Extraído de TaskController para separar la regla de negocio del enrutado HTTP.
 */

declare(strict_types=1);

namespace AgileForge\Services;

use AgileForge\Bootstrap;
use AgileForge\Database;
use AgileForge\Repository;
use PDO;

require_once __DIR__ . '/RoleRegistry.php';
require_once __DIR__ . '/DoDEvidenceVerifier.php';

class TaskReviewService
{
    private Repository $repo;
    private BoardService $board;

    public function __construct(Repository $repo, BoardService $board)
    {
        $this->repo = $repo;
        $this->board = $board;
    }

    /** Proyecto de la historia; si ya no existe, el proyecto activo. */
    private function resolveProject(array $task): ?array
    {
        try {
            $proj = $this->repo->resolveProject($task['project_id'] ?? null);
        } catch (\InvalidArgumentException $e) {
            $proj = $this->repo->getActiveProject();
        }
        return $proj ?: null;
    }

    /** Registro de roles del proyecto de la historia (RFC-001): las reglas se deciden por capacidades. */
    public function registryFor(array $task): RoleRegistry
    {
        return RoleRegistry::forProject($this->resolveProject($task));
    }

    /** Roles del tablero con la capacidad, para los mensajes de error. */
    public function rolesWith(RoleRegistry $reg, string $capability): string
    {
        $ids = $reg->allWith($capability, $this->board->roleIds());
        return $ids ? implode(', ', $ids) : 'ninguno';
    }

    /**
     * Revisión de una historia (ADR-004 y RFC-002 revisión independiente).
     * approve exige: estado "revision", revisor qa_security_guard, revisor distinto de quien tiene/tuvo el lock,
     * evidencia previa de entrega, bloque verification y tiempo mínimo de revisión (AGILEFORGE_MIN_REVIEW_SECONDS).
     * Si human_signoff está activo, la historia permanece en "revision" con la marca qa_approved a la espera de la firma en la web.
     * Si human_signoff está inactivo, pasa directo a "completada".
     * request_changes devuelve a "en_progreso" manteniendo el lock del desarrollador.
     */
    public function review(string $id, string $decision, array $checklist, string $reviewerRole, ?array $verification = null, string $client = 'mcp'): void
    {
        $reviewerRole = trim($reviewerRole);
        if (!in_array($decision, ['approve', 'request_changes'], true)) {
            Bootstrap::fail('Decisión inválida. Debe ser "approve" o "request_changes"', 422);
        }
        if ($reviewerRole === '') {
            Bootstrap::fail('reviewer_role es obligatorio (un rol con la capacidad can_review_tasks, p. ej. qa_security_guard).', 422);
        }

        $task = $this->repo->getTask($id);
        if (!$task) {
            Bootstrap::fail('Tarea no encontrada', 404);
        }

        // Bug 5: OTRO PROYECTO
        if ($client !== 'web') {
            $activeProj = $this->repo->getActiveProject();
            $activeId = (string)($activeProj['id'] ?? 'default');
            if (($task['project_id'] ?? '') !== $activeId) {
                Bootstrap::fail("La historia '{$id}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'. Cambia de proyecto o usa el panel web.", 409);
            }
        }

        if (($task['status'] ?? '') !== 'revision') {
            Bootstrap::fail("La historia está en '{$task['status']}': solo se revisa una historia en estado 'revision' (entrégala antes con submit_for_review).", 409);
        }

        // RFC-001: dictaminar (aprobar o pedir cambios) es una capacidad, no un ID fijo
        $reg = $this->registryFor($task);
        if (!$reg->has($reviewerRole, 'can_review_tasks')) {
            Bootstrap::fail("El rol '{$reviewerRole}' no tiene la capacidad can_review_tasks: no puede dictaminar (pueden: {$this->rolesWith($reg, 'can_review_tasks')}).", 403);
        }
        if ($decision === 'approve' && !$reg->has($reviewerRole, 'can_approve_dod')) {
            Bootstrap::fail("El rol '{$reviewerRole}' no tiene la capacidad can_approve_dod: puede pedir cambios pero no aprobar.", 403);
        }

        $humanSignoff = $this->repo->isHumanSignoffEnabled($task['project_id'] ?? null);
        $newStatus = ($decision === 'approve')
            ? ($humanSignoff ? 'revision' : 'completada')
            : 'en_progreso';

        $verificationClean = null;
        $elapsedSeconds = 0;

        if ($decision === 'approve') {
            if (!empty($task['review_evidence']['qa_approved'])) {
                Bootstrap::fail('Ya está aprobada por QA', 409);
            }
            if (in_array($reviewerRole, $this->repo->getLockRoles($id), true)) {
                Bootstrap::fail("El revisor '{$reviewerRole}' tomó o entregó esta historia: no puede aprobar su propio trabajo.", 403);
            }
            if (empty($task['review_evidence'])) {
                Bootstrap::fail('No se puede aprobar sin evidencia registrada previa de entrega (submit_for_review).', 409);
            }

            // Validación de verification (Barrera B.2)
            if (!is_array($verification)) {
                Bootstrap::fail('Se exige el bloque de verificación (verification) para aprobar una historia.', 422);
            }
            $rawCommands = $verification['commands_run'] ?? null;
            if (!is_array($rawCommands) || empty($rawCommands)) {
                Bootstrap::fail('verification.commands_run debe contener al menos un comando ejecutado.', 422);
            }
            $commandsRun = [];
            foreach ($rawCommands as $cmd) {
                if (!is_string($cmd) || trim($cmd) === '') {
                    Bootstrap::fail('verification.commands_run debe contener solo cadenas de texto no vacías.', 422);
                }
                $commandsRun[] = trim($cmd);
            }
            $notes = isset($verification['notes']) && is_string($verification['notes']) ? trim($verification['notes']) : '';
            if (mb_strlen($notes) < 30) {
                Bootstrap::fail('verification.notes debe tener al menos 30 caracteres.', 422);
            }
            $verificationClean = [
                'commands_run' => $commandsRun,
                'notes'        => $notes,
            ];
            // Spec con deriva: QA debe dejar por escrito por qué la acepta (el agente ya la reconoció al entregar)
            $drift = $this->repo->specDrift($id);
            if ($drift !== null && !$drift['ok']) {
                $driftNote = isset($verification['drift_note']) && is_string($verification['drift_note']) ? trim($verification['drift_note']) : '';
                if (mb_strlen($driftNote) < 20) {
                    Bootstrap::fail('La spec tiene deriva: para aprobar, verification.drift_note debe explicar (20+ caracteres) por qué se acepta.', 409, ['reason' => 'spec_drift', 'spec_drift' => $drift]);
                }
                $verificationClean['drift_note'] = mb_substr($driftNote, 0, 2000);
            }

            // Tiempo mínimo de revisión (Barrera B.3)
            $lastSub = $this->repo->getLastSubmissionEvent($id);
            $elapsedSeconds = isset($lastSub['elapsed_seconds']) ? (int)$lastSub['elapsed_seconds'] : 0;
            if (isset($lastSub['created_at'])) {
                $ts = strtotime($lastSub['created_at'] . ' UTC');
                if ($ts !== false) {
                    $phpElapsed = time() - $ts;
                    if ($phpElapsed > $elapsedSeconds) {
                        $elapsedSeconds = $phpElapsed;
                    }
                }
            }
            $elapsedSeconds = max(0, $elapsedSeconds);

            $rawMinSeconds = getenv('AGILEFORGE_MIN_REVIEW_SECONDS');
            if ($rawMinSeconds === false || $rawMinSeconds === null || $rawMinSeconds === '') {
                $rawMinSeconds = Bootstrap::env('AGILEFORGE_MIN_REVIEW_SECONDS', '60');
            }
            $minReviewSeconds = is_numeric($rawMinSeconds) ? (int)$rawMinSeconds : 60;

            if ($elapsedSeconds < $minReviewSeconds) {
                Bootstrap::fail(
                    "Tiempo de revisión insuficiente ({$elapsedSeconds}s transcurridos, mínimo requerido: {$minReviewSeconds}s).",
                    422,
                    ['elapsed_seconds' => $elapsedSeconds, 'min_seconds' => $minReviewSeconds]
                );
            }

            // Validación de la DoD con Git / archivos del workspace (FUERA de la transacción para no bloquear SQLite)
            $filesChanged = (array)($task['review_evidence']['files_changed'] ?? []);
            if (!empty($filesChanged)) {
                $ws = DoDEvidenceVerifier::workspacePath($this->resolveProject($task));
                $gitCheck = DoDEvidenceVerifier::verify($ws, $filesChanged);
                if (!$gitCheck['ok']) {
                    Bootstrap::fail("Rechazo de DoD: " . $gitCheck['message'], 422);
                }
            }
        }

        $result = Database::transaction(function (PDO $pdo) use ($id, $decision, $checklist, $reviewerRole, $newStatus, $humanSignoff, $verificationClean, $elapsedSeconds, $reg, $client) {
            $unblocked = [];
            $task = $this->repo->getTask($id);
            if (!$task) {
                return ['error' => 'Tarea no encontrada', 'code' => 404];
            }
            if (($task['status'] ?? '') !== 'revision') {
                return ['error' => "La historia está en '{$task['status']}': solo se revisa una historia en estado 'revision' (entrégala antes con submit_for_review).", 'code' => 409];
            }
            if ($decision === 'approve') {
                // Releído dentro de la transacción: dos approve concurrentes no pueden commitear ambos
                if (!empty($task['review_evidence']['qa_approved'])) {
                    return ['error' => 'Ya está aprobada por QA', 'code' => 409];
                }
                if (!$reg->has($reviewerRole, 'can_review_tasks') || !$reg->has($reviewerRole, 'can_approve_dod')) {
                    return ['error' => "El rol '{$reviewerRole}' no puede aprobar historias.", 'code' => 403];
                }
                if (in_array($reviewerRole, $this->repo->getLockRoles($id), true)) {
                    return ['error' => "El revisor '{$reviewerRole}' tomó o entregó esta historia: no puede aprobar su propio trabajo.", 'code' => 403];
                }
                if (empty($task['review_evidence'])) {
                    return ['error' => 'No se puede aprobar sin evidencia registrada previa de entrega (submit_for_review).', 'code' => 409];
                }

                $evidence = is_array($task['review_evidence'] ?? null)
                    ? $task['review_evidence']
                    : (json_decode((string)($task['review_evidence_json'] ?? ''), true) ?: []);
                $evidence['verification'] = $verificationClean;
                $evidence['review_duration_seconds'] = $elapsedSeconds;
                $evidence['qa_approved'] = [
                    'reviewer'                => $reviewerRole,
                    'approved_at'             => date('c'),
                    'checklist'               => $checklist,
                    'verification'            => $verificationClean,
                    'review_duration_seconds' => $elapsedSeconds,
                ];

                $evidenceJson = json_encode($evidence, JSON_UNESCAPED_UNICODE);

                if ($humanSignoff) {
                    // Firma humana activa: permanece en revisión, se libera el lock, se marca qa_approved
                    $pdo->prepare("UPDATE tasks SET status = 'revision', locked_by = NULL, locked_agent = NULL, locked_at = NULL, review_evidence_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                        ->execute([$evidenceJson, $id]);

                    $payload = [
                        'decision'                => 'approve',
                        'checklist'               => $checklist,
                        'verification'            => $verificationClean,
                        'reviewer'                => $reviewerRole,
                        'review_duration_seconds' => $elapsedSeconds,
                        'qa_approved'             => true,
                    ];
                    $this->repo->recordEvent($id, $reviewerRole, 'qa_approved', $payload, 'mcp');

                    $comment = "✅ Aprobada por {$reviewerRole} ({$elapsedSeconds}s). Falta firma humana en el panel web.";
                    $this->repo->addComment($id, $reviewerRole, $reviewerRole, '🔍', $comment);
                } else {
                    // Firma humana inactiva: pasa a completada directamente
                    $pdo->prepare("UPDATE tasks SET status = 'completada', locked_by = NULL, locked_agent = NULL, locked_at = NULL, review_evidence_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                        ->execute([$evidenceJson, $id]);
                    $pdo->prepare("DELETE FROM file_leases WHERE task_id = ?")->execute([$id]);

                    $payload = [
                        'decision'                => 'approve',
                        'checklist'               => $checklist,
                        'verification'            => $verificationClean,
                        'reviewer'                => $reviewerRole,
                        'status'                  => 'completada',
                        'review_duration_seconds' => $elapsedSeconds,
                    ];
                    $this->repo->recordEvent($id, $reviewerRole, 'task_reviewed', $payload, 'mcp');
                    $unblocked = $this->repo->fireColumnTriggers($pdo, $id, 'completada', $reviewerRole, $client);

                    $comment = "✅ Tarea aprobada por {$reviewerRole} ({$elapsedSeconds}s). Cumplimiento DoD verificado.";
                    $this->repo->addComment($id, $reviewerRole, $reviewerRole, '🔍', $comment);
                }
            } else {
                // Cambios solicitados: vuelve a desarrollo y el lock del desarrollador se mantiene (se renueva)
                $hadQaApproved = !empty($task['review_evidence']['qa_approved']);
                $evidence = is_array($task['review_evidence'] ?? null)
                    ? $task['review_evidence']
                    : (json_decode((string)($task['review_evidence_json'] ?? ''), true) ?: []);

                if ($hadQaApproved) {
                    unset($evidence['qa_approved']);
                }
                $evidenceJson = json_encode($evidence, JSON_UNESCAPED_UNICODE);

                $pdo->prepare("UPDATE tasks SET status = 'en_progreso', review_evidence_json = ?, locked_at = CASE WHEN locked_by IS NOT NULL AND locked_by != '' THEN CURRENT_TIMESTAMP ELSE locked_at END, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                    ->execute([$evidenceJson, $id]);

                $payload = ['decision' => $decision, 'checklist' => $checklist, 'reviewer' => $reviewerRole, 'status' => 'en_progreso'];
                $this->repo->recordEvent($id, $reviewerRole, 'task_reviewed', $payload, 'mcp');
                $this->repo->resetPrReady($pdo, $id, $reviewerRole, $client, 'request_changes');

                if ($hadQaApproved) {
                    $this->repo->recordEvent($id, $reviewerRole, 'qa_approval_revoked', [
                        'reason'   => 'request_changes',
                        'reviewer' => $reviewerRole,
                    ], 'mcp');
                }

                $comment = "⚠️ Cambios solicitados por {$reviewerRole}. Se regresa a desarrollo.";
                $this->repo->addComment($id, $reviewerRole, $reviewerRole, '🔍', $comment);
            }
            return ['ok' => true, 'unblocked' => $unblocked];
        });

        if (isset($result['error'])) {
            Bootstrap::fail($result['error'], (int)$result['code']);
        }

        if ($decision === 'approve') {
            if (!$humanSignoff) {
                $approvedTask = $this->repo->getTask($id);
                if ($approvedTask) {
                    $this->consolidateCompletionMemory($approvedTask);
                }
            }
        } else {
            $memId = 'MEM-TASK-' . preg_replace('/[^A-Za-z0-9_-]/', '-', $id);
            $this->repo->toggleMemory($memId, false);
        }

        $after = $this->repo->getTask($id) ?: [];
        $git = $after['git_meta'] ?? null;
        if (is_string($git)) {
            $git = json_decode($git, true);
        }
        $git = is_array($git) ? $git : [];
        $out = [
            'success'               => true,
            'task_id'               => $id,
            'status'                => $newStatus,
            'decision'              => $decision,
            'qa_approved'           => ($decision === 'approve'),
            'human_signoff_pending' => ($decision === 'approve' && $humanSignoff),
            'pr_url'                => $git['pr_url'] ?? null,
            'pr_ready'              => !empty($git['pr_ready']),
            'pr_draft'              => isset($git['pr_url']) ? !empty($git['pr_draft']) : null,
            'unblocked'             => $result['unblocked'] ?? [],
        ];
        if ($decision === 'approve') {
            if (empty($git['pr_url'])) {
                $out['pr_notice'] = 'La historia no tiene PR enlazado (link_git pr_url): no hay nada que sacar de borrador.';
            } elseif ($humanSignoff) {
                $out['pr_notice'] = 'El PR sigue en borrador hasta la firma humana en el panel; después: npm run worktree -- ready ' . $id;
            } elseif (empty($git['pr_draft'])) {
                $out['pr_notice'] = 'El PR ya no está en borrador: no hace falta npm run worktree -- ready.';
            } else {
                $out['pr_notice'] = 'PR listo: ejecuta npm run worktree -- ready ' . $id . ' (gh pr ready).';
            }
        }
        Bootstrap::jsonResponse($out);
    }

    /**
     * Auto-consolidación determinista de memoria nodular al completar una historia.
     */
    public function consolidateCompletionMemory(array $task): void
    {
        try {
            $projectId = (string)($task['project_id'] ?? 'default');
            $roleId = trim((string)($task['assigned_to'] ?? '')) ?: 'all';
            $evidence = is_array($task['review_evidence'] ?? null)
                ? $task['review_evidence']
                : (json_decode((string)($task['review_evidence_json'] ?? ''), true) ?: []);

            $evidenceSummary = trim((string)($evidence['summary'] ?? ''));
            $title = "Completada: {$task['id']} - " . mb_substr((string)($task['title'] ?? ''), 0, 70);

            $content = $evidenceSummary !== ''
                ? $evidenceSummary
                : "Historia completada exitosamente. DoD: " . (string)($task['dod'] ?? 'Verificada');

            if (!empty($evidence['files_changed'])) {
                $content .= "\nArchivos: " . implode(', ', array_slice((array)$evidence['files_changed'], 0, 6));
            }

            $points = (int)($task['story_points'] ?? 2);
            $importance = min(10, max(5, $points + 3));
            $memId = 'MEM-TASK-' . preg_replace('/[^A-Za-z0-9_-]/', '-', (string)$task['id']);

            $this->repo->saveMemory([
                'id'               => $memId,
                'project_id'       => $projectId,
                'role_id'          => $roleId,
                'node_type'        => 'progress',
                'title'            => $title,
                'content_text'     => $content,
                'importance_score' => $importance,
                'is_active'        => 1,
            ], true); // nodo propio del sistema: sigue a la historia si cambió de proyecto
        } catch (\Throwable $e) {
            Bootstrap::log("Error consolidando memoria de tarea {$task['id']}: " . $e->getMessage());
        }
    }
}
