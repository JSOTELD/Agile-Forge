<?php
/**
 * AgileForge - DoDEvidenceVerifier
 * Comprueba que los archivos declarados en la evidencia de entrega existan en el workspace
 * del proyecto o aparezcan en el diff, el status o el log reciente de Git (Barrera DoD de review_task).
 */

declare(strict_types=1);

namespace AgileForge\Services;

final class DoDEvidenceVerifier
{
    /**
     * Ruta absoluta del workspace del proyecto: la ruta configurada, relativa a la raíz de la app si no es absoluta.
     */
    public static function workspacePath(?array $project): string
    {
        $appRoot = dirname(__DIR__, 2);
        $ws = trim((string)($project['path'] ?? ''));
        $isAbsWs = $ws !== '' && (bool)preg_match('#^([A-Za-z]:[\\\\/]|[\\\\/])#', $ws);
        if (!$isAbsWs) {
            $ws = ($ws === '' || $ws === '.') ? $appRoot : $appRoot . '/' . ltrim($ws, './\\');
        }
        return $ws;
    }

    /**
     * Valida que los archivos de la evidencia de entrega existan en disco o en el historial/status de Git.
     */
    public static function verify(string $workspacePath, array $files): array
    {
        if (empty($files)) {
            return ['ok' => true];
        }

        $cleanWs = rtrim(str_replace('\\', '/', $workspacePath), '/');
        $gitDir = $cleanWs . '/.git';
        $isGit = is_dir($gitDir);

        $gitAvailable = false;
        $gitDiag = '';
        if ($isGit) {
            if (!function_exists('exec')) {
                $gitDiag = 'la función exec() está deshabilitada en PHP';
            } else {
                $testOut = [];
                $testCode = 0;
                exec('git --version 2>&1', $testOut, $testCode);
                if ($testCode !== 0) {
                    $gitDiag = 'git no está disponible en el PATH del servidor web (código ' . $testCode . ')';
                } else {
                    $gitAvailable = true;
                }
            }
        }

        $gitChangedFiles = [];
        if ($gitAvailable) {
            $cmd = 'git -C ' . escapeshellarg($cleanWs) . ' diff --name-only HEAD 2>&1';
            $out = [];
            exec($cmd, $out);
            foreach ($out as $line) {
                $trimmed = trim(str_replace('\\', '/', $line));
                if ($trimmed !== '') {
                    $gitChangedFiles[$trimmed] = true;
                }
            }

            $cmdSt = 'git -C ' . escapeshellarg($cleanWs) . ' status --porcelain 2>&1';
            $outSt = [];
            exec($cmdSt, $outSt);
            foreach ($outSt as $line) {
                $filePart = trim(substr($line, 3));
                if ($filePart !== '') {
                    $gitChangedFiles[str_replace('\\', '/', $filePart)] = true;
                }
            }

            $cmdLog = 'git -C ' . escapeshellarg($cleanWs) . ' log -n 5 --name-only --pretty=format:"" 2>&1';
            $outLog = [];
            exec($cmdLog, $outLog);
            foreach ($outLog as $line) {
                $trimmed = trim(str_replace('\\', '/', $line));
                if ($trimmed !== '') {
                    $gitChangedFiles[$trimmed] = true;
                }
            }
        }

        $realWs = realpath($cleanWs);
        $realWsNorm = $realWs !== false ? rtrim(str_replace('\\', '/', $realWs), '/') : $cleanWs;
        $realApp = realpath(dirname(__DIR__, 2));
        $realAppNorm = $realApp !== false ? rtrim(str_replace('\\', '/', $realApp), '/') : rtrim(str_replace('\\', '/', dirname(__DIR__, 2)), '/');

        $missing = [];
        foreach ($files as $file) {
            $norm = str_replace('\\', '/', trim((string)$file));
            if ($norm === '') {
                continue;
            }
            if (str_contains($norm, '..') || str_contains($norm, "\0")) {
                $missing[] = $norm;
                continue;
            }
            // Solo aceptar rutas absolutas si caen estrictamente dentro del workspace del proyecto o de la raíz de la app
            if (preg_match('#^[A-Za-z]:/#', $norm) || str_starts_with($norm, '/')) {
                if (strcasecmp(substr($norm, 0, strlen($cleanWs) + 1), $cleanWs . '/') === 0) {
                    $norm = substr($norm, strlen($cleanWs) + 1);
                } elseif (strcasecmp(substr($norm, 0, strlen($realWsNorm) + 1), $realWsNorm . '/') === 0) {
                    $norm = substr($norm, strlen($realWsNorm) + 1);
                } else {
                    $realAbs = realpath($norm);
                    if ($realAbs !== false && file_exists($realAbs)) {
                        $realAbsNorm = str_replace('\\', '/', $realAbs);
                        if (strcasecmp(substr($realAbsNorm, 0, strlen($realWsNorm) + 1), $realWsNorm . '/') === 0
                            || strcasecmp(substr($realAbsNorm, 0, strlen($realAppNorm) + 1), $realAppNorm . '/') === 0) {
                            continue;
                        }
                    }
                    $missing[] = $norm;
                    continue;
                }
            }
            $norm = ltrim(preg_replace('#^\./#', '', $norm) ?? $norm, '/');
            if ($norm === '') continue;

            $fullPath = $cleanWs . '/' . $norm;
            $existsOnDisk = file_exists($fullPath);
            if ($existsOnDisk && $realWs !== false) {
                $realFile = realpath($fullPath);
                if ($realFile !== false) {
                    $realFileNorm = str_replace('\\', '/', $realFile);
                    if (strcasecmp(substr($realFileNorm, 0, strlen($realWsNorm) + 1), $realWsNorm . '/') !== 0
                        && strcasecmp($realFileNorm, $realWsNorm) !== 0) {
                        $existsOnDisk = false;
                    }
                }
            }
            $existsInGit = isset($gitChangedFiles[$norm]);

            if (!$existsOnDisk && !$existsInGit) {
                $missing[] = $norm;
            }
        }

        if (!empty($missing)) {
            $msg = 'Los siguientes archivos de la evidencia no existen en el workspace: ' . implode(', ', array_slice($missing, 0, 5));
            if ($isGit && !$gitAvailable) {
                $msg .= ". Además, {$gitDiag}, por lo que no se pudo verificar si existían en Git.";
            } elseif ($isGit) {
                $msg .= ' ni aparecen en el diff/log de Git.';
            }
            return [
                'ok'      => false,
                'missing' => $missing,
                'message' => $msg
            ];
        }

        return ['ok' => true];
    }
}
