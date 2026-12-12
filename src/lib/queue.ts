import { getDb } from './db';
import { syncInvoicesFromImap } from './imap';
import { ingestInvoice } from './ingestion';
import { BackgroundJob, BackgroundJobType, BackgroundJobStatus } from './types';
import crypto from 'crypto';
import EventEmitter from 'events';

// Global Event Emitter para suscripciones de streaming SSE
class JobEventEmitter extends EventEmitter {}
export const jobEvents = new JobEventEmitter();
jobEvents.setMaxListeners(100);

export function generateJobId(): string {
  return `job_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Encola una nueva tarea en segundo plano dentro de SQLite.
 */
export function createJob(params: {
  tipo: BackgroundJobType;
  payload: any;
  prioridad?: number;
  totalSteps?: number;
  initialStep?: string;
}): BackgroundJob {
  const db = getDb();
  const id = generateJobId();
  const payloadJson = JSON.stringify(params.payload || {});
  const total = params.totalSteps || 0;
  const step = params.initialStep || 'En cola de espera...';
  const prioridad = params.prioridad || 0;

  db.prepare(`
    INSERT INTO background_jobs (
      id, tipo, estado, prioridad, payload_json, progreso_actual, progreso_total, paso_actual
    ) VALUES (?, ?, 'pending', ?, ?, 0, ?, ?)
  `).run(id, params.tipo, prioridad, payloadJson, total, step);

  const job = getJobById(id)!;
  jobEvents.emit(`job:${id}`, { type: 'created', job });
  jobEvents.emit('job:new', job);

  return job;
}

/**
 * Obtiene el estado actual de una tarea por su ID.
 */
export function getJobById(id: string): BackgroundJob | undefined {
  const db = getDb();
  return db.prepare('SELECT * FROM background_jobs WHERE id = ?').get(id) as BackgroundJob | undefined;
}

/**
 * Lista las tareas recientes ordenadas por fecha de creación.
 */
export function listRecentJobs(limit: number = 20): BackgroundJob[] {
  const db = getDb();
  return db.prepare(`
    SELECT * FROM background_jobs 
    ORDER BY creado_en DESC 
    LIMIT ?
  `).all(limit) as BackgroundJob[];
}

/**
 * Reclama atómicamente la siguiente tarea pendiente con mayor prioridad.
 * Concurrencia segura: previene que dos hilos o llamadas procesen la misma tarea.
 */
export function claimNextJob(): BackgroundJob | null {
  const db = getDb();
  const job = db.prepare(`
    UPDATE background_jobs
    SET estado = 'processing',
        iniciado_en = datetime('now', 'localtime'),
        intentos = intentos + 1
    WHERE id = (
      SELECT id FROM background_jobs
      WHERE estado = 'pending'
      ORDER BY prioridad DESC, creado_en ASC
      LIMIT 1
    )
    RETURNING *;
  `).get() as BackgroundJob | undefined;

  if (job) {
    jobEvents.emit(`job:${job.id}`, { type: 'started', job });
    return job;
  }
  return null;
}

/**
 * Actualiza el progreso de una tarea activa y emite evento reactivo a los clientes conectados.
 */
export function updateJobProgress(id: string, current: number, total: number, stepText?: string): void {
  const db = getDb();
  db.prepare(`
    UPDATE background_jobs
    SET progreso_actual = ?,
        progreso_total = ?,
        paso_actual = COALESCE(?, paso_actual)
    WHERE id = ?
  `).run(current, total, stepText || null, id);

  const job = getJobById(id);
  if (job) {
    jobEvents.emit(`job:${id}`, { type: 'progress', job });
  }
}

/**
 * Marca una tarea como completada satisfactoriamente con su resultado estructurado.
 */
export function completeJob(id: string, result: any): void {
  const db = getDb();
  const resultJson = JSON.stringify(result || {});
  db.prepare(`
    UPDATE background_jobs
    SET estado = 'completed',
        progreso_actual = progreso_total,
        paso_actual = 'Completado con éxito',
        resultado_json = ?,
        finalizado_en = datetime('now', 'localtime')
    WHERE id = ?
  `).run(resultJson, id);

  const job = getJobById(id);
  if (job) {
    jobEvents.emit(`job:${id}`, { type: 'completed', job });
  }
}

/**
 * Marca una tarea como fallida registrando el mensaje de error para auditoría.
 */
export function failJob(id: string, error: string | Error): void {
  const db = getDb();
  const errorMessage = error instanceof Error ? error.message : String(error);
  db.prepare(`
    UPDATE background_jobs
    SET estado = 'failed',
        paso_actual = 'Fallo durante el procesamiento',
        error_mensaje = ?,
        finalizado_en = datetime('now', 'localtime')
    WHERE id = ?
  `).run(errorMessage, id);

  const job = getJobById(id);
  if (job) {
    jobEvents.emit(`job:${id}`, { type: 'failed', job });
  }
}

/**
 * Hook de recuperación: Localiza tareas en estado 'processing' que hayan quedado huérfanas
 * por caída o reinicio del contenedor y las devuelve a 'pending'.
 * Si forceAllOnBoot = true, recupera inmediatamente todas las tareas huérfanas sin requerir 10 min.
 */
export function recoverStalledJobs(forceAllOnBoot: boolean = false): number {
  const db = getDb();
  const condition = forceAllOnBoot
    ? "WHERE estado = 'processing'"
    : "WHERE estado = 'processing' AND (strftime('%s', datetime('now', 'localtime')) - strftime('%s', iniciado_en)) > 600";

  const result = db.prepare(`
    UPDATE background_jobs
    SET estado = 'pending',
        error_mensaje = 'Reanudado automáticamente tras reinicio del servidor'
    ${condition}
  `).run();

  if (result.changes > 0) {
    console.log(`[Queue] Recuperadas ${result.changes} tarea(s) huérfana(s) tras reinicio.`);
  }
  return result.changes;
}

/**
 * Ejecuta una tarea encolada. Vive en este módulo (no en la capa HTTP) para que
 * el worker sea reutilizable y comparta el pipeline de ingesta con IMAP/Telegram.
 */
export async function executeWorkerJob(jobId: string): Promise<void> {
  const job = getJobById(jobId);
  if (!job || job.estado !== 'pending') return;

  const claimed = claimNextJob();
  if (!claimed || claimed.id !== jobId) return;

  try {
    const payload = JSON.parse(claimed.payload_json || '{}');

    if (claimed.tipo === 'imap_sync') {
      updateJobProgress(jobId, 1, 3, 'Conectando al servidor de correo IMAP...');
      const result = await syncInvoicesFromImap(payload);
      completeJob(jobId, result);
    } else if (claimed.tipo === 'ocr_single') {
      updateJobProgress(jobId, 1, 2, 'Analizando factura con IA Gemini Flash...');
      const { bufferBase64, mimeType, originalName } = payload;
      const buffer = Buffer.from(bufferBase64, 'base64');

      const result = await ingestInvoice({
        buffer,
        mimeType,
        originalName,
        duplicatePolicy: 'ignore', // La cola siempre registra el documento encolado
        defaults: {
          concepto: 'Factura procesada por IA',
          dueDateFromInvoiceDate: true,
        },
      });

      completeJob(jobId, { invoice: result.invoice });
    } else {
      completeJob(jobId, { message: 'Tarea procesada correctamente' });
    }
  } catch (err: any) {
    failJob(jobId, err.message || 'Error desconocido durante la ejecución de la tarea');
  }
}
