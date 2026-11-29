---
id: sec-iso27001-owasp-ssdf
title: "Seguridad de la Información y Desarrollo Seguro (ISO/IEC 27001 · OWASP ASVS · NIST SSDF)"
frameworks: [ISO/IEC 27001, ISO/IEC 27002, OWASP ASVS, OWASP API Top 10, NIST SSDF SP 800-218]
roles: [qa_security_guard, backend_architect, devops_release]
when_to_use: "Al tocar autenticación, autorización, endpoints API, manejo de archivos, secretos, SQL, sesiones o auditorías QA."
when_not_to_use: "No requiere auditoría profunda en cambios puramente editoriales o documentación sin código."
---

# Seguridad de la Información y Desarrollo Seguro

## Controles clave
1. **Control de acceso (ISO 27001 A.8 · OWASP ASVS V4):** principio de mínimo privilegio; validar autorización en el servidor en **cada** operación y verificar pertenencia al recurso/proyecto (anti-IDOR/BOLA).
2. **Validación y saneamiento (OWASP ASVS V5):** validar tipo, longitud y formato en frontera; usar exclusivamente consultas parametrizadas (cero concatenación SQL); neutralizar XSS/path traversal (`..`, null bytes).
3. **Secretos y criptografía (ISO 27002 · NIST SSDF):** jamás versionar tokens/claves; comparar secretos en tiempo constante (`hash_equals`); nunca imprimir credenciales en logs ni respuestas de error.
4. **Superficie mínima y auditoría:** limitar cabeceras/orígenes (Host/Origin/CSRF), aplicar rate limiting cuando corresponda y registrar eventos críticos con actor y timestamp.

## Antipatrones a rechazar
- Confiar en flags enviados por el cliente (`client=web`, `is_admin=true`) sin validación de token/sesión.
- Devolver stack traces, rutas internas o mensajes de BD crudos en respuestas 500.
- Pasar tokens en query strings (`?token=...`) que terminan en logs e historiales.

## Checklist de verificación de seguridad (QA / Backend)
- [ ] Autenticación y autorización verificadas con caso negativo (401/403/409).
- [ ] Entradas malformadas, nulas o sobredimensionadas devuelven 422 sin warnings ni 500.
- [ ] Sin secretos, tokens ni credenciales expuestos en código, diff, logs o salidas de CLI.
- [ ] Consultas SQL 100% parametrizadas y rutas de archivo restringidas al workspace permitido.
