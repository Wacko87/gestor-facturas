import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';
import { createJob, listRecentJobs, getJobById, claimNextJob, updateJobProgress, completeJob, failJob } from '@/lib/queue';
import { syncInvoicesFromImap } from '@/lib/imap';
import { extractInvoiceWithGemini } from '@/lib/ai';
import { createInvoice } from '@/lib/db';
import path from 'path';
import fs from 'fs';

// Runner de ejecución en segundo plano para tareas encoladas
async function executeWorkerJob(jobId: string) {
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
      const extracted = await extractInvoiceWithGemini(buffer, mimeType);

      // Guardar archivo temporal y crear factura
      const uploadDir = path.join(process.cwd(), 'uploads');
      if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
      const tempPath = path.join(uploadDir, `${Date.now()}_job_${originalName.replace(/[^a-zA-Z0-9._-]/g, '_')}`);
      fs.writeFileSync(tempPath, buffer);

      const saved = createInvoice({
        tipo: extracted.tipo || 'recibida',
        numero_factura: extracted.numero_factura,
        fecha: extracted.fecha,
        fecha_vencimiento: extracted.fecha_vencimiento || extracted.fecha,
        trimestre: 1, // Calculado automáticamente en createInvoice según la fecha
        ano: new Date().getFullYear(),
        emisor_nombre: extracted.emisor_nombre,
        emisor_cif: extracted.emisor_cif,
        receptor_nombre: extracted.receptor_nombre,
        receptor_cif: extracted.receptor_cif,
        concepto: extracted.concepto || 'Factura procesada por IA',
        categoria: extracted.categoria || 'Otros Gastos Deducibles',
        base_imponible: extracted.base_imponible || 0,
        tipo_iva: extracted.tipo_iva || 21,
        cuota_iva: extracted.cuota_iva || 0,
        tipo_irpf: extracted.tipo_irpf || 0,
        cuota_irpf: extracted.cuota_irpf || 0,
        total: extracted.total || 0,
        metodo_pago: extracted.metodo_pago || 'Transferencia',
        estado_pago: 'pendiente',
        informada_asesoria: 0,
        deducibilidad: extracted.deducibilidad || 'total',
        motivo_deducibilidad: extracted.motivo_deducibilidad,
        items: extracted.items,
        archivo_nombre_original: originalName,
        archivo_ruta: tempPath,
        archivo_mime: mimeType,
      });

      completeJob(jobId, { invoice: saved });
    } else {
      completeJob(jobId, { message: 'Tarea procesada correctamente' });
    }
  } catch (err: any) {
    failJob(jobId, err.message || 'Error desconocido durante la ejecución de la tarea');
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if ('response' in auth) return auth.response;
  try {
    const jobs = listRecentJobs(25);
    return NextResponse.json({ success: true, jobs });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: safeErrorMessage(err, 'Error interno en cola de trabajos.') }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const body = await req.json();
    const { tipo, payload, prioridad, totalSteps, initialStep } = body;

    if (!tipo) {
      return NextResponse.json({ success: false, error: 'El campo "tipo" es obligatorio' }, { status: 400 });
    }

    const job = createJob({
      tipo,
      payload,
      prioridad: prioridad || 0,
      totalSteps: totalSteps || 1,
      initialStep: initialStep || 'Tarea encolada en segundo plano',
    });

    // Despachar el worker de forma asíncrona fuera del ciclo de petición HTTP
    setImmediate(() => {
      executeWorkerJob(job.id).catch((err) => {
        console.error(`[Worker] Error ejecutando tarea ${job.id}:`, err);
      });
    });

    // Retorno inmediato 202 Accepted para desacoplar el proxy inverso (elimina timeouts 504)
    return NextResponse.json(
      {
        success: true,
        jobId: job.id,
        estado: job.estado,
        streamUrl: `/api/jobs/${job.id}/stream`,
        message: 'Tarea aceptada y encolada para ejecución en segundo plano',
      },
      { status: 202 }
    );
  } catch (err: any) {
    return NextResponse.json({ success: false, error: safeErrorMessage(err, 'Error interno en cola de trabajos.') }, { status: 500 });
  }
}
