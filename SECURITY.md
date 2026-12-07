# Política de Seguridad

## Controles implementados

- **Sesiones y contraseñas:** PBKDF2-SHA512 (`210.000` iteraciones), cookies `HttpOnly` firmadas con `HMAC-SHA256`, `AUTH_SECRET` obligatorio en producción (`>= 32` bytes) y revocación inmediata mediante `token_version`.
- **Protección de endpoints:** Validación stateful en servidor (`requireApiAuth` / `requireAdminAuth`) y lista blanca de claves en configuración.
- **Archivos y exportaciones:** Verificación de *magic bytes*, sandbox de rutas (`storage/` y `uploads/`), bloqueo de archivos no vinculados en portal y sanitización contra inyección de fórmulas en Excel.
- **Mitigación de abuso:** Rate limiting por IP, usuario y token en login, PIN del portal y OCR, más registro estructurado de eventos de seguridad.

## Reportar una vulnerabilidad

Si detectas un problema de seguridad, abre un aviso privado o contacta directamente con el mantenedor del repositorio evitando publicar detalles explotables en issues públicos.
