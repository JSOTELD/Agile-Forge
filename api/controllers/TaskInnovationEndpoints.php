<?php
/**
 * Endpoints de las mejoras de coordinación: guard de reservas, presupuestos de coste, spec por historia,
 * trazas OpenTelemetry GenAI, stream de eventos (SSE), cola de QA y exportación AGENTS.md / A2A.
 * Se usa como trait de TaskController (mismo $this->repo y misma validación de proyecto activo).
 */

declare(strict_types=1);

namespace AgileForge\Controllers;

use AgileForge\Bootstrap;
use AgileForge\Database;

trait TaskInnovationEndpoints
{
    /** Historia existente y, si el cliente no es el panel web, del proyecto activo. Devuelve la historia. */
    private function requireTaskInActiveProject(string $id, string $client): array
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
        return $task;
    }

    /**
     * Proyecto pedido por ?project= o en el cuerpo. Un agente solo puede pedir el proyecto activo: el resto
     * queda para el panel web (evita leer reservas, colas o el export de otro proyecto). null = el activo.
     */
    private function projectParam(mixed $raw): ?string
    {
        if (!is_string($raw) || trim($raw) === '') {
            return null;
        }
        $project = trim($raw);
        if (mb_strlen($project) > 120 || str_contains($project, "\0")) {
            Bootstrap::fail('project no es válido (máximo 120 caracteres)', 422);
        }
        if (!Bootstrap::isWebClient()) {
            $activeId = (string)($this->repo->getActiveProject()['id'] ?? 'default');
            if ($project !== $activeId) {
                Bootstrap::fail("Solo el panel web puede consultar otro proyecto ('{$project}'); el proyecto activo es '{$activeId}'.", 409);
            }
        }
        return $project;
    }

    private static function optionalString(array $input, string $key, int $max = 120): ?string
    {
        if (!isset($input[$key]) || !is_string($input[$key]) || trim($input[$key]) === '') {
            return null;
        }
        $v = trim($input[$key]);
        if (mb_strlen($v) > $max || str_contains($v, "\0")) {
            Bootstrap::fail("{$key} no es válido (máximo {$max} caracteres)", 422);
        }
        return $v;
    }

    /** POST leases/check — ¿algún archivo está reservado por otro agente? Lo usa el hook pre-commit. */
    public function checkLeases(array $input): void
    {
        $files = $input['files'] ?? null;
        if (!is_array($files) || count($files) === 0 || count($files) > 500) {
            Bootstrap::fail('files debe ser una lista de entre 1 y 500 rutas', 422);
        }
        foreach ($files as $f) {
            if (!is_string($f) || trim($f) === '' || mb_strlen($f) > 500 || str_contains($f, "\0")) {
                Bootstrap::fail('Cada ruta de files debe ser texto no vacío de hasta 500 caracteres', 422);
            }
        }
        $agentId = Bootstrap::agentId(); // verificado con su clave: nadie se hace pasar por otro agente
        $taskId = self::optionalString($input, 'task_id', 40);
        try {
            $res = $this->repo->checkLeases($this->projectParam($input['project'] ?? null), $files, $agentId, $taskId);
        } catch (\DomainException $e) {
            Bootstrap::fail($e->getMessage(), 422);
        } catch (\InvalidArgumentException $e) {
            Bootstrap::fail($e->getMessage(), 404);
        }
        // El agent_id de otro agente no se revela (mismo criterio que list_file_leases)
        foreach ($res['conflicts'] as &$c) {
            $c['agent_id'] = Bootstrap::visibleAgent($c['agent_id']);
        }
        unset($c);
        Bootstrap::jsonResponse(['success' => true] + $res);
    }

    /** POST tasks/{id}/budget — fija el presupuesto en USD (0 = sin límite). */
    public function setBudget(string $id, array $input, string $client): void
    {
        $this->requireTaskInActiveProject($id, $client);
        if ($client !== 'web') {
            // Un agente solo toca el presupuesto de la historia que tiene tomada: si no, podría bloquear la de otro
            $task = $this->repo->getTask($id);
            $owner = (string)($task['locked_agent'] ?? '');
            if ($owner === '' || $owner !== (string)Bootstrap::agentId()) {
                Bootstrap::fail("Solo el agente que tiene tomada la historia '{$id}' puede fijar su presupuesto; si no, pídelo desde el panel web.", 403, ['reason' => 'budget_lock_required']);
            }
        }
        $raw = $input['budget_usd'] ?? null;
        if (!is_int($raw) && !is_float($raw) && !(is_string($raw) && is_numeric($raw))) {
            Bootstrap::fail('budget_usd debe ser un número (0 = sin límite)', 422);
        }
        $res = $this->repo->setTaskBudget($id, (float)$raw, self::optionalString($input, 'role_key', 60), $client);
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 422), array_intersect_key($res, array_flip(['reason'])));
        }
        Bootstrap::jsonResponse($res);
    }

    /** POST sprint/budget — presupuesto del sprint activo del proyecto activo (un agente solo puede apretarlo). */
    public function setSprintBudget(array $input, string $client): void
    {
        $raw = $input['budget_usd'] ?? null;
        if (!is_int($raw) && !is_float($raw) && !(is_string($raw) && is_numeric($raw))) {
            Bootstrap::fail('budget_usd debe ser un número (0 = sin límite)', 422);
        }
        $project = (string)($this->repo->getActiveProject()['id'] ?? 'default');
        if ($client === 'web' && isset($input['project']) && is_string($input['project']) && $input['project'] !== '') {
            $project = $input['project'];
        }
        $res = $this->repo->setSprintBudget(self::optionalString($input, 'sprint_id', 80), $project, (float)$raw, $client);
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 422), array_intersect_key($res, array_flip(['reason'])));
        }
        Bootstrap::jsonResponse($res);
    }

    /** POST tasks/{id}/spec — guarda la spec (requisitos, diseño, subtareas, ADR) y su hash. */
    public function setSpec(string $id, array $input, string $client): void
    {
        $this->requireTaskInActiveProject($id, $client);
        $res = $this->repo->setSpec($id, $input, self::optionalString($input, 'role_key', 60), $client);
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 422));
        }
        Bootstrap::jsonResponse($res);
    }

    /** POST tasks/{id}/spec-task — marca o desmarca una subtarea de la spec ({index, done}). */
    public function setSpecTaskDone(string $id, array $input, string $client): void
    {
        $this->requireTaskInActiveProject($id, $client);
        $index = $input['index'] ?? null;
        if (!is_int($index) || $index < 0 || $index > 49 || !is_bool($input['done'] ?? null)) {
            Bootstrap::fail('index (entero 0-49) y done (booleano) son obligatorios', 422);
        }
        $res = $this->repo->setSpecTaskDone($id, $index, $input['done'], self::optionalString($input, 'role_key', 60), $client);
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 422));
        }
        Bootstrap::jsonResponse($res);
    }

    /** GET tasks/{id}/trace — traza OTLP/JSON y resumen de herramientas, errores, duración y coste. */
    public function trace(string $id): void
    {
        $task = $this->requireTaskInActiveProject($id, Bootstrap::isWebClient() ? 'web' : 'mcp');
        Bootstrap::jsonResponse(['success' => true, 'task_id' => $id] + $this->repo->getTrace($id, (string)($task['project_id'] ?: 'default')), 200, false);
    }

    /** POST spans — registra spans de llamadas a herramientas de un agente. */
    public function recordSpans(array $input): void
    {
        $spans = $input['spans'] ?? null;
        // array_is_list es PHP 8.1; range(0, -1) devuelve [0, -1], de ahí la guarda de lista vacía
        if (!is_array($spans) || ($spans !== [] && array_keys($spans) !== range(0, count($spans) - 1))) {
            Bootstrap::fail('spans debe ser una lista', 422);
        }
        // Los agentes solo trazan historias del proyecto activo; el panel web puede registrar en cualquiera.
        $project = Bootstrap::isWebClient() ? null : (string)($this->repo->getActiveProject()['id'] ?? 'default');
        $res = $this->repo->recordSpans($spans, self::optionalString($input, 'role_key', 60), Bootstrap::agentId(), $project);
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 422));
        }
        Bootstrap::jsonResponse($res, 201);
    }

    /** GET review-queue — historias en revisión, la más antigua primero (?limit=1-100, ?offset). */
    public function reviewQueue(array $query): void
    {
        $limit = isset($query['limit']) && ctype_digit((string)$query['limit']) ? (int)$query['limit'] : 50;
        $offset = isset($query['offset']) && ctype_digit((string)$query['offset']) ? (int)$query['offset'] : 0;
        if ($limit < 1 || $limit > 100 || $offset > 100000) {
            Bootstrap::fail('limit debe estar entre 1 y 100 y offset ser un entero no negativo', 422);
        }
        try {
            $res = $this->repo->reviewQueue($this->projectParam($query['project'] ?? null), $limit, $offset);
        } catch (\InvalidArgumentException $e) {
            Bootstrap::fail($e->getMessage(), 404);
        }
        Bootstrap::jsonResponse(['success' => true] + $res, 200, false);
    }

    /** GET export/agents — AGENTS.md, Agent Skills por rol y Agent Cards A2A como archivos de texto. */
    public function exportAgents(array $query): void
    {
        $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
        $host = (string)($_SERVER['HTTP_HOST'] ?? 'localhost');
        if (!preg_match('/^[A-Za-z0-9.\-]+(:\d{1,5})?$|^\[[0-9a-fA-F:]+\](:\d{1,5})?$/', $host)) {
            $host = 'localhost';
        }
        // SCRIPT_NAME es …/api/index.php: la raíz de la app es el padre de /api (evita rutas /api/api).
        $apiDir = str_replace('\\', '/', dirname((string)($_SERVER['SCRIPT_NAME'] ?? '/api/index.php')));
        $base = $scheme . '://' . $host . rtrim(str_replace('\\', '/', dirname($apiDir)), '/');
        try {
            $res = $this->repo->exportAgents($this->projectParam($query['project'] ?? null), $base);
        } catch (\InvalidArgumentException $e) {
            Bootstrap::fail($e->getMessage(), 404);
        }
        Bootstrap::jsonResponse(['success' => true] + $res, 200, false);
    }

    /**
     * GET stream — Server-Sent Events con los eventos del proyecto posteriores a Last-Event-ID (o ?after=).
     * Conexión corta (AGILEFORGE_SSE_SECONDS, 0 con el servidor embebido de PHP, que es de un solo hilo):
     * el cliente reconecta solo con "retry" y, si el stream falla, vuelve al sondeo. Con 0 s la respuesta es
     * de un solo disparo y pide "retry: 5000" para no ocupar el único hilo del servidor embebido.
     * Tras "retry" va siempre un "id:" con el punto de partida: así el cliente reanuda sin huecos aunque la
     * conexión cierre sin eventos. Si el Last-Event-ID es mayor que el último evento (base de datos
     * restaurada o reiniciada) se envía un evento "reset" para que el panel recargue todo.
     */
    public function stream(array $query): void
    {
        $project = $this->projectParam($query['project'] ?? null);
        try {
            $pid = (string)($this->repo->resolveProject($project)['id'] ?? 'default');
        } catch (\InvalidArgumentException $e) {
            Bootstrap::fail($e->getMessage(), 404);
        }
        $lastHeader = (string)($_SERVER['HTTP_LAST_EVENT_ID'] ?? '');
        $after = ctype_digit($lastHeader) ? (int)$lastHeader : (isset($query['after']) && ctype_digit((string)$query['after']) ? (int)$query['after'] : -1);
        $lastId = $this->repo->lastEventId();
        $reset = false;
        if ($after < 0) {
            $after = $lastId; // cliente nuevo: solo lo que pase desde ahora
        } elseif ($after > $lastId) {
            $after = $lastId; // el cliente viene de otra base de datos: que recargue y siga desde aquí
            $reset = true;
        }
        $env = getenv('AGILEFORGE_SSE_SECONDS');
        $seconds = $env !== false && ctype_digit($env) ? min(55, (int)$env) : (PHP_SAPI === 'cli-server' ? 0 : 25);
        // Cada stream ocupa un worker de PHP: como mucho AGILEFORGE_SSE_MAX a la vez (por defecto 8).
        // El hueco es un flock que el sistema libera solo al terminar el proceso, aunque muera.
        $slot = $seconds > 0 ? self::acquireStreamSlot() : true;
        if ($slot === false) {
            header('Retry-After: 15');
            Bootstrap::fail('Demasiados streams en vivo abiertos; el panel seguirá con refresco periódico.', 503);
        }

        if (function_exists('session_write_close')) {
            session_write_close();
        }
        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        if ($seconds > 0) {
            set_time_limit($seconds + 15); // max_execution_time no debe cortar el stream a medias
        }
        http_response_code(200);
        header('Content-Type: text/event-stream; charset=utf-8');
        header('Cache-Control: no-cache, no-store');
        header('X-Accel-Buffering: no');
        echo 'retry: ' . ($seconds > 0 ? 3000 : 5000) . "\n" . 'id: ' . $after . "\n\n";
        if ($reset) {
            echo 'id: ' . $after . "\nevent: reset\ndata: " . json_encode(['type' => 'reset', 'id' => $after]) . "\n\n";
        }

        $deadline = microtime(true) + $seconds;
        do {
            foreach ($this->repo->eventsSinceForProject($pid, $after, 100) as $ev) {
                $after = $ev['id'];
                echo 'id: ' . $ev['id'] . "\n" . "event: board\n" . 'data: ' . json_encode($ev, JSON_UNESCAPED_UNICODE) . "\n\n";
            }
            echo ": ping\n\n";
            flush();
            if (connection_aborted() || microtime(true) >= $deadline) {
                break;
            }
            usleep(1000000);
        } while (true);
        if (is_resource($slot)) {
            flock($slot, LOCK_UN);
            fclose($slot);
        }
        exit;
    }

    /** @return resource|false Un hueco libre de stream (flock no bloqueante) o false si están todos ocupados. */
    private static function acquireStreamSlot()
    {
        $env = getenv('AGILEFORGE_SSE_MAX');
        $max = $env !== false && ctype_digit($env) ? max(1, min(64, (int)$env)) : 8;
        $dir = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'agileforge-sse-' . substr(sha1(Database::getDbPath()), 0, 12);
        if (!is_dir($dir) && !mkdir($dir, 0700, true) && !is_dir($dir)) {
            error_log("AgileForge SSE: no se pudo crear {$dir}; se sirve el stream sin límite");
            return true;
        }
        for ($i = 0; $i < $max; $i++) {
            $fh = fopen($dir . DIRECTORY_SEPARATOR . "slot-{$i}.lock", 'c');
            if ($fh === false) {
                continue;
            }
            if (flock($fh, LOCK_EX | LOCK_NB)) {
                return $fh;
            }
            fclose($fh);
        }
        return false;
    }
}
