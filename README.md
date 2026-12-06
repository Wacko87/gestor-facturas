<div align="center">

# 🧾 Gestor de Facturas

**Plataforma full-stack de gestión documental, contabilidad fiscal y automatización con IA para autónomos y pymes.**

![Next.js](https://img.shields.io/badge/Next.js-16.4-black?style=for-the-badge&logo=next.js)
![React](https://img.shields.io/badge/React-19.3-149ECA?style=for-the-badge&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-WAL-003B57?style=for-the-badge&logo=sqlite&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?style=for-the-badge&logo=docker&logoColor=white)

</div>

---

## ✨ Características principales

- **🤖 OCR y Auditoría Fiscal con IA (Google Gemini):** Extracción automática de emisor, NIF/CIF, fechas, base imponible, IVA, IRPF y desglose de líneas desde PDFs o imágenes, con caché por hash SHA-256 para evitar reprocesamientos.
- **🚦 Semáforo de Deducibilidad y Verifactu:** Evaluación automática de deducibilidad fiscal (factura completa vs. ticket simplificado) y soporte de trazabilidad/encadenamiento Verifactu.
- **📥 Ingesta Multicanal:**
  - Subida directa desde la interfaz web con validación real de *magic bytes* (`PDF`, `JPG`, `PNG`, `WEBP`).
  - Sincronización automática de bandeja de entrada por **IMAP**.
  - **Bot de Telegram** vía webhook para enviar tickets o facturas desde el móvil.
- **📊 Dashboard, Analíticas y Calendario Fiscal:** Evolución de flujo de caja, comparativas interanuales (YoY), control de vencimientos y estado de pagos.
- **🔗 Portal Seguro para Asesoría:** Generación de enlaces temporales por año/trimestre con protección opcional por **PIN**, expiración automática, contador de visitas y descarga restringida al periodo autorizado.
- **📤 Exportación Contable:** Generación de informes en **Excel (`.xlsx`)**, paquetes **ZIP**, exportación compatible con **ContaSOL** y envío directo por correo **SMTP**.

---

## 🛠️ Stack tecnológico

| Capa | Tecnología |
| :--- | :--- |
| **Framework** | Next.js 16 (App Router + Turbopack) |
| **Frontend** | React 19, Tailwind CSS, Lucide Icons |
| **Base de datos** | SQLite (`better-sqlite3` en modo WAL) |
| **Inteligencia Artificial** | `@google/genai` (Gemini) |
| **Correo y mensajería** | `imapflow`, `mailparser`, `nodemailer`, Telegram Bot API |
| **Exportación** | `xlsx`, `archiver` |
| **Validación** | Zod |

---

## 🔐 Seguridad integrada

- **Sesiones firmadas con HMAC-SHA256** (`Web Crypto API`) en cookies `HttpOnly` y `SameSite=Lax`.
- **Revocación instantánea de sesiones** mediante `token_version` en SQLite (`verifyApiAuth` / `requireAdminAuth`).
- **Protección contra fuerza bruta** (*rate limiting*) en login y validación de PIN del portal de asesoría, además de campo *honeypot* anti-bots.
- **Aislamiento de archivos** en `/api/files/` con prevención de *path traversal*, validación de extensión y comprobación de pertenencia al periodo autorizado.
- **Cabeceras de seguridad HTTP:** `Content-Security-Policy`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff` y `Referrer-Policy`.

---

## 🚀 Puesta en marcha rápida (Local)

### 1. Requisitos previos
- Node.js 22+
- npm

### 2. Instalación y configuración
```bash
git clone https://github.com/Wacko87/gestor-facturas.git
cd gestor-facturas
npm install
cp .env.example .env
```

Edita `.env` y define al menos un `AUTH_SECRET` seguro (mínimo 32 bytes):
```bash
openssl rand -hex 32
```

### 3. Arrancar en desarrollo
```bash
npm run dev
```
La aplicación estará disponible en `http://localhost:3000`. Si no defines `ADMIN_INITIAL_PASSWORD`, en el primer arranque se generará una contraseña temporal para el usuario inicial que se mostrará en la consola del servidor.

### 4. Compilación para producción
```bash
npx tsc --noEmit
npm run build
npm run start
```

---

## 🐳 Despliegue con Docker

```bash
docker build -t gestor-facturas:latest .
docker run -d \
  --name gestor-facturas \
  -p 3000:3000 \
  -e NODE_ENV=production \
  -e AUTH_SECRET="tu_clave_aleatoria_de_32_bytes" \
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
│   ├── api/            # Endpoints REST (facturas, OCR, exportación, portal, auth, webhook)
│   ├── analytics/      # Analíticas e informes YoY
│   ├── calendar/       # Calendario de vencimientos y trimestres
│   ├── export/         # Exportación Excel, ZIP, ContaSOL y envío por email
│   ├── invoices/       # Listado, filtros y gestión de facturas
│   ├── login/          # Acceso seguro
│   ├── portal/[token]/ # Portal externo para asesoría
│   ├── settings/       # Configuración de empresa, IA, SMTP, IMAP y Telegram
│   └── upload/         # Subida y extracción OCR asistida por IA
├── components/         # Componentes UI compartidos y modales
├── lib/                # Base de datos SQLite, auth, IA, colas, Verifactu y almacenamiento
└── middleware.ts       # Control de rutas, métodos HTTP y protección de sesión
```
