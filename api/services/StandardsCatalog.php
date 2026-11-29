<?php
/**
 * AgileForge - StandardsCatalog
 * Catálogo bajo demanda de normas ISO, marcos de gobierno (COBIT, ITIL, OWASP, SRE, etc.)
 * y buenas prácticas almacenadas en plugin/agileforge/standards/*.md.
 */

declare(strict_types=1);

namespace AgileForge\Services;

require_once __DIR__ . '/RoleRegistry.php';

final class StandardsCatalog
{
    public static function dir(): string
    {
        return RoleRegistry::appRoot() . '/plugin/agileforge/standards';
    }

    /** Lista compacta de estándares (sin el cuerpo completo para ahorrar tokens). */
    public static function list(?string $role = null, ?string $query = null): array
    {
        $dir = self::dir();
        if (!is_dir($dir)) {
            return [];
        }
        $files = glob($dir . '/*.md') ?: [];
        sort($files);

        $roleNorm = $role !== null ? mb_strtolower(trim($role)) : '';
        $qNorm = $query !== null ? mb_strtolower(trim($query)) : '';
        $out = [];

        foreach ($files as $file) {
            try {
                [$meta, $body] = RoleRegistry::parseFile($file);
            } catch (\Throwable $e) {
                continue;
            }
            $id = trim((string)($meta['id'] ?? pathinfo($file, PATHINFO_FILENAME)));
            $roles = array_values(array_map('strval', (array)($meta['roles'] ?? [])));
            $frameworks = array_values(array_map('strval', (array)($meta['frameworks'] ?? [])));

            if ($roleNorm !== '' && !in_array($roleNorm, array_map('mb_strtolower', $roles), true)) {
                continue;
            }
            if ($qNorm !== '') {
                $haystack = mb_strtolower($id . ' ' . (string)($meta['title'] ?? '') . ' ' . implode(' ', $frameworks) . ' ' . (string)($meta['when_to_use'] ?? '') . ' ' . $body);
                if (!str_contains($haystack, $qNorm)) {
                    continue;
                }
            }

            $out[] = [
                'id'              => $id,
                'title'           => (string)($meta['title'] ?? $id),
                'frameworks'      => $frameworks,
                'roles'           => $roles,
                'when_to_use'     => (string)($meta['when_to_use'] ?? ''),
                'when_not_to_use' => (string)($meta['when_not_to_use'] ?? ''),
            ];
        }
        return $out;
    }

    /** Obtiene el detalle completo (metadatos + guía/checklist Markdown) de un estándar por ID. */
    public static function get(string $id): ?array
    {
        $clean = trim($id);
        if ($clean === '' || !preg_match('/^[a-z0-9][a-z0-9_-]{1,63}$/', $clean)) {
            return null;
        }
        $file = self::dir() . '/' . $clean . '.md';
        if (!is_file($file)) {
            return null;
        }
        [$meta, $body] = RoleRegistry::parseFile($file);
        return [
            'id'              => (string)($meta['id'] ?? $clean),
            'title'           => (string)($meta['title'] ?? $clean),
            'frameworks'      => array_values(array_map('strval', (array)($meta['frameworks'] ?? []))),
            'roles'           => array_values(array_map('strval', (array)($meta['roles'] ?? []))),
            'when_to_use'     => (string)($meta['when_to_use'] ?? ''),
            'when_not_to_use' => (string)($meta['when_not_to_use'] ?? ''),
            'content'         => trim($body),
        ];
    }
}
