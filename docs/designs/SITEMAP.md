# Design Documents Sitemap

| Document | Date | Author | Status | Target Components | Description |
|---|---|---|---|---|---|
| [Consolidación Arquitectura Colas & VeriFactu](consolidacion-arquitectura-colas-verifactu.md) | 2026-11-07 | Oscar (wacko87) | Approved & Implemented (v1.3.0) | `src/lib/db.ts`, `src/lib/queue.ts`, `src/lib/verifactu.ts`, `src/app/api/jobs/`, `src/app/api/verifactu/` | Arquitectura de tareas desacopladas en background vía SQLite WAL, streaming SSE y cumplimiento normativo VeriFactu (RD 1007/2023). |
