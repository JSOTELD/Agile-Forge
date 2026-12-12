<?php
/**
 * AgileForge - BoardService
 * Operaciones del tablero compartidas por la web, el MCP y el Director:
 * IDs únicos, historias del proyecto activo, decisiones (ADR) y sprint.
 */

declare(strict_types=1);

namespace AgileForge\Services;

use AgileForge\Bootstrap;
use AgileForge\Database;
use AgileForge\Repository;
use InvalidArgumentException;
use PDO;
use RuntimeException;

require_once __DIR__ . '/RoleRegistry.php';
require_once __DIR__ . '/TeamCatalog.php';

class BoardService
{
    public const STATUSES = ['backlog', 'en_progreso', 'revision', 'completada'];
    public const PRIORITIES = ['critica', 'alta', 'media', 'baja'];
    public const FIBONACCI = [1, 2, 3, 5, 8, 13];

    private Repository $repo;
    private PDO $pdo;

    public function __construct(?Repository $repo = null)
    {
        $this->repo = $repo ?? new Repository();
        $this->pdo = Database::getPdo();
    }

    public function activeProjectId(): string
    {
        return (string)($this->repo->getActiveProject()['id'] ?? 'default');
    }

    /**
     * Siguiente ID libre con prefijo (US-, MEET-, ADR-): toma el mayor número existente + 1.
     * Evita las colisiones de clave primaria de los IDs aleatorios.
     * Llamar SIEMPRE dentro de Database::transaction() (BEGIN IMMEDIATE): así la lectura del máximo y el INSERT
     * son atómicos y varios workers concurrentes no obtienen el mismo ID.
     */
    public static function nextId(PDO $pdo, string $table, string $prefix, int $pad = 3): string
    {
        if (!in_array($table, ['tasks', 'meetings', 'decisions'], true)) {
            throw new InvalidArgumentException('Tabla no permitida');
        }
        $stmt = $pdo->prepare("SELECT id FROM {$table} WHERE id LIKE ?");
        $stmt->execute([$prefix . '%']);
        $max = 0;
        foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $id) {
            if (preg_match('/^' . preg_quote($prefix, '/') . '(\d+)$/', (string)$id, $m)) {
                $max = max($max, (int)$m[1]);
            }
        }
        $check = $pdo->prepare("SELECT 1 FROM {$table} WHERE id = ?");
        do {
            $max++;
            $candidate = $prefix . str_pad((string)$max, $pad, '0', STR_PAD_LEFT);
            $check->execute([$candidate]);
        } while ($check->fetchColumn());
        return $candidate;
    }

    /** Story points: el valor Fibonacci más cercano (4 → 3, 6 → 5, 10 → 8, 20 → 13); vacío o inválido → 3. */
    public static function fibonacci($value): int
    {
        if (!is_numeric($value)) {
            return 3;
        }
        $v = (float)$value;
        if ($v <= 0) {
            return 3;
        }
        $best = 3;
        $bestDiff = PHP_FLOAT_MAX;
        foreach (self::FIBONACCI as $f) {
            $d = abs($f - $v);
            if ($d < $bestDiff) {
                $best = $f;
                $bestDiff = $d;
            }
        }
        return $best;
    }

    public function roleIds(): array
    {
        return $this->pdo->query("SELECT id FROM roles ORDER BY id")->fetchAll(PDO::FETCH_COLUMN) ?: [];
    }

    /** Roles del equipo elegido (por defecto, el del proyecto activo): a quién se ofrece asignar o convocar. */
    public function teamRoleIds(?string $teamId = null): array
    {
        return TeamCatalog::members($teamId ?? $this->repo->getTeamId($this->activeProjectId()), $this->roleIds(), $this->registry());
    }

    /** Registro de roles del proyecto activo (RFC-001). */
    public function registry(): RoleRegistry
    {
        return RoleRegistry::forProject($this->repo->getActiveProject() ?: null);
    }

    /** Rol con la capacidad, primero en el equipo activo; $preferred gana si la tiene y quien orquesta va al final. */
    public function roleWith(string $capability, ?string $preferred = null): ?string
    {
        $reg = $this->registry();
        $team = $this->teamRoleIds();
        $orchestrators = $reg->allWith('can_orchestrate', $team);
        return $reg->firstWith($capability, [...array_diff($team, $orchestrators), ...$orchestrators], $preferred)
            ?? $reg->firstWith($capability, $this->roleIds(), $preferred);
    }

    /** A quién va una historia sin asignar: quien facilita el sprint; si no hay, el primero que puede tomarla. */
    public function defaultAssignee(): string
    {
        return $this->roleWith('can_facilitate_sprint', 'project_manager')
            ?? $this->roleWith('can_claim_tasks')
            ?? 'project_manager';
    }

    /** Quien orquesta el equipo (el Director en el pack core). */
    public function orchestratorRole(): ?string
    {
        return $this->roleWith('can_orchestrate', 'director');
    }

    public function role(string $roleId): ?array
    {
        $stmt = $this->pdo->prepare("SELECT * FROM roles WHERE id = ?");
        $stmt->execute([$roleId]);
        $row = $stmt->fetch();
        $stmt->closeCursor();
        return $row ?: null;
    }

    /** Busca un rol por id exacto, slug de agente/alias legado o nombre aproximado (útil para lo que escribe una IA). */
    public function matchRoleId(string $text): ?string
    {
        $text = trim($text);
        if ($text === '') {
            return null;
        }
        $roles = $this->pdo->query("SELECT id, name, alias FROM roles")->fetchAll();
        $idsByLow = [];
        foreach ($roles as $r) {
            $idsByLow[mb_strtolower((string)$r['id'])] = (string)$r['id'];
            if (strcasecmp((string)$r['id'], $text) === 0) {
                return (string)$r['id'];
            }
        }

        $low = mb_strtolower($text);
        $snake = str_replace('-', '_', $low);
        if (isset($idsByLow[$snake])) {
            return $idsByLow[$snake];
        }

        $legacyMap = [
            'chief-architect'   => 'lead_architect',
            'chief_architect'   => 'lead_architect',
            'backend'           => 'backend_architect',
            'frontend'          => 'frontend_master',
            'qa-security'       => 'qa_security_guard',
            'qa_security'       => 'qa_security_guard',
            'legal-compliance'  => 'legal_counsel',
            'legal_compliance'  => 'legal_counsel',
            'creative-director' => 'creative_director',
            'project-manager'   => 'project_manager',
            'devops-release'    => 'devops_release',
            'devops_release'    => 'devops_release',
            'data-performance'  => 'data_performance',
            'data_performance'  => 'data_performance',
            'mcp-integrator'    => 'mcp_integrator',
            'mcp_integrator'    => 'mcp_integrator',
            'a11y-ux-auditor'   => 'a11y_ux_auditor',
            'a11y_ux_auditor'   => 'a11y_ux_auditor',
            'graph-curator'     => 'graph_curator',
            'graph_curator'     => 'graph_curator',
            'tester'            => 'tester',
        ];
        if (isset($legacyMap[$low]) && isset($idsByLow[$legacyMap[$low]])) {
            return $idsByLow[$legacyMap[$low]];
        }

        try {
            foreach ($this->registry()->all() as $regId => $regRole) {
                $agentSlug = mb_strtolower(trim((string)($regRole['agent'] ?? '')));
                if ($agentSlug !== '' && $agentSlug === $low && isset($idsByLow[mb_strtolower((string)$regId)])) {
                    return $idsByLow[mb_strtolower((string)$regId)];
                }
            }
        } catch (\Throwable $e) {
            // Si el registro en archivos no está disponible, se continúa con la coincidencia de BD
        }

        foreach ($roles as $r) {
            if (str_contains(mb_strtolower($r['name'] . ' ' . $r['alias'] . ' ' . $r['id']), $low)) {
                return (string)$r['id'];
            }
        }
        return null;
    }

    // ------------------------------------------------------------------
    // Historias
    // ------------------------------------------------------------------

    public function listTasks(array $filters = [], int $limit = 80): array
    {
        $sql = "SELECT id, title, status, assigned_to, priority, story_points, dod, locked_by, updated_at FROM tasks WHERE project_id = ?";
        $params = [$this->activeProjectId()];
        if (!empty($filters['status']) && in_array($filters['status'], self::STATUSES, true)) {
            $sql .= " AND status = ?";
            $params[] = $filters['status'];
        }
        if (!empty($filters['role'])) {
            $sql .= " AND assigned_to = ?";
            $params[] = $filters['role'];
        }
        $sql .= " ORDER BY CASE status WHEN 'en_progreso' THEN 0 WHEN 'revision' THEN 1 WHEN 'backlog' THEN 2 ELSE 3 END,
                  CASE priority WHEN 'critica' THEN 0 WHEN 'alta' THEN 1 WHEN 'media' THEN 2 ELSE 3 END, created_at DESC LIMIT " . (int)$limit;
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll();
    }

    public function createTask(array $in, string $client = 'api', ?string $actor = null): array
    {
        $title = trim((string)($in['title'] ?? ''));
        if ($title === '') {
            throw new InvalidArgumentException('El título de la historia es obligatorio');
        }
        if (mb_strlen($title) > 200) {
            throw new InvalidArgumentException('El título de la historia no puede superar los 200 caracteres');
        }
        $assigned = trim((string)($in['assigned_to'] ?? ''));
        if ($assigned === '') {
            $assigned = $this->defaultAssignee();
        }
        $matched = $this->matchRoleId($assigned);
        if ($matched === null) {
            throw new InvalidArgumentException("El rol '{$assigned}' no existe");
        }
        $points = self::fibonacci($in['story_points'] ?? 3);
        $priority = in_array($in['priority'] ?? '', self::PRIORITIES, true) ? $in['priority'] : 'media';
        // Solo el panel web crea historias fuera de backlog: un agente no puede saltarse claim (lock) ni submit_for_review (evidencia)
        $status = $client === 'web' && in_array($in['status'] ?? '', ['backlog', 'en_progreso', 'revision'], true) ? $in['status'] : 'backlog';
        $userStory = trim((string)($in['user_story'] ?? ''));
        $dod = trim((string)($in['dod'] ?? ''));
        if ($dod === '') {
            $dod = 'Criterios de aceptación verificados, sin errores y revisado por QA.';
        }
        $description = trim((string)($in['description'] ?? ''));
        $skills = $this->repo->cleanSkillIds(is_array($in['skills'] ?? null) ? $in['skills'] : []);
        if (!$skills) {
            $role = $this->role($matched);
            $skills = array_slice(json_decode((string)($role['assigned_skills_json'] ?? '[]'), true) ?: [], 0, 3);
        }
        $prompt = trim((string)($in['prompt_template'] ?? ''));
        $projectId = !empty($in['project_id']) ? (string)$in['project_id'] : $this->activeProjectId();
        if (!$this->repo->projectExists($projectId)) {
            throw new InvalidArgumentException("El proyecto '{$projectId}' no existe");
        }

        $dependsOn = isset($in['depends_on']) ? $this->normalizeDependsOn($in['depends_on'], $projectId, null) : [];
        $dependsOnJson = $dependsOn ? json_encode($dependsOn, JSON_UNESCAPED_UNICODE) : null;
        // Complejidad 1-10: la del PRD si viene; si no, estimada de puntos, dependencias y texto
        $complexity = Repository::cleanComplexity($in['complexity'] ?? null)
            ?? Repository::estimateComplexity((int)$points, count($dependsOn), $title . ' ' . $userStory . ' ' . $dod . ' ' . $description);

        $givenId = !empty($in['id']) && preg_match('/^[A-Za-z0-9_-]{2,40}$/', (string)$in['id']) ? (string)$in['id'] : null;
        $id = '';

        // El ID se calcula DENTRO de la transacción BEGIN IMMEDIATE (H4): lectura del máximo + INSERT atómicos
        Database::transaction(function (PDO $pdo) use (&$id, $givenId, &$prompt, $projectId, $title, $points, $matched, $priority, $status, $userStory, $dod, $description, $skills, $dependsOn, $dependsOnJson, $client, $actor, $complexity) {
            if ($givenId !== null) {
                $check = $pdo->prepare("SELECT 1 FROM tasks WHERE id = ?");
                $check->execute([$givenId]);
                if ($check->fetch()) {
                    throw new RuntimeException("La historia '{$givenId}' ya existe", 409);
                }
            }
            $id = $givenId ?? self::nextId($pdo, 'tasks', 'US-');
            if (in_array($id, $dependsOn, true)) {
                throw new InvalidArgumentException("La historia '{$id}' no puede depender de sí misma");
            }
            // Una dependencia debe existir y ser del mismo proyecto: si no, nunca bloquearía y la historia
            // podría tomarse antes de tiempo (claim_task solo mira las dependencias que encuentra)
            if ($dependsOn) {
                $ph = implode(',', array_fill(0, count($dependsOn), '?'));
                $dq = $pdo->prepare("SELECT id, COALESCE(NULLIF(project_id, ''), 'default') AS pid FROM tasks WHERE id IN ({$ph})");
                $dq->execute($dependsOn);
                $found = [];
                foreach ($dq->fetchAll() as $dr) {
                    $found[(string)$dr['id']] = (string)$dr['pid'];
                }
                foreach ($dependsOn as $dep) {
                    if (!isset($found[$dep])) {
                        throw new InvalidArgumentException("La dependencia '{$dep}' no existe");
                    }
                    if ($found[$dep] !== $projectId) {
                        throw new InvalidArgumentException("La dependencia '{$dep}' es del proyecto '{$found[$dep]}', no de '{$projectId}': las dependencias deben ser del mismo proyecto");
                    }
                }
            }
            if ($prompt === '') {
                $prompt = $this->missionPrompt($id, $title, $matched, $userStory, $dod, $description, $skills);
            }
            try {
                $stmt = $pdo->prepare(
                    "INSERT INTO tasks (id, project_id, title, story_points, assigned_to, priority, status, user_story, dod, description, skills_json, prompt_template, depends_on_json, complexity)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
                );
                $stmt->execute([$id, $projectId, $title, $points, $matched, $priority, $status, $userStory, $dod, $description,
                    json_encode($skills, JSON_UNESCAPED_UNICODE), $prompt, $dependsOnJson, $complexity]);
            } catch (\PDOException $pe) {
                if ($pe->getCode() === '23000' || str_contains($pe->getMessage(), 'UNIQUE')) {
                    throw new RuntimeException("La historia '{$id}' ya existe", 409);
                }
                throw $pe;
            }

            $e = $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'task_created', ?)");
            $e->execute([$id, $actor ?? $matched, $client, json_encode(['title' => $title, 'status' => $status, 'by' => $actor, 'depends_on' => $dependsOn], JSON_UNESCAPED_UNICODE)]);
        });

        return $this->repo->getTask($id) ?? ['id' => $id];
    }

    /**
     * Edita campos de una historia. "completada" solo se permite si $allowComplete (aprobación humana desde la web).
     */
    public function updateTask(string $id, array $fields, string $client = 'api', ?string $actor = null, bool $allowComplete = false): array
    {
        $task = $this->repo->getTask($id);
        if (!$task) {
            throw new InvalidArgumentException("La historia {$id} no existe");
        }

        if ($client !== 'web') {
            $activeId = $this->activeProjectId();
            if (!empty($task['project_id']) && (string)$task['project_id'] !== $activeId) {
                throw new InvalidArgumentException("La historia '{$id}' pertenece al proyecto '{$task['project_id']}', no al proyecto activo '{$activeId}'.");
            }
            $ev = is_array($task['review_evidence'] ?? null)
                ? $task['review_evidence']
                : (json_decode((string)($task['review_evidence_json'] ?? ''), true) ?: []);
            if (($task['status'] ?? '') === 'revision' && !empty($ev['qa_approved'])) {
                throw new InvalidArgumentException('Aprobada por QA: espera la firma humana en el panel');
            }
            if (($task['status'] ?? '') === 'completada') {
                throw new InvalidArgumentException('La historia está completada (firmada por un humano): solo el panel web puede editarla o reabrirla.');
            }
            if (($err = Repository::lockConflict($task, (string)$actor, Bootstrap::agentId(), $client)) !== null) {
                throw new InvalidArgumentException($err);
            }
        }

        $set = [];
        $params = [];
        $changes = [];

        if (isset($fields['title']) && trim((string)$fields['title']) !== '') {
            $t = trim((string)$fields['title']);
            if (mb_strlen($t) > 200) {
                throw new InvalidArgumentException('El título de la historia no puede superar los 200 caracteres');
            }
            $set[] = 'title = ?';
            $params[] = $t;
            $changes['title'] = $t;
        }
        if (isset($fields['assigned_to']) && trim((string)$fields['assigned_to']) !== '') {
            $rid = $this->matchRoleId((string)$fields['assigned_to']);
            if ($rid === null) {
                throw new InvalidArgumentException("El rol '{$fields['assigned_to']}' no existe");
            }
            $set[] = 'assigned_to = ?';
            $params[] = $rid;
            $changes['assigned_to'] = $rid;
        }
        if (isset($fields['priority']) && in_array($fields['priority'], self::PRIORITIES, true)) {
            $set[] = 'priority = ?';
            $params[] = $fields['priority'];
            $changes['priority'] = $fields['priority'];
        }
        if (isset($fields['story_points']) && is_numeric($fields['story_points']) && (float)$fields['story_points'] > 0) {
            $set[] = 'story_points = ?';
            $params[] = self::fibonacci($fields['story_points']);
            $changes['story_points'] = $params[count($params) - 1];
        }
        foreach (['user_story', 'dod', 'description'] as $f) {
            if (isset($fields[$f]) && is_string($fields[$f])) {
                $set[] = "{$f} = ?";
                $params[] = trim($fields[$f]);
                $changes[$f] = true;
            }
        }
        $oldDeps = json_decode((string)($task['depends_on_json'] ?? ''), true);
        $oldDeps = is_array($oldDeps) ? $oldDeps : (is_array($task['depends_on'] ?? null) ? $task['depends_on'] : []);
        if (array_key_exists('depends_on', $fields) && $fields['depends_on'] !== null) {
            $newDeps = $this->normalizeDependsOn($fields['depends_on'], (string)($task['project_id'] ?: 'default'), $id);
            if ($newDeps !== array_values($oldDeps)) {
                $set[] = 'depends_on_json = ?';
                $params[] = $newDeps ? json_encode($newDeps, JSON_UNESCAPED_UNICODE) : null;
                $changes['depends_on'] = $newDeps;
            }
        }
        if (isset($fields['status']) && $fields['status'] !== '' && $fields['status'] !== $task['status']) {
            $st = (string)$fields['status'];
            if (!in_array($st, self::STATUSES, true)) {
                throw new InvalidArgumentException("Estado inválido: {$st}");
            }
            if ($st === 'completada' && !$allowComplete) {
                throw new InvalidArgumentException('Marcar una historia como completada requiere tu aprobación desde el tablero.');
            }
            if ($st === 'revision' && $client !== 'web') {
                throw new InvalidArgumentException('No se puede mover directamente a revisión sin evidencia: usa submit_for_review con las pruebas ejecutadas.');
            }
            if ($st === 'en_progreso' && $client !== 'web') {
                // Igual que update_task_status: empezar sin lock vigente salta dependencias y capacidades
                $live = trim((string)($task['locked_by'] ?? '')) !== ''
                    && (time() - (Repository::utcTimestamp($task['locked_at'] ?? null) ?? 0)) < 1800;
                if (!$live) {
                    throw new InvalidArgumentException("Nadie tiene el lock de la historia {$id}: tómala con claim_task (o claim_next_task), que comprueba dependencias y capacidades.");
                }
            }
            $set[] = 'status = ?';
            $params[] = $st;
            $changes['status'] = $st;
            if (in_array($st, ['completada', 'backlog'], true)) {
                // ADR-004: el lock se libera al pasar a completada o backlog
                $set[] = 'locked_by = NULL';
                $set[] = 'locked_agent = NULL';
                $set[] = 'locked_at = NULL';
            }
        }

        if (!$set) {
            return $task;
        }

        $prevStatus = (string)($task['status'] ?? '');
        Database::transaction(function (PDO $pdo) use ($id, $set, $params, $changes, $client, $actor, $oldDeps, &$prevStatus) {
            $ps = $pdo->prepare("SELECT status FROM tasks WHERE id = ?");
            $ps->execute([$id]);
            $prevStatus = (string)($ps->fetchColumn() ?: $prevStatus);
            $ps->closeCursor();
            if ($client !== 'web') {
                // Re-chequeo dentro de la transacción: otro director pudo tomar la historia entre la lectura y el UPDATE
                $st = $pdo->prepare("SELECT id, status, locked_by, locked_at, locked_agent FROM tasks WHERE id = ?");
                $st->execute([$id]);
                $now = $st->fetch() ?: [];
                $st->closeCursor();
                if (($err = Repository::lockConflict($now, (string)$actor, Bootstrap::agentId(), $client)) !== null) {
                    throw new InvalidArgumentException($err);
                }
                // Historia en curso: reasignarla, repriorizarla o empezarla solo lo hace el agente con su lock vigente
                $inFlight = in_array((string)($now['status'] ?? ''), ['en_progreso', 'revision'], true);
                $sensitive = isset($changes['assigned_to']) || isset($changes['priority']) || array_key_exists('depends_on', $changes);
                if ((($inFlight && $sensitive) || ($changes['status'] ?? null) === 'en_progreso')
                    && ($err = Repository::requireLiveLock($now, (string)$actor, Bootstrap::agentId(), $client)) !== null) {
                    throw new InvalidArgumentException($err);
                }
            }
            $params[] = $id;
            $pdo->prepare("UPDATE tasks SET " . implode(', ', $set) . ", updated_at = CURRENT_TIMESTAMP WHERE id = ?")->execute($params);
            $type = isset($changes['status']) ? 'status_change' : 'task_updated';
            $payload = $changes + ['by' => $actor];
            $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, ?, ?)")
                ->execute([$id, $actor, $client, $type, json_encode($payload, JSON_UNESCAPED_UNICODE)]);
            if (array_key_exists('depends_on', $changes) && ($changes['status'] ?? $prevStatus) === 'backlog') {
                // Las dependencias cambiaron: avisar si la historia pasa de lista a bloqueada o al revés
                $before = $this->pendingDependencies($pdo, $oldDeps);
                $after = $this->pendingDependencies($pdo, $changes['depends_on']);
                $evType = $before === 0 && $after > 0 ? 'reblocked' : ($before > 0 && $after === 0 ? 'unblocked' : null);
                if ($evType !== null) {
                    $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, 'system', ?, ?, ?)")
                        ->execute([$id, $client, $evType, json_encode(['reason' => 'dependencies_edited', 'depends_on' => $changes['depends_on'], 'pending' => $after], JSON_UNESCAPED_UNICODE)]);
                }
            }
            if (isset($changes['status'])) {
                $this->repo->fireColumnTriggers($pdo, $id, (string)$changes['status'], $actor, $client, $prevStatus);
            }
        });

        return $this->repo->getTask($id) ?? $task;
    }

    /**
     * Valida una lista depends_on: IDs no vacíos, sin repetir, existentes y del mismo proyecto.
     * Con $selfId (edición) rechaza además la autodependencia y cualquier ciclo: una historia que espera
     * por sí misma, directa o indirectamente, quedaría bloqueada para siempre.
     */
    private function normalizeDependsOn($raw, string $projectId, ?string $selfId): array
    {
        if (!is_array($raw)) {
            throw new InvalidArgumentException('depends_on debe ser una lista de IDs de historia');
        }
        $dependsOn = [];
        foreach ($raw as $dep) {
            if (!is_string($dep) || trim($dep) === '') {
                throw new InvalidArgumentException('depends_on debe contener solo IDs de historia no vacíos');
            }
            $d = trim($dep);
            if (!in_array($d, $dependsOn, true)) {
                $dependsOn[] = $d;
            }
        }
        if (count($dependsOn) > 50) {
            throw new InvalidArgumentException('depends_on admite como mucho 50 historias');
        }
        if ($selfId !== null && in_array($selfId, $dependsOn, true)) {
            throw new InvalidArgumentException("La historia {$selfId} no puede depender de sí misma");
        }
        if (!$dependsOn) {
            return [];
        }
        // Una dependencia inexistente o de otro proyecto dejaría la historia bloqueada para siempre
        $ph = implode(',', array_fill(0, count($dependsOn), '?'));
        $st = $this->pdo->prepare("SELECT id, project_id FROM tasks WHERE id IN ({$ph})");
        $st->execute($dependsOn);
        $found = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
            $found[(string)$r['id']] = (string)$r['project_id'];
        }
        foreach ($dependsOn as $d) {
            if (!isset($found[$d])) {
                throw new InvalidArgumentException("La dependencia '{$d}' no existe");
            }
            if ($found[$d] !== $projectId) {
                throw new InvalidArgumentException("La dependencia '{$d}' es del proyecto '{$found[$d]}', no de '{$projectId}'");
            }
        }
        if ($selfId !== null) {
            // Ciclo: recorrido en profundidad desde las nuevas dependencias; si alguna cadena llega a $selfId, se rechaza
            $graph = [];
            $all = $this->pdo->prepare("SELECT id, depends_on_json FROM tasks WHERE project_id = ? AND depends_on_json IS NOT NULL AND depends_on_json <> ''");
            $all->execute([$projectId]);
            foreach ($all->fetchAll(PDO::FETCH_ASSOC) as $r) {
                $graph[(string)$r['id']] = json_decode((string)$r['depends_on_json'], true) ?: [];
            }
            $graph[$selfId] = $dependsOn;
            $stack = array_map(static fn($d) => [$d, [$selfId, $d]], $dependsOn);
            $seen = [];
            while ($stack) {
                [$node, $path] = array_pop($stack);
                if ($node === $selfId) {
                    throw new InvalidArgumentException('Ciclo de dependencias: ' . implode(' → ', $path));
                }
                if (isset($seen[$node])) {
                    continue;
                }
                $seen[$node] = true;
                foreach ((array)($graph[$node] ?? []) as $next) {
                    $stack[] = [(string)$next, array_merge($path, [(string)$next])];
                }
            }
        }
        return $dependsOn;
    }

    /** Cuántas de estas dependencias siguen sin completar. */
    private function pendingDependencies(PDO $pdo, array $deps): int
    {
        if (!$deps) {
            return 0;
        }
        $ph = implode(',', array_fill(0, count($deps), '?'));
        $q = $pdo->prepare("SELECT COUNT(*) FROM tasks WHERE id IN ({$ph}) AND status = 'completada'");
        $q->execute(array_values($deps));
        return count($deps) - (int)$q->fetchColumn();
    }

    /** Elimina una historia con sus comentarios y eventos (solo desde la web: decisión humana). */
    public function deleteTask(string $id): void
    {
        $task = $this->repo->getTask($id);
        if (!$task) {
            throw new InvalidArgumentException("La historia {$id} no existe");
        }
        Database::transaction(function (PDO $pdo) use ($id, $task) {
            // Las historias que dependían de ésta no deben quedar bloqueadas por una dependencia que ya no existe
            $this->repo->dropDependency($pdo, $id);
            $pdo->prepare("DELETE FROM comments WHERE task_id = ?")->execute([$id]);
            $pdo->prepare("DELETE FROM task_events WHERE task_id = ?")->execute([$id]);
            $pdo->prepare("DELETE FROM agent_spans WHERE task_id = ?")->execute([$id]);
            $pdo->prepare("DELETE FROM tasks WHERE id = ?")->execute([$id]);
            // Aviso para los paneles abiertos: el evento lleva su proyecto porque la historia ya no existe
            $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json, project_id) VALUES (?, NULL, 'web', 'deleted', ?, ?)")
                ->execute([$id, json_encode(['title' => (string)($task['title'] ?? '')], JSON_UNESCAPED_UNICODE), (string)($task['project_id'] ?? 'default')]);
        });
    }

    public function missionPrompt(string $id, string $title, string $roleId, string $story, string $dod, string $desc, array $skills): string
    {
        $role = $this->role($roleId);
        $ws = (string)($this->repo->getActiveProject()['path'] ?? '');
        $lines = [
            'Actúa como ' . ($role['name'] ?? $roleId) . ' (' . ($role['alias'] ?? $roleId) . ') del equipo AgileForge.',
            "📂 WORKSPACE: {$ws}",
            "🎯 MISIÓN [{$id}]: {$title}",
        ];
        if ($story !== '') {
            $lines[] = "📖 HISTORIA: {$story}";
        }
        if ($desc !== '') {
            $lines[] = "🛠️ DETALLES: {$desc}";
        }
        if ($skills) {
            $lines[] = '⚡ SKILLS: ' . implode(', ', $skills);
        }
        $lines[] = "✅ DEFINITION OF DONE: {$dod}";
        $lines[] = "Flujo: toma la tarea (claim_task \"{$id}\"), registra avances (add_comment) y entrégala con evidencia (submit_for_review).";
        return implode("\n", $lines);
    }

    // ------------------------------------------------------------------
    // Decisiones y sprint
    // ------------------------------------------------------------------

    public function recordDecision(string $title, string $context, string $decision, string $consequences, string $status = 'accepted', ?string $projectId = null): string
    {
        if (trim($title) === '' || trim($decision) === '') {
            throw new InvalidArgumentException('La decisión necesita título y contenido');
        }
        $canon = \AgileForge\Repository::normalizeDecisionStatus($status);
        if ($canon === null) {
            throw new InvalidArgumentException("Estado de decisión desconocido '{$status}'");
        }
        $status = $canon;
        if ($projectId !== null && trim($projectId) !== '') {
            $projectId = trim($projectId);
            if (!$this->repo->projectExists($projectId)) {
                throw new InvalidArgumentException("El proyecto '{$projectId}' no existe");
            }
        } else {
            $projectId = $this->activeProjectId();
        }
        $id = '';
        // ID dentro de la transacción BEGIN IMMEDIATE (H4)
        Database::transaction(function (PDO $pdo) use (&$id, $projectId, $title, $context, $decision, $consequences, $status) {
            $id = self::nextId($pdo, 'decisions', 'ADR-');
            $pdo->prepare(
                "INSERT INTO decisions (id, project_id, code, title, context, decision, consequences, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
            )->execute([$id, $projectId, $id, trim($title), trim($context), trim($decision), trim($consequences), $status]);
        });
        return $id;
    }

    public function recentDecisions(int $limit = 5): array
    {
        $stmt = $this->pdo->prepare("SELECT id, title, decision, created_at FROM decisions WHERE project_id = ? OR project_id = 'default' ORDER BY created_at DESC LIMIT " . (int)$limit);
        $stmt->execute([$this->activeProjectId()]);
        return $stmt->fetchAll();
    }

    public function activeSprint(): ?array
    {
        $stmt = $this->pdo->prepare("SELECT * FROM sprints WHERE project_id = ? AND status = 'active' ORDER BY number DESC LIMIT 1");
        $stmt->execute([$this->activeProjectId()]);
        return $stmt->fetch() ?: null;
    }

    public function updateSprint(array $fields): array
    {
        $sprint = $this->activeSprint();
        if (!$sprint) {
            throw new InvalidArgumentException('El proyecto activo no tiene un sprint activo');
        }
        $set = [];
        $params = [];
        if (!empty($fields['name'])) {
            $set[] = 'name = ?';
            $params[] = trim((string)$fields['name']);
        }
        if (!empty($fields['goal'])) {
            $set[] = 'goal = ?';
            $params[] = trim((string)$fields['goal']);
        }
        if (isset($fields['days_remaining']) && is_numeric($fields['days_remaining'])) {
            $days = max(0, min(60, (int)$fields['days_remaining']));
            $set[] = 'days_remaining = ?';
            $params[] = $days;
            // La fecha de cierre se recalcula desde hoy: así los días siguen bajando solos
            $set[] = "ends_at = datetime('now', ?)";
            $params[] = '+' . $days . ' days';
        }
        if (isset($fields['velocity_points']) && is_numeric($fields['velocity_points'])) {
            $set[] = 'velocity_points = ?';
            $params[] = max(1, min(500, (int)$fields['velocity_points']));
        }
        if ($set) {
            $params[] = $sprint['id'];
            $this->pdo->prepare("UPDATE sprints SET " . implode(', ', $set) . ", updated_at = CURRENT_TIMESTAMP WHERE id = ?")->execute($params);
        }
        return $this->activeSprint() ?? $sprint;
    }
}
