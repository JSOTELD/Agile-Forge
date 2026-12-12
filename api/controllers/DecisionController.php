<?php
/**
 * AgileForge - DecisionController (ADR)
 * Gestión y registro de Decisiones Arquitectónicas y de Ingeniería.
 */

declare(strict_types=1);

namespace AgileForge\Controllers;

require_once dirname(__DIR__) . '/services/BoardService.php';

use AgileForge\Bootstrap;
use AgileForge\Database;
use AgileForge\Repository;
use PDO;

class DecisionController
{
    private Repository $repo;

    public function __construct()
    {
        $this->repo = new Repository();
    }

    public function list(array $query = []): void
    {
        $limit = isset($query['limit']) && is_numeric($query['limit']) ? max(1, min(200, (int)$query['limit'])) : null;
        $projectFilter = isset($query['project']) ? trim((string)$query['project']) : '';
        $pdo = Database::getPdo();
        $sql = "SELECT * FROM decisions";
        $params = [];
        if ($projectFilter !== '') {
            $sql .= " WHERE project_id = ?";
            $params[] = $projectFilter;
        }
        $sql .= " ORDER BY created_at DESC, rowid DESC" . ($limit ? " LIMIT {$limit}" : '');
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $decisions = $stmt->fetchAll();
        Bootstrap::jsonResponse(['success' => true, 'count' => count($decisions), 'decisions' => $decisions]);
    }

    public function record(array $input): void
    {
        $title = trim((string)($input['title'] ?? ''));
        $context = trim((string)($input['context'] ?? ''));
        $decision = trim((string)($input['decision'] ?? ''));
        $consequences = trim((string)($input['consequences'] ?? ''));
        $rawStatus = $input['status'] ?? 'accepted';
        if (!is_string($rawStatus) || ($status = \AgileForge\Repository::normalizeDecisionStatus($rawStatus === '' ? 'accepted' : $rawStatus)) === null) {
            Bootstrap::fail('status debe ser uno de: ' . implode(', ', array_keys(\AgileForge\Repository::decisionStatuses())) . '.', 422);
        }

        if ($title === '' || $decision === '') {
            Bootstrap::jsonResponse(['error' => 'El título y la decisión son obligatorios para un ADR'], 422);
        }

        $projectId = isset($input['project_id']) ? trim((string)$input['project_id']) : '';
        if ($projectId !== '' && !$this->repo->projectExists($projectId)) {
            Bootstrap::fail("El proyecto '{$projectId}' no existe", 422);
        }

        $driftTasks = [];
        if (!empty($input['id'])) {
            $id = trim((string)$input['id']);
            try {
                $driftTasks = $this->repo->recordDecision($id, $title, $context, $decision, $consequences, $status, $projectId !== '' ? $projectId : null);
            } catch (\RuntimeException $e) {
                $code = $e->getCode();
                Bootstrap::fail($e->getMessage(), ($code >= 400 && $code < 600) ? $code : 409);
            }
        } else {
            // ID secuencial: un ID aleatorio podía coincidir con uno existente y sobrescribirlo
            $id = (new \AgileForge\Services\BoardService($this->repo))->recordDecision($title, $context, $decision, $consequences, $status, $projectId !== '' ? $projectId : null);
        }

        Bootstrap::jsonResponse([
            'success'  => true,
            'decision' => [
                'id'           => $id,
                'title'        => $title,
                'context'      => $context,
                'decision'     => $decision,
                'consequences' => $consequences,
                'status'       => $status,
                'project_id'   => $projectId !== '' ? $projectId : (string)($this->repo->getActiveProject()['id'] ?? 'default')
            ],
            // Historias abiertas que citan la ADR y recibieron el aviso spec_drift_detected
            'spec_drift_tasks' => $driftTasks,
        ], 201);
    }
}

