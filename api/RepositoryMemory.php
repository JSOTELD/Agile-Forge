<?php
/**
 * AgileForge - Memoria nodular por proyecto y rol.
 * Trait extraído de Repository.php (B-13). Lo usa solo la clase Repository y accede a su estado ($this->db, $this->llm).
 */

declare(strict_types=1);

namespace AgileForge;

use AgileForge\Services\EngineService;
use AgileForge\Services\LlmService;
use PDO;

trait RepositoryMemory
{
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
}
