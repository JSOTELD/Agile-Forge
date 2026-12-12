<?php
/**
 * AgileForge - Innovaciones 3.1 (capa de datos)
 * Presupuesto de coste por historia y sprint, guard de reservas de archivos, desbloqueo automático
 * de dependencias, complejidad estimada, spec por historia con detección de deriva y cola de revisión.
 */

declare(strict_types=1);

namespace AgileForge;

use PDO;

trait RepositoryInnovation
{
    /** Umbral de aviso de presupuesto (fracción consumida). */
    public static float $budgetWarnRatio = 0.8;

    /** Un lock sin heartbeat durante este tiempo se considera abandonado (igual que claim_task). */
    // Sin constante: un trait con const da error fatal en PHP < 8.2 (mínimo de la CI: 8.0)
    private static function staleLockSeconds(): int
    {
        return 1800;
    }

    // ---------------------------------------------------------------- Presupuestos

    /**
     * Gasto frente a presupuesto de la historia y del sprint activo de su proyecto.
     * state: none (sin presupuesto), ok, warning (>= 80 %) o exceeded (>= 100 %).
     */
    public function budgetStatus(string $taskId): ?array
    {
        $stmt = $this->db->prepare("SELECT id, COALESCE(NULLIF(project_id, ''), 'default') AS pid, COALESCE(budget_usd, 0) AS budget FROM tasks WHERE id = ?");
        $stmt->execute([$taskId]);
        $task = $stmt->fetch();
        $stmt->closeCursor();
        if (!$task) {
            return null;
        }
        $spent = $this->db->prepare("SELECT COALESCE(SUM(estimated_cost_usd), 0) FROM ai_token_usage WHERE task_id = ?");
        $spent->execute([$taskId]);
        $taskScope = self::budgetScope((float)$task['budget'], (float)$spent->fetchColumn());

        $sprintScope = self::budgetScope(0.0, 0.0);
        $sprint = $this->getActiveSprint((string)$task['pid']);
        if ($sprint) {
            $s = $this->db->prepare("SELECT COALESCE(SUM(estimated_cost_usd), 0) FROM ai_token_usage WHERE sprint_id = ?");
            $s->execute([(string)$sprint['id']]);
            $sprintScope = self::budgetScope((float)($sprint['budget_usd'] ?? 0), (float)$s->fetchColumn());
            $sprintScope['sprint_id'] = (string)$sprint['id'];
        }

        $rank = ['none' => 0, 'ok' => 1, 'warning' => 2, 'exceeded' => 3];
        $state = $rank[$taskScope['state']] >= $rank[$sprintScope['state']] ? $taskScope['state'] : $sprintScope['state'];
        $messages = [];
        foreach (['historia' => $taskScope, 'sprint' => $sprintScope] as $label => $sc) {
            if ($sc['state'] === 'exceeded') {
                $messages[] = sprintf('Presupuesto de %s agotado: %.4f de %.2f USD (%d %%).', $label, $sc['spent_usd'], $sc['budget_usd'], (int)round($sc['ratio'] * 100));
            } elseif ($sc['state'] === 'warning') {
                $messages[] = sprintf('Presupuesto de %s al %d %%: %.4f de %.2f USD.', $label, (int)round($sc['ratio'] * 100), $sc['spent_usd'], $sc['budget_usd']);
            }
        }
        return ['state' => $state, 'task' => $taskScope, 'sprint' => $sprintScope, 'messages' => $messages];
    }

    private static function budgetScope(float $budget, float $spent): array
    {
        $budget = max(0.0, $budget);
        $spent = max(0.0, $spent);
        if ($budget <= 0.0) {
            return ['budget_usd' => 0.0, 'spent_usd' => round($spent, 6), 'ratio' => 0.0, 'remaining_usd' => null, 'state' => 'none'];
        }
        $ratio = $spent / $budget;
        $state = $ratio >= 1.0 ? 'exceeded' : ($ratio >= self::$budgetWarnRatio ? 'warning' : 'ok');
        return [
            'budget_usd'    => round($budget, 6),
            'spent_usd'     => round($spent, 6),
            'ratio'         => round($ratio, 4),
            'remaining_usd' => round(max(0.0, $budget - $spent), 6),
            'state'         => $state,
        ];
    }

    /**
     * Puerta de presupuesto al tomar una historia. Un agente no toma trabajo con el presupuesto agotado
     * (409 budget_exceeded); el panel web sí puede, porque es la decisión humana de gastar más.
     */
    public function budgetGate(string $taskId, string $client): array
    {
        $b = $this->budgetStatus($taskId);
        if ($b === null) {
            return ['ok' => true, 'budget' => null];
        }
        if ($b['state'] === 'exceeded' && $client !== 'web') {
            return [
                'ok'     => false,
                'error'  => implode(' ', $b['messages']) . ' Detente y pide a un humano que amplíe el presupuesto desde el panel web: un agente no puede subirlo.',
                'code'   => 409,
                'reason' => 'budget_exceeded',
                'budget' => $b,
            ];
        }
        return ['ok' => true, 'budget' => $b, 'warning' => in_array($b['state'], ['warning', 'exceeded'], true) ? implode(' ', $b['messages']) : null];
    }

    public function setTaskBudget(string $id, float $budgetUsd, ?string $roleKey, string $client): array
    {
        if (!is_finite($budgetUsd) || $budgetUsd < 0 || $budgetUsd > 100000) {
            return ['success' => false, 'error' => 'budget_usd debe ser un número entre 0 y 100000 (0 = sin límite)', 'code' => 422];
        }
        return Database::transaction(function (PDO $pdo) use ($id, $budgetUsd, $roleKey, $client) {
            $cur = $pdo->prepare("SELECT COALESCE(budget_usd, 0) FROM tasks WHERE id = ?");
            $cur->execute([$id]);
            $current = $cur->fetchColumn();
            if ($current === false) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            $denied = self::budgetChangeDenied((float)$current, $budgetUsd, $client);
            if ($denied !== null) {
                return ['success' => false, 'error' => $denied, 'code' => 403, 'reason' => 'budget_raise_forbidden'];
            }
            $u = $pdo->prepare("UPDATE tasks SET budget_usd = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?");
            $u->execute([round($budgetUsd, 6), $id]);
            if ($u->rowCount() === 0) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            $this->insertEvent($pdo, $id, $roleKey, $client, 'budget_set', ['budget_usd' => round($budgetUsd, 6)]);
            return ['success' => true, 'task_id' => $id, 'budget' => $this->budgetStatus($id)];
        });
    }

    /**
     * Solo el panel web (un humano) puede subir o quitar un presupuesto. Un agente puede fijar uno donde no
     * había o apretarlo, nunca ampliarlo: si no, el tope no protegería de nada. Devuelve el motivo o null.
     */
    public static function budgetChangeDenied(float $current, float $requested, string $client): ?string
    {
        if ($client === 'web') {
            return null;
        }
        $current = max(0.0, $current);
        if ($current <= 0.0) {
            return null;
        }
        if ($requested <= 0.0 || $requested > $current + 1e-9) {
            return sprintf('Un agente no puede ampliar ni quitar el presupuesto (actual %.2f USD). Pide a un humano que lo cambie desde el panel web.', $current);
        }
        return null;
    }

    /** Fija el presupuesto del sprint activo del proyecto, con la misma regla: solo un humano lo amplía. */
    public function setSprintBudget(?string $sprintId, string $projectId, float $budgetUsd, string $client): array
    {
        if (!is_finite($budgetUsd) || $budgetUsd < 0 || $budgetUsd > 100000) {
            return ['success' => false, 'error' => 'budget_usd debe ser un número entre 0 y 100000 (0 = sin límite)', 'code' => 422];
        }
        $sprint = $sprintId !== null && $sprintId !== '' ? $this->getSprint($sprintId) : $this->getActiveSprint($projectId);
        if (!$sprint || (string)($sprint['project_id'] ?? $projectId) !== $projectId) {
            return ['success' => false, 'error' => 'Sprint no encontrado en el proyecto', 'code' => 404];
        }
        $denied = self::budgetChangeDenied((float)($sprint['budget_usd'] ?? 0), $budgetUsd, $client);
        if ($denied !== null) {
            return ['success' => false, 'error' => $denied, 'code' => 403, 'reason' => 'budget_raise_forbidden'];
        }
        $sid = (string)$sprint['id'];
        $budget = round($budgetUsd, 6);
        return Database::transaction(function (PDO $pdo) use ($sid, $budget, $client, $projectId) {
            // Releer dentro de la transacción: dos cambios a la vez no deben saltarse la regla de solo apretar
            $cur = $pdo->prepare("SELECT COALESCE(budget_usd, 0) FROM sprints WHERE id = ?");
            $cur->execute([$sid]);
            $current = (float)$cur->fetchColumn();
            $denied = self::budgetChangeDenied($current, $budget, $client);
            if ($denied !== null) {
                return ['success' => false, 'error' => $denied, 'code' => 403, 'reason' => 'budget_raise_forbidden'];
            }
            $pdo->prepare("UPDATE sprints SET budget_usd = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")->execute([$budget, $sid]);
            // Queda en la actividad (task_id = sprint) quién cambió el tope y desde cuánto
            $this->insertEvent($pdo, $sid, null, $client, 'sprint_budget_set', ['project_id' => $projectId, 'from_usd' => round($current, 6), 'budget_usd' => $budget]);
            return ['success' => true, 'sprint_id' => $sid, 'budget_usd' => $budget];
        });
    }

    // ---------------------------------------------------------------- Guard de reservas de archivos

    /**
     * Libera reservas que ya no protegen a nadie: vencidas, de historias que no están en curso ni en revisión
     * (en revisión el código sigue vivo hasta que QA dictamina) o cuyo lock en curso lleva más de 30 minutos
     * sin heartbeat (agente caído).
     */
    public function purgeStaleLeases(PDO $pdo, string $projectId): int
    {
        $now = gmdate('Y-m-d H:i:s');
        $pdo->prepare("DELETE FROM file_leases WHERE expires_at <= ?")->execute([$now]);

        $stmt = $pdo->prepare("SELECT DISTINCT l.task_id, t.status, t.locked_at, t.locked_by
                               FROM file_leases l LEFT JOIN tasks t ON t.id = l.task_id
                               WHERE l.project_id = ?");
        $stmt->execute([$projectId]);
        $released = 0;
        foreach ($stmt->fetchAll() as $r) {
            $reason = null;
            if ($r['status'] === null) {
                $reason = 'historia inexistente';
            } elseif (!in_array($r['status'], ['en_progreso', 'revision'], true)) {
                $reason = "historia en '{$r['status']}'";
            } elseif ($r['status'] === 'en_progreso' && (trim((string)($r['locked_by'] ?? '')) === ''
                || (time() - (self::utcTimestamp($r['locked_at'] ?? null) ?? 0)) >= self::staleLockSeconds())) {
                $reason = 'lock abandonado (sin heartbeat en 30 min)';
            }
            if ($reason === null) {
                continue;
            }
            $d = $pdo->prepare("DELETE FROM file_leases WHERE project_id = ? AND task_id = ?");
            $d->execute([$projectId, $r['task_id']]);
            $released += $d->rowCount();
            if ($r['status'] !== null) {
                $this->insertEvent($pdo, (string)$r['task_id'], 'system', 'guard', 'leases_force_released', ['reason' => $reason, 'count' => $d->rowCount()]);
            }
        }
        return $released;
    }

    /**
     * Comprueba si un conjunto de archivos (p. ej. los preparados para un commit) choca con reservas de otro.
     * Una reserva es propia si coincide el agent_id verificado o si $taskId es una historia tomada por ese mismo agente
     * (así nadie se salta el guard con solo pasar --task de otro). Una reserva de carpeta ("src/api/") cubre todo lo que cuelga de ella.
     */
    public function checkLeases(?string $projectId, array $files, ?string $agentId, ?string $taskId): array
    {
        // Sin proyecto explícito, manda el de la historia: un worktree con agileforge.task no depende del proyecto activo
        if ($projectId === null && $taskId !== null && trim($taskId) !== '') {
            $q = Database::getPdo()->prepare("SELECT project_id FROM tasks WHERE id = ?");
            $q->execute([trim($taskId)]);
            $fromTask = $q->fetchColumn();
            $q->closeCursor();
            if (is_string($fromTask) && $fromTask !== '') {
                $projectId = $fromTask;
            }
        }
        $pid = (string)($this->resolveProject($projectId)['id'] ?? 'default');
        $normalized = [];
        foreach ($files as $f) {
            if (!is_string($f)) {
                continue;
            }
            $np = self::normalizeLeasePath($f);
            if ($np !== '' && self::leasePathInvalid($f)) {
                throw new \DomainException("Ruta no válida: '{$np}'. Usa rutas relativas a la raíz del repositorio, sin '..' ni unidad.");
            }
            if ($np !== '' && !in_array($np, $normalized, true)) {
                $normalized[] = $np;
            }
        }
        $agentId = $agentId !== null && trim($agentId) !== '' ? trim($agentId) : null;
        $taskId = $taskId !== null && trim($taskId) !== '' ? trim($taskId) : null;

        return Database::transaction(function (PDO $pdo) use ($pid, $normalized, $agentId, $taskId) {
            $released = $this->purgeStaleLeases($pdo, $pid);
            $taskOwned = false;
            if ($taskId !== null && $agentId !== null) {
                $t = $pdo->prepare("SELECT locked_agent FROM tasks WHERE id = ? AND status IN ('en_progreso', 'revision')");
                $t->execute([$taskId]);
                $taskOwned = (string)($t->fetchColumn() ?: '') === $agentId;
                $t->closeCursor();
            }
            $stmt = $pdo->prepare("SELECT task_id, role_key, agent_id, file_path, branch, expires_at FROM file_leases WHERE project_id = ?");
            $stmt->execute([$pid]);
            $leases = $stmt->fetchAll();

            $conflicts = [];
            foreach ($normalized as $file) {
                foreach ($leases as $l) {
                    // La reserva cubre el archivo (igual o carpeta que lo contiene), sin distinguir mayúsculas
                    $lp = mb_strtolower(rtrim((string)$l['file_path'], '/'));
                    $lf = mb_strtolower($file);
                    $covers = $lf === $lp || str_starts_with($lf, $lp . '/');
                    if (!$covers) {
                        continue;
                    }
                    $own = ($agentId !== null && (string)($l['agent_id'] ?? '') === $agentId)
                        || ($taskOwned && (string)$l['task_id'] === $taskId);
                    if ($own) {
                        continue;
                    }
                    $conflicts[] = [
                        'file'       => $file,
                        'lease_path' => (string)$l['file_path'],
                        'task_id'    => (string)$l['task_id'],
                        'role_key'   => (string)$l['role_key'],
                        'agent_id'   => $l['agent_id'] ?: null,
                        'branch'     => $l['branch'] ?: null,
                        'expires_at' => self::iso($l['expires_at']),
                    ];
                }
            }
            return [
                'success'        => true,
                'ok'             => empty($conflicts),
                'project_id'     => $pid,
                'checked'        => count($normalized),
                'released_stale' => $released,
                'conflicts'      => $conflicts,
                'task_verified'  => $taskId === null ? null : $taskOwned,
            ];
        });
    }

    // ---------------------------------------------------------------- Dependencias y complejidad

    /** Dependencias que aún no están completadas (para mostrar "bloqueada por"). */
    public function blockedBy(array $dependsOn): array
    {
        $deps = array_values(array_filter(array_map('strval', $dependsOn), fn($d) => $d !== ''));
        if (!$deps) {
            return [];
        }
        $ph = implode(',', array_fill(0, count($deps), '?'));
        $stmt = $this->db->prepare("SELECT id, title, status FROM tasks WHERE id IN ({$ph})");
        $stmt->execute($deps);
        $found = [];
        foreach ($stmt->fetchAll() as $r) {
            $found[(string)$r['id']] = $r;
        }
        $out = [];
        foreach ($deps as $d) {
            $r = $found[$d] ?? null;
            if ($r === null) {
                $out[] = ['id' => $d, 'title' => null, 'status' => 'inexistente'];
            } elseif ($r['status'] !== 'completada') {
                $out[] = ['id' => $d, 'title' => $r['title'], 'status' => $r['status']];
            }
        }
        return $out;
    }

    /**
     * Al completarse una historia, avisa (evento "unblocked" + comentario) a las que dependían de ella
     * y ya tienen todas sus dependencias hechas: quedan listas para claim_next_task.
     */
    public function unblockDependents(PDO $pdo, string $doneId, string $client = 'system'): array
    {
        $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], json_encode($doneId, JSON_UNESCAPED_UNICODE)) . '%';
        $stmt = $pdo->prepare("SELECT id, depends_on_json FROM tasks WHERE status = 'backlog' AND depends_on_json LIKE ? ESCAPE '\\'");
        $stmt->execute([$like]);
        $candidates = $stmt->fetchAll();
        $unblocked = [];
        foreach ($candidates as $c) {
            $deps = json_decode((string)($c['depends_on_json'] ?? '[]'), true) ?: [];
            if (!in_array($doneId, $deps, true)) {
                continue;
            }
            $ph = implode(',', array_fill(0, count($deps), '?'));
            $q = $pdo->prepare("SELECT COUNT(*) FROM tasks WHERE id IN ({$ph}) AND status = 'completada'");
            $q->execute($deps);
            if ((int)$q->fetchColumn() !== count($deps)) {
                continue;
            }
            $this->insertEvent($pdo, (string)$c['id'], 'system', $client, 'unblocked', ['by' => $doneId, 'depends_on' => $deps]);
            $pdo->prepare("INSERT INTO comments (id, task_id, author_role, author_name, avatar, content) VALUES (?, ?, 'system', 'AgileForge', '🔓', ?)")
                ->execute(['COM-' . uniqid('', true), (string)$c['id'], "Desbloqueada: {$doneId} se completó y todas sus dependencias están hechas."]);
            $unblocked[] = (string)$c['id'];
        }
        return $unblocked;
    }

    /** Historias no completadas que dependen de $id (consulta acotada por LIKE y confirmada al decodificar). */
    private function dependentsOf(PDO $pdo, string $id): array
    {
        $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], json_encode($id, JSON_UNESCAPED_UNICODE)) . '%';
        $stmt = $pdo->prepare("SELECT id, status, depends_on_json FROM tasks WHERE status <> 'completada' AND depends_on_json LIKE ? ESCAPE '\\'");
        $stmt->execute([$like]);
        $out = [];
        foreach ($stmt->fetchAll() as $c) {
            $deps = json_decode((string)($c['depends_on_json'] ?? '[]'), true) ?: [];
            if (in_array($id, $deps, true)) {
                $out[] = ['id' => (string)$c['id'], 'status' => (string)$c['status'], 'deps' => $deps];
            }
        }
        return $out;
    }

    /**
     * Una dependencia reabierta: aviso "reblocked" a las historias en backlog que esperaban por ella.
     * Las que ya están en curso o en revisión no se tocan: empezaron con la dependencia hecha y
     * avisarlas solo añadiría ruido; quien reabre ve la lista de dependientes en la respuesta.
     */
    public function reblockDependents(PDO $pdo, string $reopenedId, string $client = 'system'): array
    {
        $ids = [];
        foreach ($this->dependentsOf($pdo, $reopenedId) as $c) {
            if ($c['status'] !== 'backlog') {
                continue;
            }
            $this->insertEvent($pdo, $c['id'], 'system', $client, 'reblocked', ['by' => $reopenedId, 'depends_on' => $c['deps']]);
            $pdo->prepare("INSERT INTO comments (id, task_id, author_role, author_name, avatar, content) VALUES (?, ?, 'system', 'AgileForge', '🔒', ?)")
                ->execute(['COM-' . uniqid('', true), $c['id'], "Bloqueada de nuevo: {$reopenedId} se reabrió y vuelve a estar pendiente."]);
            $ids[] = $c['id'];
        }
        return $ids;
    }

    /**
     * Al borrar una historia se quita de las dependencias de las demás; las que quedan sin nada pendiente
     * se marcan como desbloqueadas. Llamar dentro de la transacción del borrado.
     */
    public function dropDependency(PDO $pdo, string $deletedId, string $client = 'web'): array
    {
        $changed = [];
        foreach ($this->dependentsOf($pdo, $deletedId) as $c) {
            $deps = array_values(array_filter($c['deps'], static fn($d) => $d !== $deletedId));
            $pdo->prepare("UPDATE tasks SET depends_on_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                ->execute([json_encode($deps, JSON_UNESCAPED_UNICODE), $c['id']]);
            $this->insertEvent($pdo, $c['id'], 'system', $client, 'dependency_removed', ['removed' => $deletedId, 'depends_on' => $deps]);
            $pending = 0;
            if ($deps) {
                $ph = implode(',', array_fill(0, count($deps), '?'));
                $q = $pdo->prepare("SELECT COUNT(*) FROM tasks WHERE id IN ({$ph}) AND status = 'completada'");
                $q->execute($deps);
                $pending = count($deps) - (int)$q->fetchColumn();
            }
            if ($pending === 0 && $c['status'] === 'backlog') {
                $this->insertEvent($pdo, $c['id'], 'system', $client, 'unblocked', ['by' => $deletedId, 'depends_on' => $deps, 'reason' => 'dependency_deleted']);
            }
            $changed[] = $c['id'];
        }
        return $changed;
    }

    /**
     * Complejidad 1-10. Si no se indica, se estima con los puntos, el número de dependencias,
     * el tamaño del texto y palabras de riesgo (migración, seguridad, concurrencia…).
     */
    public static function estimateComplexity(int $points, int $depCount, string $text): int
    {
        $base = [1 => 2, 2 => 3, 3 => 4, 5 => 6, 8 => 8, 13 => 9, 21 => 10][$points] ?? 4;
        if ($depCount >= 2) {
            $base++;
        }
        if (mb_strlen($text) > 800) {
            $base++;
        }
        if (preg_match('/\b(migraci[oó]n|migration|seguridad|security|auth|concurren|pago|payment|refactor|cifrado|encrypt|tiempo real|realtime)/iu', $text)) {
            $base++;
        }
        return max(1, min(10, $base));
    }

    /** Valida una complejidad dada (1-10) o devuelve null si no viene. */
    public static function cleanComplexity($value): ?int
    {
        if ($value === null || $value === '') {
            return null;
        }
        if (!is_numeric($value) || (int)$value != $value || (int)$value < 1 || (int)$value > 10) {
            throw new \InvalidArgumentException('complexity debe ser un entero entre 1 y 10');
        }
        return (int)$value;
    }

    // ---------------------------------------------------------------- Spec por historia

    /**
     * Guarda la spec de una historia (requisitos, diseño, subtareas y ADR en que se apoya).
     * Cada versión lleva un hash: si cambia después de aprobar el plan, hay deriva.
     */
    public function setSpec(string $id, array $in, ?string $roleKey, string $client): array
    {
        if (!is_string($in['requirements'] ?? null) || (isset($in['design']) && !is_string($in['design']))) {
            return ['success' => false, 'error' => 'requirements y design deben ser texto', 'code' => 422];
        }
        if ((isset($in['tasks']) && !is_array($in['tasks'])) || (isset($in['decision_ids']) && !is_array($in['decision_ids']))) {
            return ['success' => false, 'error' => 'tasks y decision_ids deben ser listas', 'code' => 422];
        }
        $req = trim($in['requirements']);
        $design = trim((string)($in['design'] ?? ''));
        if ($req === '' || mb_strlen($req) > 8000 || mb_strlen($design) > 8000) {
            return ['success' => false, 'error' => 'requirements es obligatorio; requirements y design admiten hasta 8000 caracteres', 'code' => 422];
        }
        $tasks = [];
        foreach ((array)($in['tasks'] ?? []) as $t) {
            $rawTitle = is_array($t) ? ($t['title'] ?? null) : $t;
            if (!is_string($rawTitle)) {
                return ['success' => false, 'error' => 'Cada subtarea de la spec necesita un título de texto', 'code' => 422];
            }
            $title = trim($rawTitle);
            if ($title === '' || mb_strlen($title) > 300) {
                return ['success' => false, 'error' => 'Cada subtarea de la spec necesita un título de 1 a 300 caracteres', 'code' => 422];
            }
            // done ausente (null): se conserva el avance de la versión anterior para ese mismo título
            $tasks[] = ['title' => $title, 'done' => is_array($t) && array_key_exists('done', $t) ? !empty($t['done']) : null];
        }
        if (count($tasks) > 50) {
            return ['success' => false, 'error' => 'La spec admite como máximo 50 subtareas', 'code' => 422];
        }
        $decisionIds = [];
        foreach ((array)($in['decision_ids'] ?? []) as $d) {
            if (!is_string($d)) {
                return ['success' => false, 'error' => 'Cada decision_id debe ser texto', 'code' => 422];
            }
            $d = trim($d);
            if ($d === '' || mb_strlen($d) > 40) {
                return ['success' => false, 'error' => 'Cada decision_id debe tener de 1 a 40 caracteres', 'code' => 422];
            }
            if (!in_array($d, $decisionIds, true)) {
                $decisionIds[] = $d;
            }
        }
        if (count($decisionIds) > 30) {
            return ['success' => false, 'error' => 'La spec admite como máximo 30 decisiones', 'code' => 422];
        }

        $agentId = Bootstrap::agentId();
        return Database::transaction(function (PDO $pdo) use ($id, $req, $design, $tasks, $decisionIds, $roleKey, $client, $agentId) {
            $s = $pdo->prepare("SELECT spec_json, status, locked_agent FROM tasks WHERE id = ?");
            $s->execute([$id]);
            $row = $s->fetch();
            $s->closeCursor();
            if (!$row) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            $denied = $this->specWriteDenied($row, $client, $agentId);
            if ($denied !== null) {
                return $denied;
            }
            $prev = json_decode((string)($row['spec_json'] ?? 'null'), true);
            $prevDone = [];
            foreach ((is_array($prev) ? (array)($prev['tasks'] ?? []) : []) as $pt) {
                if (is_array($pt) && isset($pt['title']) && is_string($pt['title'])) {
                    $prevDone[$pt['title']] = !empty($pt['done']);
                }
            }
            foreach ($tasks as &$tk) {
                if ($tk['done'] === null) {
                    $tk['done'] = $prevDone[$tk['title']] ?? false;
                }
            }
            unset($tk);
            $core = self::specCore($req, $design, array_column($tasks, 'title'), $decisionIds);
            $hash = hash('sha256', json_encode($core, JSON_UNESCAPED_UNICODE));
            // Mismo contenido: no se crea versión nueva (reintentos idempotentes, sin ruido en el historial)
            if (is_array($prev) && ($prev['hash'] ?? '') === $hash) {
                return ['success' => true, 'task_id' => $id, 'unchanged' => true, 'spec' => $prev, 'drift' => $this->specDrift($id, $pdo)];
            }
            $spec = [
                'requirements' => $req,
                'design'       => $design,
                'tasks'        => $tasks,
                'decision_ids' => $decisionIds,
                'hash'         => $hash,
                'version'      => (int)($prev['version'] ?? 0) + 1,
                'updated_by'   => $roleKey,
                'updated_at'   => gmdate('Y-m-d\TH:i:s\Z'),
            ];
            $pdo->prepare("UPDATE tasks SET spec_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                ->execute([json_encode($spec, JSON_UNESCAPED_UNICODE), $id]);
            $this->insertEvent($pdo, $id, $roleKey, $client, 'spec_updated', ['version' => $spec['version'], 'hash' => $spec['hash'], 'decision_ids' => $decisionIds]);
            return ['success' => true, 'task_id' => $id, 'spec' => $spec, 'drift' => $this->specDrift($id, $pdo)];
        });
    }

    /** Contenido que define una spec (lo que se hashea y se congela al aprobar el plan). */
    private static function specCore(string $req, string $design, array $titles, array $decisionIds): array
    {
        return ['requirements' => $req, 'design' => $design, 'tasks' => array_values($titles), 'decision_ids' => array_values($decisionIds)];
    }

    /** Snapshot de la spec vigente para anclarlo al aprobar el plan (null si no hay spec). */
    public function currentSpecSnapshot(PDO $pdo, string $id): ?array
    {
        $s = $pdo->prepare("SELECT spec_json FROM tasks WHERE id = ?");
        $s->execute([$id]);
        $spec = json_decode((string)($s->fetchColumn() ?: 'null'), true);
        if (!is_array($spec)) {
            return null;
        }
        return self::specCore((string)($spec['requirements'] ?? ''), (string)($spec['design'] ?? ''), array_column((array)($spec['tasks'] ?? []), 'title'), (array)($spec['decision_ids'] ?? []));
    }

    /**
     * Quién puede tocar la spec: un agente solo con la historia abierta (no en revisión ni hecha) y si el lock
     * es suyo o está libre. El panel web puede siempre.
     */
    private function specWriteDenied(array $row, string $client, ?string $agentId): ?array
    {
        if ($client === 'web') {
            return null;
        }
        if (in_array((string)$row['status'], ['revision', 'completada'], true)) {
            return ['success' => false, 'error' => "La historia está en '{$row['status']}': su spec solo puede cambiarse desde el panel web.", 'code' => 409];
        }
        $lock = (string)($row['locked_agent'] ?? '');
        if ($lock !== '' && $lock !== (string)$agentId) {
            return ['success' => false, 'error' => 'Otro agente tiene tomada esta historia: solo él puede cambiar su spec.', 'code' => 403];
        }
        return null;
    }

    /** Campos del snapshot aprobado que difieren de la spec actual (qué cambió, no solo que cambió). */
    private static function specDiff(array $approved, array $current): array
    {
        $changed = [];
        foreach (['requirements', 'design', 'tasks', 'decision_ids'] as $k) {
            $a = $approved[$k] ?? ($k === 'tasks' || $k === 'decision_ids' ? [] : '');
            $b = $current[$k] ?? ($k === 'tasks' || $k === 'decision_ids' ? [] : '');
            if ($a === $b) {
                continue;
            }
            if (is_array($a) && is_array($b)) {
                $changed[$k] = ['added' => array_values(array_diff($b, $a)), 'removed' => array_values(array_diff($a, $b))];
            } else {
                $changed[$k] = ['before_chars' => mb_strlen((string)$a), 'after_chars' => mb_strlen((string)$b)];
            }
        }
        return $changed;
    }

    /**
     * Deriva entre la spec y la realidad:
     *  - error: ADR citada que no existe o ya no está vigente (superseded/deprecated/rejected);
     *  - error: la spec cambió después de aprobar el plan (el plan aprobado ya no describe lo que se construye);
     *  - warning: ADR citada aún no aceptada (proposed);
     *  - warning: subtareas de la spec sin marcar como hechas.
     * $pdo permite calcularla dentro de una transacción en curso.
     */
    /** Estados de una ADR: canónico => alias aceptados. Única lista para REST, MCP, deriva y avisos. */
    public static function decisionStatuses(): array
    {
        return [
            'proposed'   => ['proposed', 'propuesta', 'draft', 'borrador'],
            'accepted'   => ['accepted', 'aceptada', 'aprobada'],
            'superseded' => ['superseded', 'reemplazada', 'sustituida'],
            'deprecated' => ['deprecated', 'obsoleta', 'derogada'],
            'rejected'   => ['rejected', 'rechazada'],
        ];
    }

    /** Estado canónico de una ADR o null si no es un estado conocido. */
    public static function normalizeDecisionStatus(string $status): ?string
    {
        $s = strtolower(trim($status));
        foreach (self::decisionStatuses() as $canon => $aliases) {
            if (in_array($s, $aliases, true)) {
                return $canon;
            }
        }
        return null;
    }

    /** Una ADR en estos estados ya no respalda una spec. */
    public static function decisionRetired(string $canon): bool
    {
        return in_array($canon, ['superseded', 'deprecated', 'rejected'], true);
    }

    /**
     * Avisa en cada historia abierta del proyecto que cita la ADR cuando esta deja de estar vigente:
     * evento spec_drift_detected en su actividad. Devuelve los ids avisados.
     */
    public function notifyDecisionDrift(string $decisionId, string $projectId, string $status, string $client = 'api'): array
    {
        $q = $this->db->prepare(
            "SELECT DISTINCT t.id FROM tasks t,
                    json_each(CASE WHEN json_valid(t.spec_json) THEN t.spec_json ELSE '{}' END, '$.decision_ids') j
              WHERE COALESCE(NULLIF(t.project_id, ''), 'default') = ? AND t.status != 'completada' AND j.value = ?
              ORDER BY t.id"
        );
        $q->execute([$projectId, $decisionId]);
        $ids = array_map('strval', $q->fetchAll(PDO::FETCH_COLUMN));
        foreach ($ids as $tid) {
            $this->recordEvent($tid, null, 'spec_drift_detected', [
                'decision_id' => $decisionId,
                'status'      => $status,
                'message'     => "La decisión {$decisionId} pasó a '{$status}': revisa la spec antes de entregar.",
            ], $client);
        }
        return $ids;
    }

    public function specDrift(string $id, ?PDO $pdo = null): ?array
    {
        $db = $pdo ?? $this->db;
        $s = $db->prepare("SELECT spec_json, plan_json, COALESCE(NULLIF(project_id, ''), 'default') AS pid FROM tasks WHERE id = ?");
        $s->execute([$id]);
        $row = $s->fetch();
        $s->closeCursor();
        if (!$row) {
            return null;
        }
        $spec = json_decode((string)($row['spec_json'] ?? 'null'), true);
        if (!is_array($spec)) {
            return null;
        }
        $issues = [];
        $ids = (array)($spec['decision_ids'] ?? []);
        if ($ids) {
            $ph = implode(',', array_fill(0, count($ids), '?'));
            // Solo cuentan las ADR del proyecto de la historia: una ADR homónima de otro proyecto no la respalda.
            // La spec cita códigos de ADR (code = id al registrarla).
            $q = $db->prepare("SELECT code, title, status FROM decisions
                                     WHERE COALESCE(NULLIF(project_id, ''), 'default') = ? AND code IN ({$ph})");
            $q->execute(array_merge([$row['pid']], $ids));
            $found = [];
            foreach ($q->fetchAll() as $d) {
                $found[(string)$d['code']] = $d;
            }
            foreach ($ids as $did) {
                $d = $found[$did] ?? null;
                if ($d === null) {
                    $issues[] = ['severity' => 'error', 'type' => 'decision_missing', 'decision_id' => $did, 'message' => "La spec cita la decisión {$did}, que no existe."];
                    continue;
                }
                $canon = self::normalizeDecisionStatus((string)$d['status']);
                if ($canon === null) {
                    $issues[] = ['severity' => 'warning', 'type' => 'decision_status_unknown', 'decision_id' => $did, 'message' => "La decisión {$did} ({$d['title']}) tiene un estado desconocido ('{$d['status']}')."];
                } elseif (self::decisionRetired($canon)) {
                    $issues[] = ['severity' => 'error', 'type' => 'decision_not_current', 'decision_id' => $did, 'status' => $canon, 'message' => "La decisión {$did} ({$d['title']}) está '{$canon}': revisa la spec."];
                } elseif ($canon === 'proposed') {
                    $issues[] = ['severity' => 'warning', 'type' => 'decision_not_accepted', 'decision_id' => $did, 'message' => "La decisión {$did} ({$d['title']}) aún no está aceptada ('{$canon}')."];
                }
            }
        }
        $plan = json_decode((string)($row['plan_json'] ?? 'null'), true);
        if (is_array($plan) && ($plan['status'] ?? '') === 'approved' && !empty($plan['spec_hash']) && $plan['spec_hash'] !== ($spec['hash'] ?? '')) {
            $current = self::specCore((string)($spec['requirements'] ?? ''), (string)($spec['design'] ?? ''), array_column((array)($spec['tasks'] ?? []), 'title'), (array)($spec['decision_ids'] ?? []));
            $issue = ['severity' => 'error', 'type' => 'spec_changed_after_plan', 'message' => $plan['spec_hash'] === 'none'
                ? 'El plan se aprobó sin spec y después se añadió una: envía un plan nuevo (submit_plan) o reconoce la deriva al entregar.'
                : 'La spec cambió después de aprobar el plan: envía un plan nuevo (submit_plan) o reconoce la deriva al entregar.'];
            if (is_array($plan['spec_snapshot'] ?? null)) {
                $issue['changed'] = self::specDiff($plan['spec_snapshot'], $current);
            }
            $issues[] = $issue;
        }
        $pending = array_values(array_filter((array)($spec['tasks'] ?? []), fn($t) => empty($t['done'])));
        if ($pending) {
            $issues[] = ['severity' => 'warning', 'type' => 'spec_tasks_pending', 'count' => count($pending), 'message' => count($pending) . ' subtarea(s) de la spec sin marcar como hechas.'];
        }
        $errors = count(array_filter($issues, fn($i) => $i['severity'] === 'error'));
        return ['ok' => $errors === 0, 'errors' => $errors, 'issues' => $issues, 'spec_version' => (int)($spec['version'] ?? 1), 'spec_hash' => $spec['hash'] ?? null];
    }

    /**
     * Marca o desmarca una subtarea de la spec (por índice). No cambia el hash: el contenido de la spec sigue igual,
     * solo su avance, así que no genera deriva frente al plan aprobado.
     */
    public function setSpecTaskDone(string $id, int $index, bool $done, ?string $roleKey, string $client): array
    {
        $agentId = Bootstrap::agentId();
        return Database::transaction(function (PDO $pdo) use ($id, $index, $done, $roleKey, $client, $agentId) {
            $s = $pdo->prepare("SELECT spec_json, status, locked_agent FROM tasks WHERE id = ?");
            $s->execute([$id]);
            $row = $s->fetch();
            $s->closeCursor();
            if (!$row) {
                return ['success' => false, 'error' => 'Historia de usuario no encontrada', 'code' => 404];
            }
            $denied = $this->specWriteDenied($row, $client, $agentId);
            if ($denied !== null) {
                return $denied;
            }
            $spec = json_decode((string)($row['spec_json'] ?: 'null'), true);
            if (!is_array($spec) || !isset($spec['tasks'][$index])) {
                return ['success' => false, 'error' => 'La spec no tiene la subtarea ' . $index . ' (los índices empiezan en 0)', 'code' => 404];
            }
            $spec['tasks'][$index]['done'] = $done;
            $pdo->prepare("UPDATE tasks SET spec_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                ->execute([json_encode($spec, JSON_UNESCAPED_UNICODE), $id]);
            $this->insertEvent($pdo, $id, $roleKey, $client, 'spec_task_updated', ['index' => $index, 'title' => $spec['tasks'][$index]['title'], 'done' => $done]);
            return ['success' => true, 'task_id' => $id, 'spec' => $spec, 'drift' => $this->specDrift($id, $pdo)];
        });
    }

    /** Hash de la spec vigente (lo guarda approve_plan para detectar deriva posterior). */
    public function currentSpecHash(PDO $pdo, string $id): ?string
    {
        $s = $pdo->prepare("SELECT spec_json FROM tasks WHERE id = ?");
        $s->execute([$id]);
        $spec = json_decode((string)($s->fetchColumn() ?: 'null'), true);
        // 'none' = plan aprobado sin spec: si después aparece una, también es deriva
        return is_array($spec) ? ($spec['hash'] ?? 'none') : 'none';
    }

    // ---------------------------------------------------------------- Cola de revisión y flujo de eventos

    /**
     * Historias entregadas pendientes de QA, la más antigua primero, con lo que QA necesita para empezar:
     * DoD, resumen de la evidencia y el PR. Las ya aprobadas por QA (esperando firma humana) van aparte
     * en awaiting_signoff_count. Paginada: total, limit, offset y next_offset.
     */
    public function reviewQueue(?string $projectId, int $limit = 50, int $offset = 0): array
    {
        $pid = (string)($this->resolveProject($projectId)['id'] ?? 'default');
        [$clause, $params] = $this->projectClause('project_id', $pid);
        // qa_approved vive en el JSON de evidencia: se filtra en SQL para que la paginación sea exacta
        $pending = "status = 'revision' AND {$clause} AND COALESCE(json_extract(review_evidence_json, '$.qa_approved'), 0) IN (0, 'false', '')";
        $c = $this->db->prepare("SELECT COUNT(*) FROM tasks WHERE {$pending}");
        $c->execute($params);
        $total = (int)$c->fetchColumn();
        $a = $this->db->prepare("SELECT COUNT(*) FROM tasks WHERE status = 'revision' AND {$clause}");
        $a->execute($params);
        $awaitingSignoff = max(0, (int)$a->fetchColumn() - $total);

        // La antigüedad cuenta desde la última entrega (submitted_for_review), no desde el último cambio:
        // un comentario o un heartbeat no deben mandar la historia al final de la cola.
        $stmt = $this->db->prepare("SELECT id, title, assigned_to, priority, dod, review_evidence_json, git_meta_json, updated_at,
                                           COALESCE((SELECT MAX(e.created_at) FROM task_events e
                                                     WHERE e.task_id = tasks.id AND e.event_type = 'submitted_for_review'), updated_at) AS submitted_at
                                    FROM tasks
                                    WHERE {$pending} ORDER BY submitted_at ASC, id ASC LIMIT ? OFFSET ?");
        $stmt->execute(array_merge($params, [$limit, $offset]));
        $queue = [];
        foreach ($stmt->fetchAll() as $r) {
            $ev = json_decode((string)($r['review_evidence_json'] ?? 'null'), true) ?: [];
            $git = json_decode((string)($r['git_meta_json'] ?? 'null'), true) ?: [];
            $ts = self::utcTimestamp($r['submitted_at']) ?? time();
            $queue[] = [
                'id'              => $r['id'],
                'title'           => $r['title'],
                'assigned_to'     => $r['assigned_to'],
                'priority'        => $r['priority'],
                'dod'             => (string)($r['dod'] ?? ''),
                'summary'         => isset($ev['summary']) ? mb_substr((string)$ev['summary'], 0, 300) : null,
                'files_changed'   => count((array)($ev['files_changed'] ?? [])),
                'pr_url'          => $git['pr_url'] ?? null,
                'pr_draft'        => isset($git['pr_draft']) ? (bool)$git['pr_draft'] : null,
                'branch'          => $git['branch'] ?? null,
                'waiting_seconds' => max(0, time() - $ts),
                'submitted_at'    => self::iso($r['submitted_at']),
            ];
        }
        $next = $offset + count($queue) < $total ? $offset + count($queue) : null;
        return ['project_id' => $pid, 'count' => count($queue), 'total' => $total, 'limit' => $limit, 'offset' => $offset,
                'next_offset' => $next, 'awaiting_signoff_count' => $awaitingSignoff, 'queue' => $queue];
    }

    /** Eventos del proyecto posteriores a $afterId (para el stream SSE y su respaldo por sondeo). */
    public function eventsSince(?string $projectId, int $afterId, int $limit = 100): array
    {
        return $this->eventsSinceForProject((string)($this->resolveProject($projectId)['id'] ?? 'default'), $afterId, $limit);
    }

    /** Igual que eventsSince con el id de proyecto ya resuelto: el stream SSE lo llama en bucle sin repetir la consulta. */
    public function eventsSinceForProject(string $pid, int $afterId, int $limit = 100): array
    {
        // LEFT JOIN: el evento 'deleted' no tiene historia detrás; su proyecto va guardado en el propio evento
        [$clause, $params] = $this->projectClause('COALESCE(e.project_id, t.project_id)', $pid);
        $limit = max(1, min(500, $limit));
        $stmt = $this->db->prepare("SELECT e.id, e.task_id, e.role_key, e.client, e.event_type, e.payload_json, e.created_at,
                                           t.status, COALESCE(t.title, json_extract(e.payload_json, '$.title')) AS title
                                    FROM task_events e LEFT JOIN tasks t ON t.id = e.task_id
                                    WHERE e.id > ? AND {$clause} ORDER BY e.id ASC LIMIT {$limit}");
        $stmt->execute(array_merge([$afterId], $params));
        $out = [];
        foreach ($stmt->fetchAll() as $r) {
            $out[] = [
                'id'         => (int)$r['id'],
                'task_id'    => $r['task_id'],
                'task_title' => $r['title'],
                'status'     => $r['status'],
                'role_key'   => $r['role_key'],
                'client'     => $r['client'],
                'type'       => $r['event_type'],
                'payload'    => json_decode((string)($r['payload_json'] ?? 'null'), true),
                'created_at' => self::iso($r['created_at']),
            ];
        }
        return $out;
    }

    /** Último id de evento (punto de partida de un cliente nuevo del stream). */
    public function lastEventId(): int
    {
        return (int)$this->db->query("SELECT COALESCE(MAX(id), 0) FROM task_events")->fetchColumn();
    }

    // ---------------------------------------------------------------- Trazas OpenTelemetry GenAI

    /**
     * Registra spans (llamadas a herramientas MCP de un agente). Formato OTel GenAI:
     * trace_id 32 hex, span_id 16 hex, tiempos en nanosegundos Unix y atributos gen_ai.* / mcp.*.
     * Cada span debe nombrar una historia existente del proyecto activo ($projectId; null = panel web, cualquiera):
     * el proyecto se toma de la historia, el agente es el verificado por su clave y el rol, si no se declara,
     * el asignado a la historia. Los spans de otras historias se descartan y se cuentan en `skipped`.
     * Un span ya registrado (mismo trace_id y span_id) se actualiza: así el raíz invoke_agent alarga su fin.
     */
    public function recordSpans(array $spans, ?string $roleKey, ?string $agentId, ?string $projectId = null): array
    {
        if (!$spans || count($spans) > 200) {
            return ['success' => false, 'error' => 'Envía entre 1 y 200 spans', 'code' => 422];
        }
        $rows = [];
        $invalid = 0;
        foreach ($spans as $i => $sp) {
            if (!is_array($sp)) {
                return ['success' => false, 'error' => "span[{$i}] no es un objeto", 'code' => 422];
            }
            $trace = strtolower((string)($sp['trace_id'] ?? ''));
            $span = strtolower((string)($sp['span_id'] ?? ''));
            $parent = isset($sp['parent_span_id']) && $sp['parent_span_id'] !== '' ? strtolower((string)$sp['parent_span_id']) : null;
            $name = trim((string)($sp['name'] ?? ''));
            $start = (string)($sp['start_ns'] ?? '');
            $end = (string)($sp['end_ns'] ?? '');
            $status = (string)($sp['status'] ?? 'ok');
            if (!preg_match('/^[0-9a-f]{32}$/', $trace) || !preg_match('/^[0-9a-f]{16}$/', $span)
                || ($parent !== null && !preg_match('/^[0-9a-f]{16}$/', $parent))) {
                return ['success' => false, 'error' => "span[{$i}]: trace_id (32 hex) y span_id/parent_span_id (16 hex) son obligatorios", 'code' => 422];
            }
            if ($name === '' || mb_strlen($name) > 120 || !preg_match('/^\d{1,20}$/', $start) || !preg_match('/^\d{1,20}$/', $end) || strcmp(str_pad($end, 20, '0', STR_PAD_LEFT), str_pad($start, 20, '0', STR_PAD_LEFT)) < 0) {
                return ['success' => false, 'error' => "span[{$i}]: name (1-120) y start_ns <= end_ns (enteros en ns) son obligatorios", 'code' => 422];
            }
            if (!in_array($status, ['ok', 'error'], true)) {
                return ['success' => false, 'error' => "span[{$i}]: status debe ser ok o error", 'code' => 422];
            }
            $attrs = [];
            foreach ((array)($sp['attributes'] ?? []) as $k => $v) {
                if (!is_string($k) || !preg_match('/^[a-z][a-z0-9_.]{0,63}$/', $k) || count($attrs) >= 32) {
                    continue;
                }
                $attrs[$k] = is_scalar($v) ? (is_string($v) ? mb_substr($v, 0, 500) : $v) : null;
            }
            // Un task_id que no puede ser de ninguna historia no tumba el lote entero: ese span se cuenta como omitido.
            $taskId = trim((string)($sp['task_id'] ?? ''));
            if ($taskId === '' || mb_strlen($taskId) > 64 || !preg_match('/^[\w.-]+$/', $taskId)) {
                $invalid++;
                continue;
            }
            $rows[] = [$taskId, $trace, $span, $parent, $name, $roleKey, $agentId, $status, $start, $end, json_encode($attrs, JSON_UNESCAPED_UNICODE)];
        }
        if (!$rows) {
            return ['success' => true, 'recorded' => 0, 'skipped' => $invalid];
        }
        // Proyecto y rol de cada historia citada, en una sola consulta.
        $ids = array_values(array_unique(array_column($rows, 0)));
        $q = $this->db->prepare('SELECT id, COALESCE(NULLIF(project_id, \'\'), \'default\') AS pid, assigned_to FROM tasks WHERE id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')');
        $q->execute($ids);
        $known = [];
        foreach ($q->fetchAll() as $t) {
            if ($projectId === null || $t['pid'] === $projectId) {
                $known[$t['id']] = $t;
            }
        }
        $kept = [];
        foreach ($rows as $r) {
            if (!isset($known[$r[0]])) {
                continue;
            }
            $r[5] = $r[5] ?? ($known[$r[0]]['assigned_to'] ?: null);
            $r[] = $known[$r[0]]['pid'];
            $kept[] = $r;
        }
        $skipped = $invalid + count($rows) - count($kept);
        if (!$kept) {
            return ['success' => true, 'recorded' => 0, 'skipped' => $skipped];
        }
        $rows = $kept;
        return Database::transaction(function (PDO $pdo) use ($rows, $skipped) {
            $ins = $pdo->prepare("INSERT INTO agent_spans (task_id, trace_id, span_id, parent_span_id, name, role_key, agent_id, status, start_ns, end_ns, attributes_json, project_id)
                                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
                                  ON CONFLICT(trace_id, span_id) DO UPDATE SET end_ns = excluded.end_ns, status = excluded.status, attributes_json = excluded.attributes_json
                                  WHERE agent_spans.task_id = excluded.task_id AND agent_spans.agent_id IS excluded.agent_id");
            foreach ($rows as $r) {
                $ins->execute($r);
            }
            // Retención: como máximo 5000 spans hijo por historia (las trazas no deben crecer sin límite).
            // Los raíz (parent_span_id NULL) no se podan: uno por sesión, y sin ellos los hijos quedan huérfanos en el visor.
            $prune = $pdo->prepare("DELETE FROM agent_spans WHERE task_id = ? AND parent_span_id IS NOT NULL
                                    AND id NOT IN (SELECT id FROM agent_spans WHERE task_id = ? AND parent_span_id IS NOT NULL ORDER BY id DESC LIMIT 5000)");
            foreach (array_unique(array_filter(array_column($rows, 0))) as $tid) {
                $prune->execute([$tid, $tid]);
            }
            return ['success' => true, 'recorded' => count($rows), 'skipped' => $skipped];
        });
    }

    /** Spans devueltos como máximo en el export OTLP; el resumen cuenta siempre todos. */
    private static function traceSpanLimit(): int
    {
        return 2000;
    }

    /**
     * Traza de una historia en formato OTLP/JSON (resourceSpans → scopeSpans → spans) más un resumen:
     * herramientas usadas, errores, duración total y coste/tokens reportados para la historia.
     * El resumen se agrega en SQL sobre todos los spans; el export lleva los raíz y los hijos más recientes
     * hasta traceSpanLimit() y marca `truncated` si quedaron fuera.
     * Códigos OTel: kind SERVER (2) para las llamadas tools/call (el servidor MCP atiende la petición del host,
     * como pide la convención semántica de MCP) e INTERNAL (1) para el raíz invoke_agent;
     * status UNSET (0) si salió bien y ERROR (2) si falló, como pide la especificación para la instrumentación.
     */
    public function getTrace(string $taskId, string $projectId): array
    {
        // project_id NULL: spans anteriores a la columna (ya validados contra la historia al purgar huérfanos).
        $scope = "task_id = ? AND (project_id = ? OR project_id IS NULL)";
        $args = [$taskId, $projectId];
        // wall_ms suma la duración de cada trace (sesión): las horas entre sesiones no cuentan como trabajo.
        $agg = $this->db->prepare("SELECT COALESCE(SUM(n), 0) AS n, COALESCE(SUM(e - s), 0) AS wall_ns FROM (
                                       SELECT COUNT(*) AS n, MIN(CAST(start_ns AS INTEGER)) AS s, MAX(CAST(end_ns AS INTEGER)) AS e
                                       FROM agent_spans WHERE {$scope} GROUP BY trace_id)");
        $agg->execute($args);
        $tot = $agg->fetch() ?: ['n' => 0, 'wall_ns' => 0];
        $byToolStmt = $this->db->prepare("SELECT COALESCE(json_extract(attributes_json, '$.\"gen_ai.tool.name\"'), name) AS tool,
                                                 COUNT(*) AS calls,
                                                 SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errors,
                                                 SUM(CAST((CAST(end_ns AS INTEGER) - CAST(start_ns AS INTEGER)) / 1000000 AS INTEGER)) AS total_ms
                                          FROM agent_spans
                                          WHERE {$scope} AND COALESCE(json_extract(attributes_json, '$.\"gen_ai.operation.name\"'), '') <> 'invoke_agent'
                                          GROUP BY tool ORDER BY calls DESC, tool ASC");
        $byToolStmt->execute($args);
        $byTool = [];
        $errors = 0;
        foreach ($byToolStmt->fetchAll() as $t) {
            $byTool[(string)$t['tool']] = ['calls' => (int)$t['calls'], 'errors' => (int)$t['errors'], 'total_ms' => (int)$t['total_ms']];
            $errors += (int)$t['errors'];
        }
        $limit = self::traceSpanLimit();
        // Raíz primero (pocos: uno por sesión) y luego los hijos más recientes, devueltos en orden de llegada.
        $stmt = $this->db->prepare("SELECT * FROM (
                                        SELECT id, trace_id, span_id, parent_span_id, name, role_key, agent_id, status, start_ns, end_ns, attributes_json
                                        FROM agent_spans WHERE {$scope}
                                        ORDER BY (parent_span_id IS NULL) DESC, id DESC LIMIT {$limit}
                                    ) ORDER BY id ASC");
        $stmt->execute($args);
        $spans = [];
        foreach ($stmt->fetchAll() as $r) {
            $attrs = json_decode((string)($r['attributes_json'] ?? '{}'), true) ?: [];
            if ($r['role_key'] !== null && $r['role_key'] !== '') {
                $attrs['gen_ai.agent.name'] = $r['role_key'];
            }
            if ($r['agent_id']) {
                $attrs['gen_ai.agent.id'] = $r['agent_id'];
            }
            $otAttrs = [];
            foreach ($attrs as $k => $v) {
                if ($v === null) {
                    continue;
                }
                $otAttrs[] = ['key' => $k, 'value' => is_int($v) ? ['intValue' => (string)$v] : (is_float($v) ? ['doubleValue' => $v] : (is_bool($v) ? ['boolValue' => $v] : ['stringValue' => (string)$v]))];
            }
            $status = $r['status'] === 'error' ? ['code' => 2, 'message' => (string)($attrs['error.type'] ?? 'error')] : ['code' => 0];
            $spans[] = array_filter([
                'traceId'           => $r['trace_id'],
                'spanId'            => $r['span_id'],
                'parentSpanId'      => $r['parent_span_id'],
                'name'              => $r['name'],
                'kind'              => isset($attrs['mcp.method.name']) ? 2 : 1,
                'startTimeUnixNano' => $r['start_ns'],
                'endTimeUnixNano'   => $r['end_ns'],
                'attributes'        => $otAttrs,
                'status'            => $status,
            ], fn($v) => $v !== null);
        }
        $u = $this->db->prepare("SELECT COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o, COALESCE(SUM(estimated_cost_usd),0) AS c FROM ai_token_usage WHERE task_id = ?");
        $u->execute([$taskId]);
        $usage = $u->fetch() ?: ['i' => 0, 'o' => 0, 'c' => 0];
        $total = (int)$tot['n'];
        return [
            'task_id' => $taskId,
            'summary' => [
                'spans'         => $total,
                'tool_calls'    => array_sum(array_column($byTool, 'calls')),
                'errors'        => $errors,
                'wall_ms'       => (int)round((int)$tot['wall_ns'] / 1e6),
                'tools'         => $byTool,
                'input_tokens'  => (int)$usage['i'],
                'output_tokens' => (int)$usage['o'],
                'cost_usd'      => round((float)$usage['c'], 6),
                'exported'      => count($spans),
                'truncated'     => count($spans) < $total,
            ],
            'otlp' => ['resourceSpans' => [[
                'resource'   => ['attributes' => [
                    ['key' => 'service.name', 'value' => ['stringValue' => 'agileforge-mcp']],
                    ['key' => 'agileforge.task_id', 'value' => ['stringValue' => $taskId]],
                ]],
                'scopeSpans' => [['scope' => ['name' => 'agileforge.mcp', 'version' => self::appVersion()], 'spans' => $spans]],
            ]]],
        ];
    }

    // ---------------------------------------------------------------- Exportación AGENTS.md / Agent Skills / A2A

    /**
     * Exporta el equipo del proyecto a formatos abiertos:
     *  - AGENTS.md (instrucciones comunes para cualquier agente de código);
     *  - .agents/skills/<rol>/SKILL.md (un Agent Skill por rol; name validado según la especificación);
     *  - .agents/agileforge-team.json (Agent Card A2A del equipo, solo de descubrimiento).
     * AgileForge no expone un endpoint A2A: la tarjeta no declara url, transporte, seguridad ni historial,
     * y no va en .well-known/ para no anunciar un servidor A2A en el host del repositorio.
     * $appBaseUrl es la raíz de la app (sin /api); AGILEFORGE_PUBLIC_URL la sustituye si está definida.
     * Devuelve los archivos como texto; escribirlos en disco es decisión del cliente.
     */
    public function exportAgents(?string $projectId, string $appBaseUrl): array
    {
        $project = $this->resolveProject($projectId);
        $public = getenv('AGILEFORGE_PUBLIC_URL');
        if (is_string($public) && preg_match('#^https?://[^\s/?\#]+(/[^\s?\#]*)?$#', $public)) {
            $appBaseUrl = rtrim($public, '/');
        }
        $registry = \AgileForge\Services\RoleRegistry::forProject($project ?: null);
        $packRoles = $registry->all();
        $stmt = $this->db->query("SELECT id, name, alias, description, specialty, ai_model, assigned_skills_json FROM roles ORDER BY id");
        $dbRows = [];
        foreach ($stmt->fetchAll() as $r) {
            $dbRows[(string)$r['id']] = $r;
        }
        // Equipo del proyecto: los roles de sus packs; sin packs cargados, los del tablero.
        $ids = $packRoles ? array_keys($packRoles) : array_keys($dbRows);
        sort($ids);
        $roles = [];
        $usedSlugs = [];
        $skipped = [];
        foreach ($ids as $id) {
            $id = (string)$id;
            $r = $dbRows[$id] ?? [];
            $def = $registry->get($id) ?? [];
            $slug = self::skillName($id);
            if ($slug === '' || isset($usedSlugs[$slug])) {
                // Nombre no representable o duplicado tras normalizar: no se exporta un SKILL.md inválido, pero se informa
                $skipped[] = ['id' => $id, 'slug' => $slug, 'reason' => $slug === '' ? 'invalid_name' : 'slug_collision', 'collides_with' => $slug === '' ? null : $usedSlugs[$slug]];
                continue;
            }
            $usedSlugs[$slug] = $id;
            $skills = json_decode((string)($r['assigned_skills_json'] ?? '[]'), true);
            $skills = is_array($skills) ? $skills : [];
            $roles[] = [
                'id'           => $id,
                'slug'         => $slug,
                'name'         => (string)(($def['name'] ?? '') ?: (($r['name'] ?? '') ?: $id)),
                'description'  => trim((string)(($def['description'] ?? '') ?: ($r['description'] ?? ''))),
                'specialty'    => trim((string)($r['specialty'] ?? '')),
                'capabilities' => $registry->capabilities($id),
                'skills'       => array_values(array_unique(array_map('strval', array_merge($skills, (array)($def['skills'] ?? []))))),
                'body'         => trim((string)($def['body'] ?? '')),
            ];
        }
        $pname = (string)($project['name'] ?? 'Proyecto');
        $files = [];

        $md = "# AGENTS.md — " . self::mdCell($pname) . "\n\n"
            . "> Generado por AgileForge. Fuente de verdad: el tablero; regenera este archivo (`npm run export-agents`) tras cambiar el equipo.\n\n"
            . self::projectCommandsSection((string)($project['path'] ?? ''))
            . "## Cómo trabajar en este repositorio\n\n"
            . "1. Toma trabajo del tablero AgileForge (MCP `agileforge`): `claim_next_task` o `claim_task`; no edites sin historia tomada.\n"
            . "2. Antes de tocar archivos, resérvalos con `reserve_files`; el hook `guard-leases` bloquea commits sobre archivos reservados por otro agente.\n"
            . "3. Si la historia tiene spec, cúmplela; si cambias el diseño, actualízala con `set_task_spec` (se detecta deriva frente a las ADR) y marca avance con `set_spec_task_done`.\n"
            . "4. Respeta el presupuesto de coste de la historia: al 80 % recibirás aviso, al 100 % no podrás tomar más trabajo.\n"
            . "5. Entrega con `submit_for_review` y evidencia de la DoD; QA dictamina con `review_task`.\n\n"
            . "## Equipo\n\n| Rol | Nombre | Especialidad | Capacidades |\n|---|---|---|---|\n";
        foreach ($roles as $r) {
            $md .= '| ' . self::mdCell($r['id']) . ' | ' . self::mdCell($r['name']) . ' | ' . self::mdCell($r['specialty'] ?: $r['description']) . ' | ' . self::mdCell(implode(', ', $r['capabilities'])) . " |\n";
        }
        $files[] = ['path' => 'AGENTS.md', 'content' => $md];

        $cardSkills = [];
        foreach ($roles as $r) {
            $desc = $r['description'] !== '' ? $r['description'] : ($r['specialty'] !== '' ? $r['specialty'] : "Rol {$r['name']} del equipo AgileForge.");
            $desc = trim((string)preg_replace('/\s+/u', ' ', $desc));
            // Agent Skills: la descripción dice qué hace y cuándo usarla, para que el agente la elija.
            if (!preg_match('/(?<![\p{L}])[úu]sal[oa]\b|\buse (it|this|when)\b/iu', $desc)) {
                $desc = rtrim($desc, '. ') . '. Úsalo cuando la historia necesite al rol ' . $r['name'] . ' (' . $r['id'] . ').';
            }
            $desc = mb_substr($desc, 0, 1024);
            $skill = "---\nname: {$r['slug']}\ndescription: " . json_encode($desc, JSON_UNESCAPED_UNICODE) . "\n---\n\n"
                // La marca permite al script de export reconocer (y podar) solo lo que generó él
                . "<!-- Generado por AgileForge: regenera con `npm run export-agents`. -->\n\n"
                . "# {$r['name']}\n\n"
                . ($r['specialty'] !== '' ? "**Especialidad:** {$r['specialty']}\n\n" : '')
                . "**Capacidades en el tablero:** " . implode(', ', $r['capabilities']) . "\n\n"
                . ($r['skills'] ? "**Skills relacionadas:** " . implode(', ', $r['skills']) . "\n\n" : '')
                . ($r['body'] !== '' ? $r['body'] . "\n" : "Trabaja según el flujo de AGENTS.md.\n");
            $files[] = ['path' => ".agents/skills/{$r['slug']}/SKILL.md", 'content' => $skill];
            $cardSkills[] = [
                'id'          => $r['id'],
                'name'        => $r['name'],
                'description' => $desc,
                'tags'        => array_values(array_unique(array_merge(['agileforge'], array_map('strval', $r['capabilities'])))),
            ];
        }

        $card = [
            'name'               => "AgileForge — {$pname}",
            'description'        => 'Equipo de agentes del proyecto ' . $pname . ' coordinado en el tablero AgileForge. Tarjeta de descubrimiento: el trabajo se encarga por el MCP o la API REST del tablero, no por un endpoint A2A.',
            'version'            => self::appVersion(),
            'provider'           => ['organization' => 'AgileForge', 'url' => rtrim($appBaseUrl, '/') . '/'],
            'capabilities'       => ['streaming' => false, 'pushNotifications' => false],
            'defaultInputModes'  => ['text/plain', 'application/json'],
            'defaultOutputModes' => ['text/plain', 'application/json'],
            'skills'             => $cardSkills,
        ];
        $files[] = ['path' => '.agents/agileforge-team.json', 'content' => json_encode($card, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n"];
        $projectPath = trim((string)($project['path'] ?? ''));
        return ['project_id' => $project['id'] ?? 'default', 'project_path' => $projectPath !== '' ? $projectPath : null, 'roles' => count($roles), 'files' => $files, 'skipped' => $skipped];
    }

    /** Versión de AgileForge según package.json (una sola fuente); '0.0.0' si no se puede leer. */
    private static function appVersion(): string
    {
        $file = dirname(__DIR__) . '/package.json';
        $raw = is_readable($file) ? file_get_contents($file) : false;
        $pkg = is_string($raw) ? json_decode(preg_replace('/^\xEF\xBB\xBF/', '', $raw), true) : null;
        $v = is_array($pkg) ? (string)($pkg['version'] ?? '') : '';
        return preg_match('/^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/', $v) ? $v : '0.0.0';
    }

    /** Nombre de Agent Skill válido: [a-z0-9-], 1-64, sin guiones al inicio/fin ni dobles. '' si no es representable. */
    public static function skillName(string $id): string
    {
        $s = strtolower(str_replace('_', '-', $id));
        $s = (string)preg_replace('/[^a-z0-9-]+/', '-', $s);
        $s = (string)preg_replace('/-{2,}/', '-', $s);
        $s = trim(substr(trim($s, '-'), 0, 64), '-');
        return $s;
    }

    /** Texto seguro dentro de una celda de tabla Markdown: escapa la sintaxis inline y aplana saltos de línea. */
    public static function mdCell(string $s): string
    {
        $s = str_replace(["\r\n", "\r", "\n"], ' ', mb_substr($s, 0, 200));
        return (string)preg_replace('/([\\\\`*_\[\]<>|#!~])/', '\\\\$1', $s);
    }

    /**
     * Sección «Comandos y estilo» de AGENTS.md a partir del repositorio del proyecto: scripts de package.json y
     * composer.json, y archivos de estilo y reglas presentes. Solo lee archivos pequeños y conocidos.
     */
    public static function projectCommandsSection(string $repoPath): string
    {
        $repoPath = rtrim($repoPath, "/\\");
        $commands = [];
        $styles = [];
        if ($repoPath !== '' && is_dir($repoPath)) {
            foreach (['package.json' => 'npm run', 'composer.json' => 'composer run'] as $file => $runner) {
                $full = $repoPath . DIRECTORY_SEPARATOR . $file;
                if (!is_file($full) || !is_readable($full) || filesize($full) > 512 * 1024) {
                    continue;
                }
                $json = json_decode((string)preg_replace('/^\xEF\xBB\xBF/', '', (string)file_get_contents($full)), true);
                $scripts = is_array($json) && is_array($json['scripts'] ?? null) ? $json['scripts'] : [];
                foreach (array_slice($scripts, 0, 30, true) as $name => $cmd) {
                    if (!is_string($name) || !preg_match('/^[A-Za-z0-9:._\-]{1,60}$/', $name)) {
                        continue;
                    }
                    $cmdText = is_array($cmd) ? implode(' && ', array_filter($cmd, 'is_string')) : (string)$cmd;
                    $commands[] = '| `' . $runner . ' ' . $name . '` | ' . self::mdCell($cmdText) . ' |';
                }
            }
            foreach (['CLAUDE.md', 'CONTRIBUTING.md', '.editorconfig', '.prettierrc', '.prettierrc.json', 'eslint.config.js', 'eslint.config.mjs', '.eslintrc.json', 'tsconfig.json', 'phpcs.xml', 'phpcs.xml.dist', 'phpstan.neon', 'pyproject.toml', 'ruff.toml'] as $f) {
                if (is_file($repoPath . DIRECTORY_SEPARATOR . $f)) {
                    $styles[] = '`' . $f . '`';
                }
            }
        }
        $out = "## Comandos del proyecto\n\n";
        if ($commands) {
            $out .= "Ejecuta las pruebas antes de entregar; usa estos comandos tal cual.\n\n| Comando | Hace |\n|---|---|\n" . implode("\n", $commands) . "\n\n";
        } else {
            $out .= "No se detectaron scripts (package.json / composer.json) en la ruta del proyecto. Añade aquí cómo compilar, probar y lanzar.\n\n";
        }
        $out .= "## Estilo y reglas\n\n"
            . ($styles ? 'Sigue la configuración del repositorio: ' . implode(', ', $styles) . ".\n" : "No se detectaron archivos de estilo; sigue las convenciones del código existente.\n")
            . "Valida toda entrada en el servidor, usa consultas preparadas y no subas secretos al repositorio.\n\n";
        return $out;
    }

    /**
     * Disparadores de columna: al entrar en Revisión se pide QA (evento qa_review_requested, visible en la cola
     * y en el stream); al entrar en Completada se desbloquean las historias que dependían de ésta.
     * Llamar dentro de la transacción que cambió el estado. Devuelve los ids desbloqueados.
     */
    public function fireColumnTriggers(PDO $pdo, string $id, string $status, ?string $roleKey, string $client, ?string $prevStatus = null): array
    {
        if ($prevStatus !== null && $prevStatus === $status) {
            return []; // sin cambio de columna no hay disparo (ni QA repetido ni desbloqueos dobles)
        }
        if ($prevStatus === 'completada') {
            // Reabrir una historia hecha vuelve a bloquear a las que dependían de ella
            $this->reblockDependents($pdo, $id, $client);
        }
        if ($status === 'revision') {
            // Volver a revisión (también desde completada) deja el PR otra vez sin aprobar
            $this->resetPrReady($pdo, $id, $roleKey ?: 'system', $client, 'status_revision');
            $this->insertEvent($pdo, $id, 'system', $client, 'qa_review_requested', ['by' => $roleKey]);
            return [];
        }
        if ($status === 'completada') {
            // Solo una historia completada (QA sin firma humana, o la firma humana en el panel) libera su PR
            $this->markPrReady($pdo, $id, $roleKey ?: 'system', $client);
            return $this->unblockDependents($pdo, $id, $client);
        }
        $this->resetPrReady($pdo, $id, $roleKey ?: 'system', $client, 'status_' . $status);
        return [];
    }

    private function readGitMeta(PDO $pdo, string $id): ?array
    {
        $st = $pdo->prepare("SELECT git_meta_json FROM tasks WHERE id = ?");
        $st->execute([$id]);
        $meta = json_decode((string)($st->fetchColumn() ?: 'null'), true);
        $st->closeCursor();
        return is_array($meta) ? $meta : null;
    }

    private function writeGitMeta(PDO $pdo, string $id, array $meta): void
    {
        $pdo->prepare("UPDATE tasks SET git_meta_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
            ->execute([json_encode($meta, JSON_UNESCAPED_UNICODE), $id]);
    }

    /**
     * Historia completada con PR enlazado (link_git): lo marca listo para salir de borrador.
     * El cliente (bin/worktree.mjs ready / gh pr ready) lo ejecuta en el repositorio; aquí queda la decisión registrada.
     */
    public function markPrReady(PDO $pdo, string $id, string $by, string $client = 'mcp'): bool
    {
        $meta = $this->readGitMeta($pdo, $id);
        if ($meta === null || empty($meta['pr_url']) || !empty($meta['pr_ready'])) {
            return false;
        }
        $meta['pr_ready'] = true;
        $meta['pr_ready_by'] = $by;
        $meta['pr_ready_url'] = $meta['pr_url']; // el PR exacto que QA dio por bueno
        // y el commit: el que estaba enlazado al entregar a revisión (lo que QA revisó), no el actual.
        // Sin entrega previa (completada desde el panel) vale el enlazado ahora. worktree ready exige que sea la cabeza del PR.
        $stmt = $pdo->prepare('SELECT review_evidence_json FROM tasks WHERE id = ?');
        $stmt->execute([$id]);
        $ev = json_decode((string)($stmt->fetchColumn() ?: 'null'), true);
        $stmt->closeCursor();
        if (is_array($ev) && array_key_exists('reviewed_commit_sha', $ev)) {
            $meta['pr_ready_sha'] = is_string($ev['reviewed_commit_sha']) ? $ev['reviewed_commit_sha'] : null;
        } else {
            $meta['pr_ready_sha'] = isset($meta['commit_sha']) && is_string($meta['commit_sha']) ? $meta['commit_sha'] : null;
        }
        $meta['pr_ready_at'] = gmdate('Y-m-d\TH:i:s\Z');
        $this->writeGitMeta($pdo, $id, $meta);
        $this->insertEvent($pdo, $id, $by, $client, 'pr_ready', ['pr_url' => $meta['pr_url'], 'commit_sha' => $meta['pr_ready_sha'], 'draft' => !empty($meta['pr_draft'])]);
        return true;
    }

    /**
     * La historia deja de estar completada o QA pide cambios: el PR vuelve a no estar listo.
     * pr_draft no se toca: refleja lo que el agente enlazó y gh pr ready decide sobre el PR real.
     */
    public function resetPrReady(PDO $pdo, string $id, string $by, string $client, string $reason): bool
    {
        $meta = $this->readGitMeta($pdo, $id);
        if ($meta === null || empty($meta['pr_ready'])) {
            return false;
        }
        $meta['pr_ready'] = false;
        unset($meta['pr_ready_by'], $meta['pr_ready_at'], $meta['pr_ready_url'], $meta['pr_ready_sha']);
        $this->writeGitMeta($pdo, $id, $meta);
        $this->insertEvent($pdo, $id, $by, $client, 'pr_ready_revoked', ['pr_url' => $meta['pr_url'] ?? null, 'reason' => $reason]);
        return true;
    }

    private function insertEvent(PDO $pdo, string $taskId, ?string $roleKey, string $client, string $type, array $payload): void
    {
        $pdo->prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, ?, ?)")
            ->execute([$taskId, $roleKey, $client, $type, json_encode($payload, JSON_UNESCAPED_UNICODE)]);
    }
}
