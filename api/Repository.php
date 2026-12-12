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
require_once __DIR__ . '/RepositoryFullState.php';
require_once __DIR__ . '/RepositoryReadModels.php';
require_once __DIR__ . '/RepositoryMemory.php';
require_once __DIR__ . '/RepositoryCoordination.php';
require_once __DIR__ . '/RepositoryInnovation.php';

use AgileForge\Services\EngineService;
use AgileForge\Services\LlmService;
use PDO;

class Repository
{
    use RepositoryFullState;
    use RepositoryReadModels;
    use RepositoryMemory;
    use RepositoryCoordination;
    use RepositoryInnovation;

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
        $row['spec'] = json_decode((string)($row['spec_json'] ?? 'null'), true);
        unset($row['skills_json'], $row['review_evidence_json'], $row['depends_on_json'], $row['handoff_json'], $row['git_meta_json'], $row['plan_json'], $row['spec_json']);
        $row['blocked_by'] = $this->blockedBy($row['depends_on']);
        $row['budget'] = $this->budgetStatus($id);
        $row['spec_drift'] = is_array($row['spec']) ? $this->specDrift($id) : null;

        // Agregar comentarios y eventos
        $cStmt = $this->db->prepare("SELECT * FROM comments WHERE task_id = ? ORDER BY created_at ASC");
        $cStmt->execute([$id]);
        $row['comments'] = $cStmt->fetchAll();

        $eStmt = $this->db->prepare("SELECT * FROM task_events WHERE task_id = ? ORDER BY created_at ASC");
        $eStmt->execute([$id]);
        $row['events'] = $eStmt->fetchAll();

        return $row;
    }

    /**
     * Cambia el estado de una historia. Devuelve ['success' => bool, 'error' => ?, 'code' => ?].
     * Fuera del panel web, el lock vigente se comprueba dentro de la transacción (rol y agente concreto).
     */
    public function updateTaskStatus(string $id, string $status, ?string $note = null, ?string $roleKey = null, ?string $client = 'api', ?string $agentId = null): array
    {
        $validStatuses = ['backlog', 'en_progreso', 'revision', 'completada'];
        if (!in_array($status, $validStatuses, true)) {
            return ['success' => false, 'error' => "Estado inválido: '{$status}'.", 'code' => 422];
        }

        return Database::transaction(function (PDO $pdo) use ($id, $status, $note, $roleKey, $client, $agentId) {
            $ps = $pdo->prepare("SELECT status FROM tasks WHERE id = ?");
            $ps->execute([$id]);
            $prevStatus = $ps->fetchColumn();
            $ps->closeCursor();
            $prevStatus = $prevStatus === false ? null : (string)$prevStatus;
            if ($client !== 'web') {
                $lStmt = $pdo->prepare("SELECT status, review_evidence_json, locked_by, locked_at, locked_agent FROM tasks WHERE id = ?");
                $lStmt->execute([$id]);
                $lock = $lStmt->fetch();
                $lStmt->closeCursor();
                if (!$lock) {
                    return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
                }
                // Releído dentro de la transacción: una historia firmada o aprobada por QA no la mueve un agente
                if ($lock['status'] === 'completada') {
                    return ['success' => false, 'error' => 'La historia está completada (firmada por un humano): solo el panel web puede reabrirla.', 'code' => 409];
                }
                $ev = json_decode((string)($lock['review_evidence_json'] ?? ''), true) ?: [];
                if ($lock['status'] === 'revision' && !empty($ev['qa_approved'])) {
                    return ['success' => false, 'error' => 'Aprobada por QA: espera la firma humana en el panel', 'code' => 409];
                }
                if (($err = self::lockConflict($lock, (string)$roleKey, $agentId, (string)$client)) !== null) {
                    return ['success' => false, 'error' => $err, 'code' => 409];
                }
                // En revisión solo el rol que la entregó la retira; si el lock venció, nadie más la revierte
                $lockOwner = trim((string)($lock['locked_by'] ?? ''));
                if ($lock['status'] === 'revision' && $status !== 'revision' && $lockOwner !== '' && (string)$roleKey !== $lockOwner) {
                    return ['success' => false, 'error' => "La historia {$id} está en revisión: la decide el revisor con review_task.", 'code' => 409];
                }
                // Empezar una historia sin lock salta dependencias y capacidades: eso solo lo hace claim_task
                $lockLive = trim((string)($lock['locked_by'] ?? '')) !== ''
                    && (time() - (self::utcTimestamp($lock['locked_at'] ?? null) ?? 0)) < 1800;
                if ($status === 'en_progreso' && $lock['status'] !== 'en_progreso' && !$lockLive) {
                    return ['success' => false, 'error' => "Nadie tiene el lock de la historia {$id}: tómala con claim_task (o claim_next_task), que comprueba dependencias y capacidades.", 'code' => 409];
                }
            }
            // ADR-004: el lock se libera al pasar a completada o backlog
            $release = in_array($status, ['completada', 'backlog'], true) ? ', locked_by = NULL, locked_agent = NULL, locked_at = NULL' : '';
            if ($client !== 'web') {
                // Escritura condicionada a lo leído: si el estado o el lock cambiaron entre la lectura y aquí, no se pisa
                $stmt = $pdo->prepare("UPDATE tasks SET status = ?{$release}, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ? AND status = ? AND IFNULL(locked_by, '') = ? AND IFNULL(locked_agent, '') = ?");
                $stmt->execute([$status, $id, $lock['status'], (string)($lock['locked_by'] ?? ''), (string)($lock['locked_agent'] ?? '')]);
                if ($stmt->rowCount() === 0) {
                    return ['success' => false, 'error' => "La historia {$id} cambió mientras se actualizaba: vuelve a leerla e inténtalo de nuevo.", 'code' => 409];
                }
            } else {
                $stmt = $pdo->prepare("UPDATE tasks SET status = ?{$release}, updated_at = CURRENT_TIMESTAMP WHERE id = ?");
                $stmt->execute([$status, $id]);
            }
            if (in_array($status, ['completada', 'backlog'], true)) {
                $pdo->prepare("DELETE FROM file_leases WHERE task_id = ?")->execute([$id]);
            }

            // Registrar evento en historial
            $eStmt = $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, ?, ?)");
            $payload = json_encode(['status' => $status, 'note' => $note], JSON_UNESCAPED_UNICODE);
            $eStmt->execute([$id, $roleKey, $client, 'status_change', $payload]);
            // Disparadores de columna: a Revisión avisa a QA; a Completada desbloquea dependientes.
            // Solo si el estado cambia: repetir el mismo estado no vuelve a pedir QA ni a desbloquear.
            $unblocked = $this->fireColumnTriggers($pdo, $id, $status, $roleKey, (string)$client, $prevStatus);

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

            return ['success' => true, 'unblocked' => $unblocked];
        });
    }

    public function roleExists(string $roleId): bool
    {
        $stmt = $this->db->prepare("SELECT COUNT(*) FROM roles WHERE id = ?");
        $stmt->execute([$roleId]);
        return (int)$stmt->fetchColumn() > 0;
    }

    public function claimTask(string $id, string $roleKey, string $client = 'mcp', ?string $agentId = null): array
    {
        if (!$this->roleExists($roleKey)) {
            return ['success' => false, 'error' => "El rol '{$roleKey}' no existe", 'code' => 422];
        }
        // Un lock sin agente no se puede atribuir ni proteger frente a otros directores del rol
        if ($client !== 'web' && ($agentId === null || $agentId === '')) {
            return ['success' => false, 'error' => 'Para tomar historias el agente debe identificarse: envía agent_id (o la cabecera X-AgileForge-Agent) con su clave.', 'code' => 422];
        }

        return Database::transaction(function (PDO $pdo) use ($id, $roleKey, $client, $agentId) {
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
            // En revisión la historia la decide el revisor: tomarla (aunque el lock haya vencido) borraría la entrega
            if (($task['status'] ?? '') === 'revision' && $client !== 'web') {
                return [
                    'success' => false,
                    'error'   => "La historia {$id} está en revisión: la decide el revisor con review_task (si pide cambios, vuelve a en_progreso).",
                    'code'    => 409
                ];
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

            // Verificar lock existente (rol y, con varios directores del mismo rol, agente concreto; vence a los 30 min)
            if (($err = self::lockConflict($task, $roleKey, $agentId, $client)) !== null) {
                return ['success' => false, 'error' => $err, 'code' => 409];
            }

            return $this->writeClaim($pdo, $id, $roleKey, $client, $agentId, 'claim_task');
        });
    }

    /** Escribe el lock de una historia y su evento 'claimed'. Llamar solo dentro de Database::transaction. */
    private function writeClaim(PDO $pdo, string $id, string $roleKey, string $client, ?string $agentId, string $action): array
    {
        // Presupuesto de coste: al 100 % un agente no toma la historia; al 80 % la toma con aviso
        $gate = $this->budgetGate($id, $client);
        if (!$gate['ok']) {
            return ['success' => false, 'error' => $gate['error'], 'code' => $gate['code'], 'reason' => $gate['reason'], 'budget' => $gate['budget']];
        }
        $uStmt = $pdo->prepare("UPDATE tasks SET locked_by = ?, locked_agent = ?, locked_at = CURRENT_TIMESTAMP, status = 'en_progreso', assigned_to = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?");
        $uStmt->execute([$roleKey, $agentId, $roleKey, $id]);

        $eStmt = $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, ?, ?)");
        $payload = json_encode(['action' => $action, 'role' => $roleKey, 'agent_id' => $agentId], JSON_UNESCAPED_UNICODE);
        $eStmt->execute([$id, $roleKey, $client, 'claimed', $payload]);

        $out = ['success' => true, 'task_id' => $id, 'locked_by' => $roleKey, 'locked_agent' => $agentId];
        if (!empty($gate['warning'])) {
            $out['budget_warning'] = $gate['warning'];
        }
        return $out;
    }

    /**
     * Toma atómicamente la siguiente historia libre del rol (backlog, sin dependencias pendientes, por prioridad).
     * Elegir y bloquear ocurren en la misma transacción BEGIN IMMEDIATE: dos directores nunca reciben la misma historia.
     */
    public function claimNextTask(?string $projectId, string $roleKey, string $client = 'mcp', ?string $agentId = null): array
    {
        if (!$this->roleExists($roleKey)) {
            return ['success' => false, 'error' => "El rol '{$roleKey}' no existe", 'code' => 422];
        }
        // Un lock sin agente no se puede atribuir ni proteger frente a otros directores del rol
        if ($client !== 'web' && ($agentId === null || $agentId === '')) {
            return ['success' => false, 'error' => 'Para tomar historias el agente debe identificarse: envía agent_id (o la cabecera X-AgileForge-Agent) con su clave.', 'code' => 422];
        }
        return Database::transaction(function (PDO $pdo) use ($projectId, $roleKey, $client, $agentId) {
            $next = $this->getNextUnblockedTask($projectId, $roleKey);
            if (empty($next['task'])) {
                return [
                    'success'       => true,
                    'task'          => null,
                    'project_id'    => $next['project_id'],
                    'blocked_count' => $next['blocked_count'],
                    'budget_blocked_count' => $next['budget_blocked_count'] ?? 0,
                ];
            }
            $id = (string)$next['task']['id'];
            $res = $this->writeClaim($pdo, $id, $roleKey, $client, $agentId, 'claim_next_task');
            if (empty($res['success'])) {
                return $res + ['task_id' => $id, 'project_id' => $next['project_id']];
            }
            $task = $next['task'];
            $task['status'] = 'en_progreso';
            return $res + ['task' => $task, 'project_id' => $next['project_id'], 'blocked_count' => $next['blocked_count']];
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

    /**
     * Crea o actualiza una ADR con id fijo. Si pasa a un estado no vigente, avisa a las historias abiertas que la citan.
     * Devuelve los ids de las historias avisadas.
     */
    public function recordDecision(string $id, string $title, string $context, string $decision, string $consequences, string $status = 'accepted', ?string $projectId = null, string $client = 'api'): array
    {
        $canon = self::normalizeDecisionStatus($status);
        if ($canon === null) {
            throw new \RuntimeException("Estado de decisión desconocido '{$status}'. Válidos: " . implode(', ', array_keys(self::decisionStatuses())) . '.', 422);
        }
        $status = $canon;
        $projectId = ($projectId !== null && trim($projectId) !== '') ? trim($projectId) : (string)($this->getActiveProject()['id'] ?? 'default');
        $chk = $this->db->prepare("SELECT project_id, status FROM decisions WHERE id = ?");
        $chk->execute([$id]);
        $prev = $chk->fetch();
        $chk->closeCursor();
        $existingProj = $prev ? $prev['project_id'] : false;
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

        $prevCanon = $prev ? self::normalizeDecisionStatus((string)$prev['status']) : null;
        if (self::decisionRetired($status) && $prevCanon !== $status) {
            return $this->notifyDecisionDrift($id, $projectId, $status, $client);
        }
        return [];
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

}