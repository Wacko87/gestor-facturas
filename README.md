<div align="center">

# 🧾 Gestor de Facturas

**Plataforma self-hosted de gestión documental, OCR con IA, fiscalidad Verifactu y portal para asesoría.**

[![Web / Docs](https://img.shields.io/badge/GitHub%20Pages-Live-10B981?style=for-the-badge&logo=githubpages&logoColor=white)](https://wacko87.github.io/gestor-facturas/)
![Next.js](https://img.shields.io/badge/Next.js-16.4-000000?style=for-the-badge&logo=next.js)
![React](https://img.shields.io/badge/React-19.3-149ECA?style=for-the-badge&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-WAL-003B57?style=for-the-badge&logo=sqlite&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?style=for-the-badge&logo=docker&logoColor=white)

[🌐 Ver página del proyecto](https://wacko87.github.io/gestor-facturas/) · [🚀 Puesta en marcha](#-puesta-en-marcha-rápida-local) · [🔐 Seguridad](#-arquitectura-de-seguridad) · [🐳 Docker](#-despliegue-con-docker)

</div>

---

## 🧭 Arquitectura del sistema

```mermaid
flowchart LR
    subgraph Ingesta["📥 Ingesta Multicanal"]
        WEB["Subida Web<br/>(PDF / Imagen)"]
        IMAP["Correo IMAP<br/>(imapflow)"]
        TG["Bot Telegram<br/>(Webhook)"]
    end

    subgraph Core["⚙️ Next.js 16 App Router + Seguridad"]
        AUTH["Middleware + Auth<br/>(HMAC-SHA256 / PBKDF2 210k)"]
        OCR["OCR & Auditoría IA<br/>(Google Gemini + Caché SHA-256)"]
        VF["Verifactu & Fiscalidad<br/>(Semáforo Deducibilidad)"]
    end

    subgraph Data["💾 Persistencia Local"]
        DB[("SQLite (WAL)<br/>facturas.sqlite")]
        FS["Almacén Organizado<br/>storage/{Año}/{Trimestre}"]
    end

    subgraph Salida["📤 Salida y Asesoría"]
        PORTAL["Portal Asesoría<br/>(Enlace + PIN HttpOnly)"]
        EXP["Excel · ZIP · ContaSOL<br/>+ Envío SMTP"]
    end

    WEB & IMAP & TG --> AUTH --> OCR --> VF
    VF --> DB & FS
    DB & FS --> PORTAL & EXP
```

---

## ✨ Características principales

| Módulo | Capacidades |
| :--- | :--- |
| **🤖 OCR con Google Gemini** | Extracción automática de proveedor, NIF/CIF, fechas, base imponible, IVA, IRPF y desglose de líneas. Caché instantánea por hash `SHA-256` y cuota por usuario. |
| **🚦 Auditoría Fiscal y Verifactu** | Semáforo automático de deducibilidad (factura completa vs. ticket simplificado) y encadenamiento criptográfico conforme a Verifactu. |
| **📥 Ingesta Automática** | Subida web con validación real de *magic bytes*, sincronización de buzón **IMAP** y recepción de tickets desde **Telegram**. |
| **📊 Analíticas y Calendario** | Evolución de flujo de caja, comparativas interanuales (YoY), alertas de suscripciones y calendario de vencimientos. |
| **🔗 Portal para Asesoría** | Enlaces temporales por año/trimestre con caducidad, protección por **PIN** en cookie `HttpOnly` y descarga restringida al periodo autorizado. |
| **📤 Exportación Contable** | Libros en **Excel (`.xlsx`)** sanitizados contra inyección de fórmulas, paquetes **ZIP**, formato **ContaSOL** y envío directo por **SMTP**. |

---

## 🔐 Arquitectura de seguridad

- **Autenticación y contraseñas:** Hash **PBKDF2-SHA512** (`210.000` iteraciones con rehash automático), cookies `HttpOnly` + `SameSite=Lax` firmadas con `HMAC-SHA256` y revocación stateful en SQLite (`token_version`).
- **Control de abuso:** Rate limiting por IP, por usuario y por token en login, PIN del portal y OCR; campo *honeypot* anti-bots y logging estructurado de eventos de seguridad.
- **Protección de archivos y datos:** Validación de *magic bytes* (`PDF`, `JPEG`, `PNG`, `WEBP`), sandbox estricto de rutas en `storage/` y `uploads/`, consultas SQLite parametrizadas y lista blanca en ajustes.
- **Cabeceras HTTP:** `Strict-Transport-Security` (HSTS), `Content-Security-Policy`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff` y `Referrer-Policy`.

Consulta [SECURITY.md](./SECURITY.md) para más detalles.

---

## 🚀 Puesta en marcha rápida (Local)

```bash
git clone https://github.com/Wacko87/gestor-facturas.git
cd gestor-facturas
npm install
cp .env.example .env
```

Configura un `AUTH_SECRET` aleatorio de al menos 32 bytes en `.env`:

```bash
openssl rand -hex 32
```

Arranca en modo desarrollo o compila para producción:

```bash
# Desarrollo
npm run dev

# Producción
npx tsc --noEmit && npm run build && npm run start
```

> **Nota:** Si no defines `ADMIN_INITIAL_PASSWORD` en `.env`, en el primer arranque se generará automáticamente una contraseña temporal para el usuario inicial visible en la consola del servidor.

---

## 🐳 Despliegue con Docker

```bash
docker build -t gestor-facturas:latest .
docker run -d \
  --name gestor-facturas \
  -p 3000:3000 \
  -e NODE_ENV=production \
  -e AUTH_SECRET="$(openssl rand -hex 32)" \
  -e DB_PATH=/app/data/facturas.sqlite \
  -e STORAGE_PATH=/app/storage \
  -v $(pwd)/data:/app/data \
  -v $(pwd)/storage:/app/storage \
  -v $(pwd)/uploads:/app/uploads \
  --restart unless-stopped \
  gestor-facturas:latest
```

---

## 📁 Estructura del proyecto

```text
src/
├── app/
│   ├── api/            # Endpoints REST protegidos (facturas, OCR, export, portal, auth, webhook)
│   ├── analytics/      # Analíticas e informes YoY
│   ├── calendar/       # Calendario de vencimientos y trimestres
│   ├── export/         # Exportación Excel, ZIP, ContaSOL y envío por email
│   ├── invoices/       # Listado, filtros y gestión de facturas
│   ├── login/          # Acceso seguro
│   ├── portal/[token]/ # Portal externo para asesoría
│   ├── settings/       # Configuración de empresa, IA, SMTP, IMAP y Telegram
│   └── upload/         # Subida y extracción OCR asistida por IA
├── components/         # Componentes UI compartidos y modales
├── lib/                # SQLite WAL, auth, IA, colas, Verifactu, Excel y almacenamiento
└── middleware.ts       # Control de rutas, métodos HTTP y protección de sesión
```
