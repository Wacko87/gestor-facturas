import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import { requireApiAuth, safeErrorMessage, logSecurityEvent } from '@/lib/auth';
import { checkRateLimit, consumeRateLimit } from '@/lib/rate-limit';
import {
  extractInvoiceWithPipeline,
  geminiOcrAdapter,
  stageInvoiceFile,
  InvalidInvoiceFileError,
} from '@/lib/ingestion';

const MAX_FILE_SIZE = 25 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);
const OCR_RATE_LIMIT = 30;
const OCR_RATE_WINDOW_MS = 15 * 60 * 1000;

/** Thrown by the rate-limited adapter so only non-cached OCR calls consume quota. */
class OcrRateLimitError extends Error {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super(`Límite de peticiones OCR alcanzado. Espera ${retryAfterSeconds}s.`);
    this.name = 'OcrRateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const rawApiKey = formData.get('apiKey') as string | null;
    const userApiKey = rawApiKey && !rawApiKey.includes('•') && rawApiKey.trim().length > 5 ? rawApiKey.trim() : undefined;

    if (!file) {
      return NextResponse.json({ success: false, error: 'No se ha adjuntado ningún archivo.' }, { status: 400 });
    }

    // Validación de tamaño máximo (25 MB)
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { success: false, error: 'El archivo excede el tamaño máximo permitido (25 MB).' },
        { status: 400 }
      );
    }

    // Validación de extensiones y tipo MIME permitidos (prevención de depósito de ejecutables/scripts)
    const rawExt = path.extname(file.name || '').toLowerCase();
    const isAllowedMime = file.type.startsWith('image/') || file.type === 'application/pdf';

    if (rawExt && !ALLOWED_EXTENSIONS.has(rawExt)) {
      return NextResponse.json(
        { success: false, error: 'Extensión de archivo no admitida. Formatos aceptados: PDF, JPG, PNG, WEBP.' },
        { status: 400 }
      );
    }
    if (!isAllowedMime && !ALLOWED_EXTENSIONS.has(rawExt)) {
      return NextResponse.json(
        { success: false, error: 'Tipo de archivo no válido. Se requieren facturas en PDF o imágenes.' },
        { status: 400 }
      );
    }

    const ext = ALLOWED_EXTENSIONS.has(rawExt) ? rawExt : (file.type.includes('pdf') ? '.pdf' : '.jpg');
    const buffer = Buffer.from(await file.arrayBuffer());

    const fileInfo = () => {
      const staged = stageInvoiceFile(buffer, { originalName: file.name, mimeType: file.type, ext });
      return {
        originalName: file.name,
        savedPath: staged.storedPath,
        mimeType: file.type,
        size: file.size,
        url: `/api/files/${staged.fileName}`,
      };
    };

    // Rate limit is checked inside the adapter: cached files never reach it, so
    // they stay free while every real Gemini call counts toward the quota.
    const ocrLimitKey = `ocr_user_${auth.user.username}`;
    const rateLimitedAdapter = async (buf: Buffer, mimeType: string, apiKey?: string) => {
      const ocrLimit = checkRateLimit(ocrLimitKey, OCR_RATE_LIMIT, OCR_RATE_WINDOW_MS);
      if (!ocrLimit.allowed) {
        logSecurityEvent('ocr_rate_limited', { user: auth.user.username });
        throw new OcrRateLimitError(ocrLimit.retryAfterSeconds || 60);
      }
      consumeRateLimit(ocrLimitKey, OCR_RATE_LIMIT, OCR_RATE_WINDOW_MS);
      return geminiOcrAdapter(buf, mimeType, apiKey);
    };

    try {
      const extracted = await extractInvoiceWithPipeline(
        { buffer, mimeType: file.type, originalName: file.name, userApiKey },
        { ocrAdapter: rateLimitedAdapter }
      );

      return NextResponse.json({
        success: true,
        fromCache: extracted.fromCache,
        data: extracted.data,
        fileInfo: fileInfo(),
      });
    } catch (pipelineErr: any) {
      if (pipelineErr instanceof InvalidInvoiceFileError) {
        return NextResponse.json({ success: false, error: pipelineErr.message }, { status: 400 });
      }
      if (pipelineErr instanceof OcrRateLimitError) {
        return NextResponse.json({ success: false, error: pipelineErr.message }, { status: 429 });
      }

      // If AI fails (e.g. no API key configured), return the file info anyway so user can enter manually
      return NextResponse.json({
        success: false,
        isAiError: true,
        error: pipelineErr.message || 'Error al procesar la factura con IA.',
        fileInfo: fileInfo(),
      });
    }
  } catch (error: any) {
    console.error('Error en OCR endpoint:', error);
    return NextResponse.json({ success: false, error: safeErrorMessage(error, 'Error interno al procesar el archivo.') }, { status: 500 });
  }
}
