<?php
/**
 * Endpoints de las mejoras de coordinación: guard de reservas, presupuestos de coste, spec por historia,
 * trazas OpenTelemetry GenAI, stream de eventos (SSE), cola de QA y exportación AGENTS.md / A2A.
 * Se usa como trait de TaskController (mismo $this->repo y misma validación de proyecto activo).
 */

declare(strict_types=1);

namespace AgileForge\Controllers;

use AgileForge\Bootstrap;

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
            $res = $this->repo->checkLeases(self::optionalString($input, 'project'), $files, $agentId, $taskId);
        } catch (\InvalidArgumentException $e) {
            Bootstrap::fail($e->getMessage(), 404);
        }
        Bootstrap::jsonResponse(['success' => true] + $res);
    }

    /** POST tasks/{id}/budget — fija el presupuesto en USD (0 = sin límite). */
    public function setBudget(string $id, array $input, string $client): void
    {
        $this->requireTaskInActiveProject($id, $client);
        $raw = $input['budget_usd'] ?? null;
        if (!is_int($raw) && !is_float($raw) && !(is_string($raw) && is_numeric($raw))) {
            Bootstrap::fail('budget_usd debe ser un número (0 = sin límite)', 422);
        }
        $res = $this->repo->setTaskBudget($id, (float)$raw, self::optionalString($input, 'role_key', 60), $client);
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 422));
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

    /** GET tasks/{id}/trace — traza OTLP/JSON y resumen de herramientas, errores, duración y coste. */
    public function trace(string $id): void
    {
        if (!$this->repo->getTask($id)) {
            Bootstrap::fail('Historia de usuario no encontrada', 404);
        }
        Bootstrap::jsonResponse(['success' => true, 'task_id' => $id] + $this->repo->getTrace($id), 200, false);
    }

    /** POST spans — registra spans de llamadas a herramientas de un agente. */
    public function recordSpans(array $input): void
    {
        $spans = $input['spans'] ?? null;
        // array_is_list es PHP 8.1; range(0, -1) devuelve [0, -1], de ahí la guarda de lista vacía
        if (!is_array($spans) || ($spans !== [] && array_keys($spans) !== range(0, count($spans) - 1))) {
            Bootstrap::fail('spans debe ser una lista', 422);
        }
        $res = $this->repo->recordSpans($spans, self::optionalString($input, 'role_key', 60), Bootstrap::agentId());
        if (!$res['success']) {
            Bootstrap::fail($res['error'], (int)($res['code'] ?? 422));
        }
        Bootstrap::jsonResponse($res, 201);
    }

    /** GET review-queue — historias en revisión, la más antigua primero. */
    public function reviewQueue(array $query): void
    {
        try {
            $res = $this->repo->reviewQueue(isset($query['project']) && $query['project'] !== '' ? (string)$query['project'] : null);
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
        $base = $scheme . '://' . $host . rtrim(str_replace('\\', '/', dirname((string)($_SERVER['SCRIPT_NAME'] ?? '/api/index.php'))), '/');
        try {
            $res = $this->repo->exportAgents(isset($query['project']) && $query['project'] !== '' ? (string)$query['project'] : null, $base);
        } catch (\InvalidArgumentException $e) {
            Bootstrap::fail($e->getMessage(), 404);
        }
        Bootstrap::jsonResponse(['success' => true] + $res, 200, false);
    }

    /**
     * GET stream — Server-Sent Events con los eventos del proyecto posteriores a Last-Event-ID (o ?after=).
     * Conexión corta (AGILEFORGE_SSE_SECONDS, 0 con el servidor embebido de PHP, que es de un solo hilo):
     * el cliente reconecta solo con "retry" y, si el stream falla, vuelve al sondeo.
     */
    public function stream(array $query): void
    {
        $project = isset($query['project']) && $query['project'] !== '' ? (string)$query['project'] : null;
        try {
            $this->repo->resolveProject($project);
        } catch (\InvalidArgumentException $e) {
            Bootstrap::fail($e->getMessage(), 404);
        }
        $lastHeader = (string)($_SERVER['HTTP_LAST_EVENT_ID'] ?? '');
        $after = ctype_digit($lastHeader) ? (int)$lastHeader : (isset($query['after']) && ctype_digit((string)$query['after']) ? (int)$query['after'] : -1);
        if ($after < 0) {
            $after = $this->repo->lastEventId(); // cliente nuevo: solo lo que pase desde ahora
        }
        $env = getenv('AGILEFORGE_SSE_SECONDS');
        $seconds = $env !== false && ctype_digit($env) ? min(55, (int)$env) : (PHP_SAPI === 'cli-server' ? 0 : 25);

        if (function_exists('session_write_close')) {
            session_write_close();
        }
        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        http_response_code(200);
        header('Content-Type: text/event-stream; charset=utf-8');
        header('Cache-Control: no-cache, no-store');
        header('X-Accel-Buffering: no');
        echo "retry: 3000\n\n";

        $deadline = microtime(true) + $seconds;
        do {
            foreach ($this->repo->eventsSince($project, $after, 100) as $ev) {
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
        exit;
    }
}
