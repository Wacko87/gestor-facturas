import { NextRequest } from 'next/server';
import { requireApiAuth } from '@/lib/auth';
import { getJobById, jobEvents } from '@/lib/queue';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(req);
  if ('response' in auth) return auth.response;
  const { id } = await params;
  const initialJob = getJobById(id);

  if (!initialJob) {
    return new Response(JSON.stringify({ error: 'Tarea no encontrada' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      // 1. Enviar estado inicial de la tarea
      const initialPayload = `event: status\ndata: ${JSON.stringify(initialJob)}\n\n`;
      controller.enqueue(encoder.encode(initialPayload));

      // Si la tarea ya había terminado antes de conectar
      if (initialJob.estado === 'completed' || initialJob.estado === 'failed' || initialJob.estado === 'cancelled') {
        const finalEvent = `event: ${initialJob.estado}\ndata: ${JSON.stringify(initialJob)}\n\n`;
        controller.enqueue(encoder.encode(finalEvent));
        controller.close();
        return;
      }

      // 2. Suscribirse a eventos reactivos de la tarea
      const onJobUpdate = (eventData: any) => {
        try {
          const payload = `event: ${eventData.type || 'progress'}\ndata: ${JSON.stringify(eventData.job)}\n\n`;
          controller.enqueue(encoder.encode(payload));

          if (eventData.type === 'completed' || eventData.type === 'failed') {
            clearInterval(heartbeatInterval);
            jobEvents.off(`job:${id}`, onJobUpdate);
            controller.close();
          }
        } catch {
          // El stream fue cerrado por el cliente
          clearInterval(heartbeatInterval);
          jobEvents.off(`job:${id}`, onJobUpdate);
        }
      };

      jobEvents.on(`job:${id}`, onJobUpdate);

      // 3. Heartbeat periódico cada 15s para evitar que Nginx Proxy Manager cierre la conexión por inactividad
      const heartbeatInterval = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': keep-alive\n\n'));
        } catch {
          clearInterval(heartbeatInterval);
          jobEvents.off(`job:${id}`, onJobUpdate);
        }
      }, 15000);

      // Limpieza en caso de desconexión del cliente
      req.signal.addEventListener('abort', () => {
        clearInterval(heartbeatInterval);
        jobEvents.off(`job:${id}`, onJobUpdate);
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no', // Evita buffering intermedio en proxies Nginx
    },
  });
}
