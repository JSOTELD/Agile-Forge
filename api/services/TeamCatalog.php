<?php
/**
 * AgileForge - TeamCatalog
 * Equipos de trabajo predefinidos (plugin/agileforge/teams.json). El equipo activo se elige por proyecto:
 * decide qué roles se ofrecen al asignar y convocar, no quién tiene permiso (eso son las capacidades, RFC-001).
 */

declare(strict_types=1);

namespace AgileForge\Services;

require_once __DIR__ . '/RoleRegistry.php';

class TeamCatalog
{
    private static ?array $data = null;

    public static function path(): string
    {
        return RoleRegistry::appRoot() . '/plugin/agileforge/teams.json';
    }

    /** @return array{default:string, teams:array<string, array>} sin equipos si el archivo falta o está dañado */
    private static function data(): array
    {
        if (self::$data !== null) {
            return self::$data;
        }
        $teams = [];
        $raw = is_file(self::path()) ? file_get_contents(self::path()) : false;
        $json = $raw === false ? null : json_decode($raw, true);
        if (!is_array($json) || !is_array($json['teams'] ?? null)) {
            error_log('AgileForge TeamCatalog: no se pudo leer ' . self::path() . '; se ofrecen todos los roles.');
            return self::$data = ['default' => '', 'teams' => []];
        }
        foreach ($json['teams'] as $team) {
            $id = (string)($team['id'] ?? '');
            $roles = is_array($team['roles'] ?? null) ? array_values(array_unique(array_map('strval', $team['roles']))) : [];
            if (!preg_match(RoleRegistry::ID_PATTERN, $id) || !$roles) {
                error_log("AgileForge TeamCatalog: equipo ignorado por id o roles no válidos: «{$id}».");
                continue;
            }
            $name = (string)($team['name'] ?? $id);
            $description = (string)($team['description'] ?? '');
            $teams[$id] = [
                'id'             => $id,
                'name'           => $name,
                'name_en'        => (string)($team['name_en'] ?? $name),
                'avatar'         => (string)($team['avatar'] ?? '👥'),
                'description'    => $description,
                'description_en' => (string)($team['description_en'] ?? $description),
                'roles'          => $roles,
            ];
        }
        $default = (string)($json['default'] ?? '');
        return self::$data = ['default' => isset($teams[$default]) ? $default : (string)(array_key_first($teams) ?? ''), 'teams' => $teams];
    }

    /** @return list<array> */
    public static function all(): array
    {
        return array_values(self::data()['teams']);
    }

    public static function exists(string $id): bool
    {
        return isset(self::data()['teams'][$id]);
    }

    public static function defaultId(): string
    {
        return self::data()['default'];
    }

    /**
     * Roles disponibles con ese equipo: los suyos y los propios del proyecto o creados a mano, que no son de ningún pack.
     *
     * @param list<string> $roleIds
     * @return list<string>
     */
    public static function members(string $teamId, array $roleIds, RoleRegistry $registry): array
    {
        $team = self::data()['teams'][$teamId] ?? null;
        if ($team === null) {
            return array_values($roleIds);
        }
        return array_values(array_filter($roleIds, static fn($id) => in_array($id, $team['roles'], true)
            || !in_array($registry->get((string)$id)['source'] ?? 'db', RoleRegistry::PACKS, true)));
    }
}
