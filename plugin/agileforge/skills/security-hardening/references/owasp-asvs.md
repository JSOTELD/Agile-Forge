# OWASP Top 10:2025 y ASVS 5.0 aplicados a AgileForge

Referencia de apoyo para `security-hardening`. Se citan nombres de categorías y capítulos; los textos de OWASP (CC BY-SA 4.0) no se reproducen.

## Correspondencia 2021 frente a 2025

| 2025 | 2021 |
|---|---|
| A01 Broken Access Control (absorbe SSRF) | A01 Broken Access Control + A10 SSRF |
| A02 Security Misconfiguration | A05 |
| A03 Software Supply Chain Failures | A06 Vulnerable and Outdated Components (ampliado) |
| A04 Cryptographic Failures | A02 |
| A05 Injection | A03 |
| A06 Insecure Design | A04 |
| A07 Authentication Failures | A07 Identification and Authentication Failures |
| A08 Software or Data Integrity Failures | A08 |
| A09 Security Logging and Alerting Failures | A09 Security Logging and Monitoring Failures |
| A10 Mishandling of Exceptional Conditions | nueva |

## Capítulos ASVS 5.0 relevantes

| Capítulo | Dónde aplica en AgileForge |
|---|---|
| V1 Encoding and Sanitization | Salida HTML del panel, JSON de la API |
| V2 Validation and Business Logic | Validación de cuerpos en controladores |
| V3 Web Frontend Security | CSP, cookies, cabeceras del panel |
| V4 API and Web Service | Rutas de `api/`, herramientas MCP |
| V5 File Handling | Adjuntos, importación de PRD |
| V6 Authentication | Tokens de escritura y de vista |
| V7 Session Management | Sesión del panel |
| V8 Authorization | Permisos por proyecto y rol |
| V11 Cryptography | Generación y comparación de tokens |
| V13 Configuration | `.env`, `display_errors`, dependencias |
| V14 Data Protection | Datos de proyectos, copias de la BD |
| V16 Security Logging and Error Handling | Logs sin secretos, errores genéricos |

Nivel objetivo: L1 en todo; L2 en V4, V6, V7 y V8.

## Patrones PHP

```php
// Token: generar y comparar
$token = bin2hex(random_bytes(32));
if (!hash_equals($expected, $provided)) { /* 401 */ }

// Contraseña
$hash = password_hash($plain, PASSWORD_ARGON2ID); // o PASSWORD_DEFAULT si no hay argon2
if (password_verify($plain, $hash) && password_needs_rehash($hash, PASSWORD_ARGON2ID)) { /* re-hash */ }

// Ruta segura
$base = realpath(__DIR__ . '/../uploads');
$full = realpath($base . '/' . $name);
if ($full === false || !str_starts_with($full, $base . DIRECTORY_SEPARATOR)) { /* 400 */ }
```

## Validación SSRF (resumen)

1. `parse_url`; esquema permitido `https`.
2. `dns_get_record($host, DNS_A | DNS_AAAA)`; rechaza si **alguna** IP cae en rango privado, bucle local, link-local o reservado (`filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_GLOBAL_RANGE)`, PHP 8.2+; en versiones previas `FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE`). Limita cURL con `CURLOPT_PROTOCOLS` a HTTP/HTTPS.
3. Conecta a la IP validada (cURL `CURLOPT_RESOLVE`) para evitar el rebinding de DNS.
4. `CURLOPT_FOLLOWLOCATION` desactivado y `CURLOPT_TIMEOUT` corto.
