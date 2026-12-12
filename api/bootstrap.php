<?php
/**
 * AgileForge - Bootstrap & Security Middleware
 * Autenticación por token, validación de Host/Origin, Content-Type y protección de Workspace.
 */

declare(strict_types=1);

namespace AgileForge;

require_once __DIR__ . '/Database.php';
require_once __DIR__ . '/Repository.php';

class Bootstrap
{
    private static ?string $apiToken = null;
    private static ?string $viewToken = null;
    private static bool $envLoaded = false;
    private static bool $viewTokenTried = false;

    public static function init(): void
    {
        self::registerErrorHandlers();

        // Headers universales de seguridad y JSON
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store, no-cache, must-revalidate');
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: DENY');
        // OWASP: X-XSS-Protection está obsoleta y puede introducir fugas; se desactiva explícitamente.
        header('X-XSS-Protection: 0');

        self::loadEnv();
        self::verifyHostAndOrigin();
        self::checkRateLimit();
    }

    /**
     * Cualquier error no controlado se devuelve como JSON (nunca HTML ni cuerpo vacío),
     * y queda registrado en data/logs/agileforge.log para poder diagnosticarlo.
     */
    public static function registerErrorHandlers(): void
    {
        if (php_sapi_name() !== 'cli') {
            ini_set('display_errors', '0');
        }

        set_exception_handler(function (\Throwable $e): void {
            // AUD-B-06: el detalle queda en el log con un id de correlación; al cliente solo llega el id.
            $ref = bin2hex(random_bytes(4));
            self::log('EXCEPTION [ref ' . $ref . '] ' . get_class($e) . ': ' . $e->getMessage() . ' @ ' . basename($e->getFile()) . ':' . $e->getLine());
            if (!headers_sent()) {
                http_response_code(500);
                header('Content-Type: application/json; charset=utf-8');
            }
            echo json_encode([
                'success' => false,
                'error'   => 'Error interno del servidor. Referencia: ' . $ref . ' (detalle en data/logs/agileforge.log).',
                'ref'     => $ref,
            ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        });

        register_shutdown_function(function (): void {
            $err = error_get_last();
            if (!$err || !in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)) {
                return;
            }
            self::log('FATAL ' . $err['message'] . ' @ ' . basename((string)$err['file']) . ':' . $err['line']);
            $msg = $err['message'];
            if (str_contains($msg, 'Maximum execution time')) {
                $msg = 'La operación tardó demasiado y el servidor la cortó. Si usas IA local, prueba con un modelo más rápido o menos participantes.';
            }
            if (!headers_sent()) {
                http_response_code(500);
                header('Content-Type: application/json; charset=utf-8');
            }
            echo json_encode(['success' => false, 'error' => $msg], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        });
    }

    /** Registro de diagnóstico en data/logs/agileforge.log (la carpeta data/ no es accesible por web). */
    public static function log(string $message): void
    {
        $dir = dirname(__DIR__) . '/data/logs';
        // Si el registro propio falla se usa el error_log de PHP: un fallo de log nunca debe romper la petición
        if (!is_dir($dir) && !mkdir($dir, 0750, true) && !is_dir($dir)) {
            error_log('AgileForge: no se pudo crear ' . $dir . ' — ' . $message);
            return;
        }
        $file = $dir . '/agileforge.log';
        if (is_file($file) && filesize($file) > 2_000_000 && !rename($file, $dir . '/agileforge.old.log')) {
            error_log('AgileForge: no se pudo rotar ' . $file);
        }
        if (file_put_contents($file, '[' . date('Y-m-d H:i:s') . '] ' . $message . PHP_EOL, FILE_APPEND | LOCK_EX) === false) {
            error_log('AgileForge: ' . $message);
        }
    }

    /** Valor de una variable del .env (o del entorno del sistema). */
    public static function env(string $key, string $default = ''): string
    {
        if (!self::$envLoaded) {
            self::loadEnv();
        }
        $val = $_ENV[$key] ?? getenv($key);
        return ($val === false || $val === null || $val === '') ? $default : (string)$val;
    }

    /**
     * Escribe (o borra con null) una variable en el .env de forma atómica.
     * Se usa para guardar claves de API que el usuario pega en la interfaz; nunca se devuelven al navegador.
     */
    public static function setEnvValue(string $key, ?string $value): void
    {
        if (!preg_match('/^[A-Z][A-Z0-9_]{2,63}$/', $key)) {
            throw new \InvalidArgumentException('Nombre de variable no válido.');
        }
        if ($value !== null && (preg_match('/[\r\n"\'\\\\]/', $value) || strlen($value) > 400)) {
            throw new \InvalidArgumentException('El valor contiene caracteres no permitidos.');
        }

        $envFile = dirname(__DIR__) . '/.env';
        $lines = is_file($envFile) ? (file($envFile, FILE_IGNORE_NEW_LINES) ?: []) : [];
        $out = [];
        $found = false;
        foreach ($lines as $line) {
            if (preg_match('/^\s*#?\s*' . preg_quote($key, '/') . '\s*=/', $line)) {
                if (!$found && $value !== null) {
                    $out[] = $key . '=' . $value;
                }
                $found = true;
                continue;
            }
            $out[] = $line;
        }
        if (!$found && $value !== null) {
            $out[] = $key . '=' . $value;
        }

        // Contiene claves de API y tokens: permisos 0600 también al reemplazarlo (en Windows chmod no hace nada)
        $tmp = $envFile . '.tmp';
        if (self::writePrivateFile($tmp, implode("\n", $out) . "\n") === false || !rename($tmp, $envFile)) {
            if (is_file($tmp)) {
                unlink($tmp);
            }
            throw new \RuntimeException('No se pudo escribir el archivo .env');
        }
        self::restrictPermissions($envFile);

        if ($value === null) {
            unset($_ENV[$key]);
            putenv($key);
        } else {
            $_ENV[$key] = $value;
        }
    }

    /** Escribe un archivo que solo debe leer su propietario (0600). umask 077 evita una ventana con permisos más abiertos. */
    private static function writePrivateFile(string $file, string $content)
    {
        $old = umask(0077);
        try {
            $n = file_put_contents($file, $content, LOCK_EX);
        } finally {
            umask($old);
        }
        if ($n !== false) {
            self::restrictPermissions($file);
        }
        return $n;
    }

    /** chmod 0600; en Windows no aplica y no se considera error. */
    private static function restrictPermissions(string $file): void
    {
        if (PHP_OS_FAMILY !== 'Windows' && !chmod($file, 0600)) {
            error_log('AgileForge: no se pudo aplicar 0600 a ' . basename($file));
        }
    }

    public static function checkRateLimit(int $maxPerMinute = 180): void
    {
        // No aplicar límite en pruebas directas por CLI
        if (php_sapi_name() === 'cli') {
            return;
        }

        if (getenv('AGILEFORGE_RATE_LIMIT') && is_numeric(getenv('AGILEFORGE_RATE_LIMIT'))) {
            $maxPerMinute = (int)getenv('AGILEFORGE_RATE_LIMIT');
        }

        $ip = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
        $now = time();
        $minute = (int)($now / 60);

        // Almacenar conteo en archivo de cache temporal
        $tempDir = sys_get_temp_dir() . '/agileforge_ratelimit';
        if (!is_dir($tempDir) && !mkdir($tempDir, 0700, true) && !is_dir($tempDir)) {
            error_log('AgileForge: sin carpeta de rate limit en ' . $tempDir . '; la petición sigue sin límite');
            return;
        }

        $hashKey = md5($ip . '_' . self::getToken() . '_' . $minute);
        $file = $tempDir . '/' . $hashKey . '.json';

        $currentCount = 1;
        $fp = fopen($file, 'c+');
        if ($fp !== false) {
            if (flock($fp, LOCK_EX)) {
                $raw = stream_get_contents($fp);
                $data = $raw !== false && $raw !== '' ? (json_decode($raw, true) ?: []) : [];
                $currentCount = (int)($data['count'] ?? 0) + 1;
                rewind($fp);
                ftruncate($fp, 0);
                fwrite($fp, (string)json_encode(['count' => $currentCount, 'time' => $now]));
                fflush($fp);
                flock($fp, LOCK_UN);
            }
            fclose($fp);
        } else {
            if (file_exists($file)) {
                $data = json_decode((string)file_get_contents($file), true) ?: [];
                $currentCount = (int)($data['count'] ?? 0) + 1;
            }
            if (file_put_contents($file, json_encode(['count' => $currentCount, 'time' => $now]), LOCK_EX) === false) {
                error_log('AgileForge: no se pudo guardar el contador de rate limit');
            }
        }

        // Limpiar archivos viejos (1 de cada 100 peticiones)
        if (rand(1, 100) === 1) {
            foreach (glob($tempDir . '/*.json') ?: [] as $oldFile) {
                // Otra petición pudo borrarlo entre glob() y unlink(): se comprueba antes
                if (is_file($oldFile) && filemtime($oldFile) < ($now - 120)) {
                    unlink($oldFile);
                }
            }
        }

        // Si excede el límite permitido por minuto
        if ($currentCount > $maxPerMinute) {
            http_response_code(429);
            header('Retry-After: 60');
            echo json_encode([
                'success' => false,
                'error' => 'Rate limit local excedido: detector de bucles de agentes de IA activado.',
                'detail' => "Se superaron las {$maxPerMinute} peticiones en 60 segundos.",
                'hint' => 'Verifica si algún subagente está ejecutando herramientas en bucle recursivo sin condición de parada.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
    }

    public static function loadEnv(): void
    {
        $envFile = dirname(__DIR__) . '/.env';

        if (!file_exists($envFile)) {
            // Primer arranque: token principal + token de solo lectura (ADR-004) + ruta de la base de datos.
            $content = 'AGILEFORGE_API_TOKEN=' . bin2hex(random_bytes(32)) . "\n"
                . 'AGILEFORGE_VIEW_TOKEN=' . bin2hex(random_bytes(32)) . "\n"
                . "AGILEFORGE_DB_PATH=data/agileforge.sqlite\nAGILEFORGE_ENV=local\n";
            self::writePrivateFile($envFile, $content);
        }

        self::parseEnvFile($envFile);
        self::$envLoaded = true;

        if (!self::$viewTokenTried && (self::isPlaceholder(self::$apiToken) || self::isPlaceholder(self::$viewToken))) {
            self::$viewTokenTried = true;
            self::ensureTokens($envFile);
        }
    }

    /** Vacío o valor de ejemplo copiado de .env.example (p. ej. "tu_token_…"): hay que generar uno real. */
    private static function isPlaceholder(?string $val): bool
    {
        return $val === null || $val === '' || (bool)preg_match('/^(tu_|your_|changeme|<)/i', $val);
    }

    private static function parseEnvFile(string $envFile): void
    {
        $lines = file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [];
        foreach ($lines as $line) {
            $line = trim($line);
            if ($line === '' || str_starts_with($line, '#')) {
                continue;
            }
            if (str_contains($line, '=')) {
                [$k, $v] = explode('=', $line, 2);
                $key = trim($k);
                $val = trim($v, " \t\n\r\0\x0B\"'");
                $_ENV[$key] = $val;
                if ($key === 'AGILEFORGE_API_TOKEN') {
                    self::$apiToken = $val;
                }
                if ($key === 'AGILEFORGE_VIEW_TOKEN') {
                    self::$viewToken = $val;
                }
            }
        }
    }

    /**
     * Genera los tokens que falten en el .env (instalaciones anteriores a ADR-004, o .env copiado de .env.example):
     * AGILEFORGE_API_TOKEN y AGILEFORGE_VIEW_TOKEN. Se serializa con flock y se vuelve a leer dentro del bloqueo
     * para que dos peticiones simultáneas no los regeneren. Nunca toca un token ya válido.
     */
    private static function ensureTokens(string $envFile): void
    {
        // El bloqueo va en un archivo aparte: en Windows no se puede reemplazar (rename) un archivo abierto
        $fh = fopen(sys_get_temp_dir() . '/agileforge_env_' . md5($envFile) . '.lock', 'c');
        if ($fh === false) {
            error_log('AgileForge: no se pudo abrir el bloqueo de tokens del .env');
            return;
        }
        try {
            if (!flock($fh, LOCK_EX)) {
                return;
            }
            self::$apiToken = self::$viewToken = null;
            self::parseEnvFile($envFile);
            foreach (['AGILEFORGE_API_TOKEN' => self::$apiToken, 'AGILEFORGE_VIEW_TOKEN' => self::$viewToken] as $key => $current) {
                if (!self::isPlaceholder($current)) {
                    continue;
                }
                try {
                    self::setEnvValue($key, bin2hex(random_bytes(32)));
                } catch (\Throwable $e) {
                    self::log("No se pudo escribir {$key} en .env: " . $e->getMessage());
                }
            }
            self::parseEnvFile($envFile);
        } finally {
            flock($fh, LOCK_UN);
            fclose($fh);
        }
    }

    public static function getToken(): string
    {
        if (self::$apiToken === null) {
            self::loadEnv();
        }
        return self::$apiToken ?? '';
    }

    /**
     * Token de solo lectura (ADR-004): válido únicamente para GET en api/index.php.
     * Lo incrusta vista.php en la meta `agileforge-view-token`. Nunca equivale al token principal.
     * Si el .env no es escribible se deriva del token principal con HMAC (no permite recuperar el principal).
     */
    public static function viewToken(): string
    {
        if (!self::$envLoaded) {
            self::loadEnv();
        }
        if (!self::isPlaceholder(self::$viewToken)) {
            return self::$viewToken;
        }
        $main = self::getToken();
        return $main === '' ? '' : hash_hmac('sha256', 'agileforge-view-token', $main);
    }

    /**
     * AUD-B-02 / AUD-B-11: la petición debe venir de la propia máquina (REMOTE_ADDR loopback) y con un Host local.
     * El Host solo no basta: un cliente que no es navegador lo falsifica; REMOTE_ADDR no.
     */
    public static function isLoopbackRequest(): bool
    {
        $host = (string)($_SERVER['HTTP_HOST'] ?? '');
        $hostOnly = strtolower(trim((string)(parse_url('http://' . $host, PHP_URL_HOST) ?? ''), '[]'));
        if (!in_array($hostOnly, ['localhost', '127.0.0.1', '::1'], true)) {
            return false;
        }
        $remote = (string)($_SERVER['REMOTE_ADDR'] ?? '');
        return $remote === '' || $remote === '::1' || str_starts_with($remote, '127.') || $remote === '::ffff:127.0.0.1';
    }

    /**
     * Protección de las páginas HTML que embeben un token (index.php, vista.php): solo localhost
     * y sin poder incrustarse en un iframe ajeno (AUD-B-02, AUD-B-04).
     */
    public static function guardPage(): void
    {
        if (php_sapi_name() === 'cli') {
            return;
        }
        header('X-Frame-Options: DENY');
        header("Content-Security-Policy: frame-ancestors 'none'");
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: no-referrer');
        if (!self::isLoopbackRequest()) {
            http_response_code(403);
            header('Content-Type: text/plain; charset=UTF-8');
            echo 'Acceso denegado: AgileForge solo atiende peticiones desde esta máquina (localhost).';
            exit;
        }
    }

    public static function verifyHostAndOrigin(): void
    {
        // Permitir ejecución directa por CLI
        if (php_sapi_name() === 'cli') {
            return;
        }

        // 1. Validar Host
        $allowedHosts = ['localhost', '127.0.0.1', '::1'];
        if (!self::isLoopbackRequest()) {
            self::fail('Acceso denegado: Host no autorizado. Solo permitido en localhost.', 403);
        }

        // 2. Validar Origin / Referer si existen (Protección CSRF)
        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        if ($origin !== '') {
            $parsed = parse_url($origin);
            $originHost = trim(strtolower($parsed['host'] ?? ''), '[]');
            if (!in_array($originHost, $allowedHosts, true)) {
                self::fail('Acceso denegado: Origin externo no permitido.', 403);
            }
        }
    }

    /**
     * Autenticación por cabecera (X-AgileForge-Token o Authorization: Bearer). Ya no se acepta ?token= en la URL
     * (ADR-004: los tokens en la URL acaban en logs e historiales).
     * El token principal lo permite todo; el token de vista solo cuando $allowViewToken es true (api/index.php)
     * y el método es GET/HEAD. En cualquier otro caso el token de vista recibe 403.
     * Devuelve 'full' (token principal) o 'view' (token de vista): con 'view' el llamante debe aplicar la lista blanca
     * de rutas (Bootstrap::requireViewRoute).
     */
    public static function requireAuth(bool $allowViewToken = false): string
    {
        $token = self::getToken();
        if ($token === '') {
            self::fail('Token del servidor no configurado.', 500);
        }

        $authHeader = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
        if ($authHeader === '' && function_exists('apache_request_headers')) {
            $reqHeaders = apache_request_headers();
            $authHeader = $reqHeaders['Authorization'] ?? $reqHeaders['authorization'] ?? '';
        }
        $customHeader = $_SERVER['HTTP_X_AGILEFORGE_TOKEN'] ?? '';
        if ($customHeader === '' && function_exists('apache_request_headers')) {
            $reqHeaders = apache_request_headers();
            $customHeader = $reqHeaders['X-AgileForge-Token'] ?? $reqHeaders['x-agileforge-token'] ?? '';
        }

        $providedToken = '';
        if ($customHeader !== '') {
            $providedToken = trim($customHeader);
        } elseif (preg_match('/Bearer\s+(.*)$/i', $authHeader, $matches)) {
            $providedToken = trim($matches[1]);
        }

        if ($providedToken !== '' && hash_equals($token, $providedToken)) {
            return 'full';
        }

        $view = self::viewToken();
        if ($providedToken !== '' && $view !== '' && hash_equals($view, $providedToken)) {
            $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
            if ($allowViewToken && in_array($method, ['GET', 'HEAD'], true)) {
                return 'view';
            }
            self::fail(
                'Token de vista de solo lectura: solo sirve para GET en api/index.php. Para escribir usa el token principal.',
                403
            );
        }

        self::fail('No autorizado: Token de AgileForge inválido o ausente.', 401, [
            'hint' => 'Envía el token mediante el header "Authorization: Bearer <TOKEN>" o "X-AgileForge-Token: <TOKEN>".',
        ]);
    }

    /**
     * Lista blanca de rutas GET del token de vista (H2). $segments = ruta sin base ni "index.php", p. ej. ['tasks', 'US-1'].
     * Permitidas: overview, events, meetings, meetings/{id}, decisions, tasks, tasks/{id}, sprint/status, roles/{id}/brief.
     * Todo lo demás (/state, /skills, /roles, …) → 403.
     */
    public static function requireViewRoute(array $segments): void
    {
        $n = count($segments);
        $a = $segments[0] ?? '';
        $ok = match (true) {
            $n === 1 => in_array($a, ['overview', 'events', 'meetings', 'decisions', 'tasks', 'memories', 'search', 'leases', 'standards', 'review-queue', 'stream'], true),
            $n === 2 => ($a === 'meetings' || $a === 'tasks' || $a === 'memories' || $a === 'standards') && $segments[1] !== ''
                || ($a === 'sprint' && $segments[1] === 'status')
                || ($a === 'graph' && $segments[1] === 'health'),
            $n === 3 => $a === 'roles' && $segments[1] !== '' && $segments[2] === 'brief'
                || ($a === 'tasks' && $segments[1] !== '' && $segments[2] === 'trace'),
            default => false,
        };
        if (!$ok) {
            self::fail(
                'Token de vista de solo lectura: esta ruta no está permitida. Rutas GET permitidas: overview, events, meetings, '
                . 'meetings/{id}, decisions, tasks, tasks/{id}, sprint/status, graph/health y roles/{id}/brief. Para el resto usa el token principal.',
                403
            );
        }
    }

    /** Error JSON uniforme {"success":false,"error":"…"} y fin de la petición. */
    public static function fail(string $message, int $code = 400, array $extra = []): void
    {
        self::jsonResponse(['success' => false, 'error' => $message] + $extra, $code);
    }

    public static function requireJsonBody(): array
    {
        $contentType = $_SERVER['CONTENT_TYPE'] ?? $_SERVER['HTTP_CONTENT_TYPE'] ?? '';
        if (!str_contains(strtolower($contentType), 'application/json')) {
            self::fail('Content-Type no soportado. Se exige application/json', 415);
        }

        // AUD-B-09: límite de cuerpo (1 MiB) antes de leerlo entero en memoria.
        $declared = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
        if ($declared > self::MAX_BODY_BYTES) {
            self::fail('El cuerpo de la petición supera el máximo permitido (1 MB).', 413);
        }
        $raw = file_get_contents('php://input', false, null, 0, self::MAX_BODY_BYTES + 1);
        if ($raw !== false && strlen($raw) > self::MAX_BODY_BYTES) {
            self::fail('El cuerpo de la petición supera el máximo permitido (1 MB).', 413);
        }
        $input = json_decode((string)$raw, true);

        if (!is_array($input)) {
            self::fail('Payload JSON malformado o vacío', 400);
        }

        return self::sanitizeClient($input);
    }

    public const MAX_BODY_BYTES = 1048576;

    /**
     * Prueba de "cliente web" (AUD-B-03 / AUD-M-01). El privilegio humano (client: "web") ya no se acepta
     * solo por declararlo en el body: la petición debe traer la cabecera X-AgileForge-Web-Proof, que solo
     * conoce la página del panel (index.php la incrusta). El servidor MCP no la envía, así que un agente que
     * declare client "web" se trata como 'api'.
     */
    public static function webProof(): string
    {
        $main = self::getToken();
        return $main === '' ? '' : hash_hmac('sha256', 'agileforge-web-client-v1', $main);
    }

    public static function isWebClient(): bool
    {
        $proof = self::webProof();
        $sent = (string)($_SERVER['HTTP_X_AGILEFORGE_WEB_PROOF'] ?? '');
        return $proof !== '' && $sent !== '' && hash_equals($proof, $sent);
    }

    /** Identidad del agente concreto que hace la petición (dos directores del mismo rol son agentes distintos). */
    private static ?string $agentId = null;

    /** Normaliza un agent_id: 1-120 caracteres [A-Za-z0-9._:@/-]; cualquier otra cosa se descarta. */
    public static function normalizeAgentId($raw): ?string
    {
        if (!is_string($raw)) {
            return null;
        }
        $v = trim($raw);
        if ($v === '' || strlen($v) > 120 || !preg_match('#^[A-Za-z0-9._:@/-]+$#', $v)) {
            return null;
        }
        return $v;
    }

    /** Clave del agente que llegó en el cuerpo (agent_key); la cabecera X-AgileForge-Agent-Key tiene prioridad. */
    private static ?string $agentKey = null;

    /** agent_id cuya clave ya se comprobó en esta petición (la comprobación se hace una sola vez). */
    private static ?string $verifiedAgent = null;

    /**
     * agent_id del cuerpo JSON o, si no viene, de la cabecera X-AgileForge-Agent. Null si el cliente no lo declara.
     * Un agent_id no se cree por declararlo: debe venir con su clave (ver verifyAgentKey). El panel web no la necesita.
     */
    public static function agentId(): ?string
    {
        $id = self::$agentId ?? self::normalizeAgentId($_SERVER['HTTP_X_AGILEFORGE_AGENT'] ?? null);
        if ($id === null || self::$verifiedAgent === $id || self::isWebClient()) {
            return $id;
        }
        self::verifyAgentKey($id);
        self::$verifiedAgent = $id;
        return $id;
    }

    /**
     * Cómo ve un lector el agent_id de otro: el panel web y el propio agente lo ven tal cual; otro agente solo
     * ve que la historia la tiene "otro agente" (así nadie aprende identidades ajenas leyendo el tablero).
     */
    public static function visibleAgent(?string $agent): ?string
    {
        $agent = trim((string)$agent);
        if ($agent === '') {
            return null;
        }
        if (self::isWebClient() || self::agentId() === $agent) {
            return $agent;
        }
        return 'otro-agente';
    }

    /** Aplica visibleAgent a una historia completa: lock, autor del plan y agent_id de sus eventos. */
    public static function maskTaskAgents(array $task): array
    {
        if (self::isWebClient()) {
            return $task;
        }
        if (array_key_exists('locked_agent', $task)) {
            $task['locked_agent'] = self::visibleAgent($task['locked_agent']);
        }
        if (is_array($task['plan'] ?? null) && isset($task['plan']['submitted_agent'])) {
            $task['plan']['submitted_agent'] = self::visibleAgent($task['plan']['submitted_agent']);
        }
        if (is_array($task['events'] ?? null)) {
            foreach ($task['events'] as $i => $ev) {
                $p = json_decode((string)($ev['payload_json'] ?? ''), true);
                if (is_array($p) && isset($p['agent_id'])) {
                    $p['agent_id'] = self::visibleAgent((string)$p['agent_id']);
                    $task['events'][$i]['payload_json'] = json_encode($p, JSON_UNESCAPED_UNICODE);
                }
            }
        }
        return $task;
    }

    /**
     * Autentica el agent_id con su clave (TOFU): el primer uso de un agent_id registra el hash de su clave y,
     * desde entonces, solo quien tenga esa clave puede actuar como ese agente. Así otro director no puede
     * declarar el agent_id ajeno para heredar su lock, aprobar su plan o entregar su historia.
     */
    private static function verifyAgentKey(string $id): void
    {
        $key = trim((string)($_SERVER['HTTP_X_AGILEFORGE_AGENT_KEY'] ?? self::$agentKey ?? ''));
        if (strlen($key) < 16 || strlen($key) > 200) {
            self::fail("Falta la clave del agente '{$id}' (cabecera X-AgileForge-Agent-Key o agent_key, 16-200 caracteres). Sin ella el agent_id no se acepta.", 401);
        }
        $hash = hash('sha256', $key);
        $pdo = Database::getPdo();
        $ins = $pdo->prepare("INSERT OR IGNORE INTO agent_keys (agent_id, key_hash) VALUES (?, ?)");
        $ins->execute([$id, $hash]);
        if ($ins->rowCount() > 0) {
            return;
        }
        $sel = $pdo->prepare("SELECT key_hash FROM agent_keys WHERE agent_id = ?");
        $sel->execute([$id]);
        $stored = (string)$sel->fetchColumn();
        $sel->closeCursor();
        if (!hash_equals($stored, $hash)) {
            self::fail("El agent_id '{$id}' ya pertenece a otro agente (la clave no coincide). Usa tu propio AGILEFORGE_AGENT_ID.", 403);
        }
    }

    /**
     * Degrada client "web" a "api" si la petición no demuestra venir del panel, recoge el agent_id del cuerpo
     * y autentica al agente antes de que el controlador abra ninguna transacción.
     */
    public static function sanitizeClient(array $input): array
    {
        if (array_key_exists('agent_id', $input)) {
            self::$agentId = self::normalizeAgentId($input['agent_id']);
        }
        if (array_key_exists('agent_key', $input)) {
            self::$agentKey = is_string($input['agent_key']) ? $input['agent_key'] : null;
            unset($input['agent_key']);
        }
        if (isset($input['client']) && strtolower(trim((string)$input['client'])) === 'web' && !self::isWebClient()) {
            $input['client'] = 'api';
        }
        self::agentId();
        return $input;
    }

    public static function validateWorkspacePath(string $path): string
    {
        $clean = trim($path);
        if ($clean === '') {
            throw new \InvalidArgumentException('Ruta de workspace vacía.');
        }

        // Prohibir path traversal
        if (str_contains($clean, '..') || str_contains($clean, "\0")) {
            throw new \InvalidArgumentException('Intento de Path Traversal detectado en la ruta del workspace.');
        }

        $real = realpath($clean);
        if ($real === false || !is_dir($real)) {
            throw new \InvalidArgumentException("El directorio de workspace especificado no existe o no es accesible: {$clean}");
        }

        return $real;
    }

    /**
     * Exige que $resolvedDir esté dentro de alguna de las raíces permitidas (carpetas de proyectos registrados).
     * Evita que la API escriba archivos en cualquier carpeta del disco (AUD-B-08).
     *
     * @param string[] $roots
     */
    public static function assertInsideAllowedRoots(string $resolvedDir, array $roots): void
    {
        $norm = static fn(string $p): string => strtolower(rtrim(str_replace('\\', '/', $p), '/'));
        $target = $norm(realpath($resolvedDir) ?: $resolvedDir);
        foreach ($roots as $root) {
            $real = is_string($root) && trim($root) !== '' ? realpath(trim($root)) : false;
            if ($real === false) {
                continue;
            }
            $base = $norm($real);
            if ($target === $base || str_starts_with($target . '/', $base . '/')) {
                return;
            }
        }
        throw new \InvalidArgumentException('La carpeta de destino no pertenece a ningún proyecto registrado.');
    }

    /** Prohibe escribir archivos de usuario dentro de carpetas críticas del motor (data/, api/, config/, .git/). */
    public static function assertNotEngineCriticalDir(string $resolvedDir): void
    {
        $engineRoot = realpath(dirname(__DIR__)) ?: dirname(__DIR__);
        $normEngine = rtrim(str_replace('\\', '/', $engineRoot), '/');
        $normTarget = rtrim(str_replace('\\', '/', realpath($resolvedDir) ?: $resolvedDir), '/');
        $cmpEngine = PHP_OS_FAMILY === 'Windows' ? strtolower($normEngine) : $normEngine;
        $cmpTarget = PHP_OS_FAMILY === 'Windows' ? strtolower($normTarget) : $normTarget;

        foreach (['data', 'api', 'config', '.git'] as $dir) {
            $blocked = $cmpEngine . '/' . $dir;
            if ($cmpTarget === $blocked || str_starts_with($cmpTarget, $blocked . '/')) {
                throw new \InvalidArgumentException("Ruta no permitida: no se puede escribir dentro del directorio crítico '{$dir}/' del motor.");
            }
        }
    }

    public static function jsonResponse(array $data, int $code = 200, bool $pretty = true): void
    {
        http_response_code($code);
        // Contrato de errores: todo >= 400 con "error" lleva también success:false
        if ($code >= 400 && isset($data['error']) && !array_key_exists('success', $data)) {
            $data = ['success' => false] + $data;
        }
        // INVALID_UTF8_SUBSTITUTE: una respuesta de IA cortada a mitad de un carácter no debe dejar el cuerpo vacío
        $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE | ($pretty ? JSON_PRETTY_PRINT : 0));
        if ($json === false) {
            http_response_code(500);
            $json = json_encode(['success' => false, 'error' => 'No se pudo serializar la respuesta: ' . json_last_error_msg()]);
        }
        echo $json;
        exit;
    }
}
