import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';
import { createJob, listRecentJobs, executeWorkerJob } from '@/lib/queue';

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
