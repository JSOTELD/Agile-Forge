<?php
/**
 * AgileForge - REST API Router (Punto de Entrada para Servidor MCP & Clientes Externos)
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/Database.php';
require_once __DIR__ . '/Repository.php';
require_once __DIR__ . '/controllers/TaskController.php';
require_once __DIR__ . '/controllers/MeetingController.php';
require_once __DIR__ . '/controllers/RoleController.php';
require_once __DIR__ . '/controllers/SkillController.php';
require_once __DIR__ . '/controllers/SettingController.php';
require_once __DIR__ . '/controllers/ChatController.php';
require_once __DIR__ . '/controllers/DecisionController.php';
require_once __DIR__ . '/controllers/SprintController.php';
require_once __DIR__ . '/controllers/MemoryController.php';

use AgileForge\Bootstrap;
use AgileForge\Database;
use AgileForge\Repository;
use AgileForge\Controllers\TaskController;
use AgileForge\Controllers\MeetingController;
use AgileForge\Controllers\RoleController;
use AgileForge\Controllers\SkillController;
use AgileForge\Controllers\SettingController;
use AgileForge\Controllers\ChatController;
use AgileForge\Controllers\DecisionController;
use AgileForge\Controllers\SprintController;
use AgileForge\Controllers\MemoryController;

Bootstrap::init();
// Este endpoint acepta el token de vista (solo GET); api/tasks.php no (ADR-004)
$authKind = Bootstrap::requireAuth(true);

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$uri = rawurldecode((string)parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH));

// Normalizar la ruta: la base se deriva de SCRIPT_NAME (…/api/index.php), así funciona en /, en /Open-to-code/
// o en cualquier subcarpeta, con y sin "index.php/" en la URL.
$base = rtrim(str_replace('\\', '/', dirname((string)($_SERVER['SCRIPT_NAME'] ?? '/api/index.php'))), '/');
if ($base !== '' && ($uri === $base || str_starts_with($uri, $base . '/'))) {
    $uri = substr($uri, strlen($base));
}
$path = trim($uri, '/');
$path = preg_replace('#^index\.php(/|$)#', '', $path);
$segments = $path !== '' ? explode('/', $path) : [];

// Token de vista: solo la lista blanca de rutas GET (H2); se comprueba antes de tocar la base de datos
if ($authKind === 'view') {
    Bootstrap::requireViewRoute($segments);
}

Database::init();

$taskCtrl = new TaskController();
$meetingCtrl = new MeetingController();
$roleCtrl = new RoleController();
$skillCtrl = new SkillController();
$settingCtrl = new SettingController();
$chatCtrl = new ChatController();
$decisionCtrl = new DecisionController();
$sprintCtrl = new SprintController();
$memoryCtrl = new MemoryController();
$repo = new Repository();

// Rutas de la API REST
$res = $segments[0] ?? '';

if ($res === 'state' && $method === 'GET') {
    Bootstrap::jsonResponse($repo->getFullState());
}

// Resumen ligero y saneado para vistas de solo lectura (sin claves, rutas ni settings)
if ($res === 'overview' && $method === 'GET') {
    try {
        Bootstrap::jsonResponse($repo->getOverview(isset($_GET['project']) && $_GET['project'] !== '' ? (string)$_GET['project'] : null), 200, false);
    } catch (\InvalidArgumentException $e) {
        Bootstrap::fail($e->getMessage(), 404);
    }
}

if ($res === 'events' && $method === 'GET') {
    $limit = isset($_GET['limit']) && is_numeric($_GET['limit']) ? max(1, min(100, (int)$_GET['limit'])) : 30;
    try {
        $events = $repo->getEvents($limit, isset($_GET['project']) && $_GET['project'] !== '' ? (string)$_GET['project'] : null);
    } catch (\InvalidArgumentException $e) {
        Bootstrap::fail($e->getMessage(), 404);
    }
    Bootstrap::jsonResponse(['success' => true, 'count' => count($events), 'events' => $events], 200, false);
}

if ($res === 'sprint') {
    if (($segments[1] ?? '') === 'status' && $method === 'GET') {
        $sprintCtrl->getStatus();
    }
    if (($segments[1] ?? '') === 'start' && $method === 'POST') {
        $sprintCtrl->start(Bootstrap::requireJsonBody());
    }
    if (($segments[1] ?? '') === 'budget' && $method === 'POST') {
        $input = Bootstrap::requireJsonBody();
        $taskCtrl->setSprintBudget($input, (string)($input['client'] ?? 'mcp'));
    }
}

if ($res === 'graph') {
    if (($segments[1] ?? '') === 'health' && $method === 'GET') {
        $settingCtrl->graphHealth();
    }
    if (($segments[1] ?? '') === 'sync' && $method === 'POST') {
        $settingCtrl->syncBitacora(Bootstrap::requireJsonBody());
    }
}

if ($res === 'search' && $method === 'GET') {
    $q = trim((string)($_GET['q'] ?? ''));
    if (mb_strlen($q) < 2) {
        Bootstrap::fail('El parámetro q es obligatorio y debe tener al menos 2 caracteres.', 422);
    }
    $scope = trim((string)($_GET['scope'] ?? 'all'));
    if (!in_array($scope, ['all', 'tasks', 'memories', 'decisions', 'meetings'], true)) {
        Bootstrap::fail("scope inválido: '{$scope}'. Valores: all, tasks, memories, decisions, meetings.", 422);
    }
    $project = isset($_GET['project']) && $_GET['project'] !== '' ? (string)$_GET['project'] : null;
    $limit = isset($_GET['limit']) && is_numeric($_GET['limit']) ? max(1, min(50, (int)$_GET['limit'])) : 15;
    try {
        Bootstrap::jsonResponse(['success' => true] + $repo->searchBoard($q, $scope, $project, $limit), 200, false);
    } catch (\InvalidArgumentException $e) {
        Bootstrap::fail($e->getMessage(), 404);
    }
}

if ($res === 'leases' && $method === 'GET') {
    $taskCtrl->listLeases($_GET);
}
if ($res === 'leases' && ($segments[1] ?? '') === 'check' && $method === 'POST') {
    $taskCtrl->checkLeases(Bootstrap::requireJsonBody());
}
if ($res === 'spans' && $method === 'POST') {
    $taskCtrl->recordSpans(Bootstrap::requireJsonBody());
}
if ($res === 'review-queue' && $method === 'GET') {
    $taskCtrl->reviewQueue($_GET);
}
if ($res === 'stream' && $method === 'GET') {
    $taskCtrl->stream($_GET);
}
if ($res === 'export' && ($segments[1] ?? '') === 'agents' && $method === 'GET') {
    $taskCtrl->exportAgents($_GET);
}

if ($res === 'standards' && $method === 'GET') {
    require_once __DIR__ . '/services/StandardsCatalog.php';
    $stdId = $segments[1] ?? null;
    if ($stdId === null) {
        $role = isset($_GET['role']) && $_GET['role'] !== '' ? (string)$_GET['role'] : null;
        $q = isset($_GET['q']) && $_GET['q'] !== '' ? (string)$_GET['q'] : null;
        $list = \AgileForge\Services\StandardsCatalog::list($role, $q);
        Bootstrap::jsonResponse(['success' => true, 'count' => count($list), 'standards' => $list], 200, false);
    } else {
        $std = \AgileForge\Services\StandardsCatalog::get($stdId);
        if (!$std) {
            Bootstrap::fail("Estándar '{$stdId}' no encontrado", 404);
        }
        Bootstrap::jsonResponse(['success' => true, 'standard' => $std], 200, false);
    }
}

if ($res === 'usage' && $method === 'POST') {
    $taskCtrl->reportUsage(Bootstrap::requireJsonBody());
}

if ($res === 'tasks') {
    $taskId = $segments[1] ?? null;
    $subAction = $segments[2] ?? null;

    if ($taskId === null) {
        if ($method === 'GET') {
            $taskCtrl->list($_GET);
        } elseif ($method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $taskCtrl->create($input);
        }
    } elseif ($taskId === 'next' && $subAction === null && $method === 'GET') {
        $taskCtrl->next($_GET);
    } elseif ($taskId === 'next' && $subAction === 'claim' && $method === 'POST') {
        $input = Bootstrap::requireJsonBody();
        $taskCtrl->claimNext($input, (string)($input['client'] ?? 'mcp'));
    } elseif ($taskId === 'batch' && $subAction === null && $method === 'POST') {
        $taskCtrl->batchCreate(Bootstrap::requireJsonBody());
    } else {
        if ($subAction === null) {
            if ($method === 'GET') {
                $taskCtrl->show($taskId);
            }
        } elseif ($subAction === 'claim' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $taskCtrl->claim($taskId, (string)($input['role_key'] ?? $input['role'] ?? ''), (string)($input['client'] ?? 'mcp'));
        } elseif ($subAction === 'heartbeat' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $taskCtrl->heartbeat($taskId, (string)($input['role_key'] ?? $input['role'] ?? ''), (string)($input['client'] ?? 'mcp'));
        } elseif ($subAction === 'handoff' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $taskCtrl->handoff($taskId, $input, (string)($input['client'] ?? 'mcp'));
        } elseif ($subAction === 'plan' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            if (($segments[3] ?? '') === 'approve') {
                $taskCtrl->approvePlan($taskId, $input, (string)($input['client'] ?? 'mcp'));
            } else {
                $taskCtrl->submitPlan($taskId, $input, (string)($input['client'] ?? 'mcp'));
            }
        } elseif ($subAction === 'budget' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $taskCtrl->setBudget($taskId, $input, (string)($input['client'] ?? 'mcp'));
        } elseif ($subAction === 'spec' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $taskCtrl->setSpec($taskId, $input, (string)($input['client'] ?? 'mcp'));
        } elseif ($subAction === 'spec-task' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $taskCtrl->setSpecTaskDone($taskId, $input, (string)($input['client'] ?? 'mcp'));
        } elseif ($subAction === 'trace' && $method === 'GET') {
            $taskCtrl->trace($taskId);
        } elseif ($subAction === 'git' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $taskCtrl->linkGit($taskId, $input, (string)($input['client'] ?? 'mcp'));
        } elseif ($subAction === 'leases') {
            if ($method === 'POST' && ($segments[3] ?? '') === 'release') {
                $input = Bootstrap::requireJsonBody();
                $taskCtrl->releaseLeases($taskId, $input, (string)($input['client'] ?? 'mcp'));
            } elseif ($method === 'POST') {
                $input = Bootstrap::requireJsonBody();
                $taskCtrl->reserveLeases($taskId, $input, (string)($input['client'] ?? 'mcp'));
            } elseif ($method === 'DELETE') {
                $raw = file_get_contents('php://input');
                $input = Bootstrap::sanitizeClient($raw ? (json_decode($raw, true) ?: []) : []);
                $taskCtrl->releaseLeases($taskId, $input, (string)($input['client'] ?? 'mcp'));
            }
        } elseif ($subAction === 'status' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $taskCtrl->updateStatus(
                $taskId,
                (string)($input['status'] ?? ''),
                isset($input['note']) ? (string)$input['note'] : null,
                isset($input['role']) ? (string)$input['role'] : (isset($input['role_key']) ? (string)$input['role_key'] : null),
                (string)($input['client'] ?? 'api')
            );
        } elseif ($subAction === 'submit-review' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $taskCtrl->submitForReview(
                $taskId,
                (array)($input['evidence'] ?? []),
                (string)($input['role_key'] ?? $input['role'] ?? 'developer'),
                (string)($input['client'] ?? 'mcp')
            );
        } elseif ($subAction === 'review' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $taskCtrl->review(
                $taskId,
                (string)($input['decision'] ?? ''),
                (array)($input['checklist'] ?? []),
                (string)($input['reviewer_role'] ?? $input['reviewer'] ?? ''),
                is_array($input['verification'] ?? null) ? $input['verification'] : null,
                is_string($input['client'] ?? null) && $input['client'] !== '' ? $input['client'] : 'mcp'
            );
        } elseif ($subAction === 'comments' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $taskCtrl->addComment($taskId, $input);
        }
    }
}

if ($res === 'meetings') {
    $meetId = $segments[1] ?? null;
    $subAction = $segments[2] ?? null;

    if ($meetId === null) {
        if ($method === 'GET') {
            $meetingCtrl->list($_GET);
        } elseif ($method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $meetingCtrl->start($input);
        }
    } else {
        if ($subAction === null && $method === 'GET') {
            $meetingCtrl->show($meetId);
        } elseif ($subAction === 'turns' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $meetingCtrl->addTurn($meetId, $input);
        } elseif ($subAction === 'close' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $meetingCtrl->close($meetId, $input);
        } elseif ($subAction === 'convert-to-tasks' && $method === 'POST') {
            $meetingCtrl->convertToTasks($meetId);
        } elseif ($subAction === 'save' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $meetingCtrl->saveToWorkspace($meetId, isset($input['workspace']) ? (string)$input['workspace'] : null);
        }
    }
}

if ($res === 'roles') {
    $roleId = $segments[1] ?? null;
    $subAction = $segments[2] ?? null;

    if ($roleId === null && $method === 'GET') {
        $roleCtrl->list();
    } elseif ($roleId !== null) {
        if ($subAction === 'brief' && $method === 'GET') {
            $roleCtrl->getBrief($roleId);
        } elseif ($subAction === null && $method === 'GET') {
            $roleCtrl->show($roleId);
        } elseif ($subAction === 'skills' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $roleCtrl->updateSkills($roleId, (array)($input['skills'] ?? []));
        }
    }
}

if ($res === 'skills') {
    if ($method === 'GET') {
        $skillCtrl->list();
    } elseif ($method === 'POST') {
        $input = Bootstrap::requireJsonBody();
        $skillCtrl->create($input);
    }
}

if ($res === 'decisions') {
    if ($method === 'GET') {
        $decisionCtrl->list($_GET);
    } elseif ($method === 'POST') {
        $input = Bootstrap::requireJsonBody();
        $decisionCtrl->record($input);
    }
}

if ($res === 'memories') {
    $memId = $segments[1] ?? null;
    $subAction = $segments[2] ?? null;

    if ($memId === null) {
        if ($method === 'GET') {
            $memoryCtrl->list($_GET);
        } elseif ($method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $memoryCtrl->save($input);
        }
    } else {
        if ($subAction === null) {
            if ($method === 'GET') {
                $memoryCtrl->show($memId);
            } elseif ($method === 'DELETE') {
                $memoryCtrl->delete($memId);
            }
        } elseif ($subAction === 'toggle' && $method === 'POST') {
            $input = Bootstrap::requireJsonBody();
            $memoryCtrl->toggle($memId, $input);
        } elseif ($subAction === 'delete' && $method === 'POST') {
            $memoryCtrl->delete($memId);
        }
    }
}

// Si ninguna ruta coincide
Bootstrap::jsonResponse([
    'error'     => 'Ruta no encontrada',
    'path'      => $path,
    'endpoints' => [
        'GET  /api/state',
        'GET  /api/overview[?project=<id>]',
        'POST /api/sprint/start',
        'GET  /api/events?limit=N',
        'GET  /api/sprint/status',
        'GET  /api/tasks[?compact=1]',
        'GET  /api/tasks/{id}',
        'POST /api/tasks/{id}/claim',
        'POST /api/tasks/next/claim',
        'POST /api/tasks/{id}/status',
        'POST /api/tasks/{id}/submit-review',
        'POST /api/tasks/{id}/review',
        'GET  /api/meetings[?limit=N&compact=1]',
        'GET  /api/meetings/{id}',
        'POST /api/meetings/{id}/turns',
        'POST /api/meetings/{id}/close',
        'GET  /api/roles',
        'GET  /api/roles/{id}/brief',
        'GET  /api/skills',
        'GET  /api/decisions[?limit=N]',
        'POST /api/decisions',
        'GET  /api/memories[?project=<id>&role=<id>&type=<type>]',
        'GET  /api/memories/{id}',
        'POST /api/memories',
        'DELETE /api/memories/{id}',
        'GET  /api/graph/health',
        'POST /api/graph/sync'
    ]
], 404);
