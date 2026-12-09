import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { extractInvoiceWithGemini } from '@/lib/ai';
import { requireApiAuth, safeErrorMessage, logSecurityEvent } from '@/lib/auth';
import { checkLoginRateLimit, recordFailedLogin } from '@/lib/rate-limit';
import { getCachedOcr, saveCachedOcr } from '@/lib/ocr-cache';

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
    const MAX_FILE_SIZE = 25 * 1024 * 1024;
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { success: false, error: 'El archivo excede el tamaño máximo permitido (25 MB).' },
        { status: 400 }
      );
    }

    // Validación de extensiones y tipo MIME permitidos (prevención de depósito de ejecutables/scripts)
    const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);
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

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // Validar firma real (magic bytes): PDF, JPEG, PNG o WEBP
    const isPdf = buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF';
    const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isPng = buffer.length >= 4 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    const isWebp =
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';

    if (!isPdf && !isJpeg && !isPng && !isWebp) {
      return NextResponse.json(
        { success: false, error: 'El contenido real del archivo no corresponde a un PDF o imagen válida.' },
        { status: 400 }
      );
    }

    // Calculate SHA-256 hash of file content for instant OCR cache reuse
    const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');

    // Save uploaded file into uploads/
    const uploadsDir = path.join(process.cwd(), 'uploads');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }

    const safeName = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
    const destinationPath = path.join(uploadsDir, safeName);
    fs.writeFileSync(destinationPath, buffer);

    const relativePath = path.join('uploads', safeName);

    // 1. Check OCR Cache
    const cachedOcr = getCachedOcr(fileHash);
    if (cachedOcr) {
      return NextResponse.json({
        success: true,
        fromCache: true,
        data: cachedOcr,
        fileInfo: {
          originalName: file.name,
          savedPath: relativePath,
          mimeType: file.type,
          size: file.size,
          url: `/api/files/${safeName}`,
        },
      });
    }

    // 2. Per-user AI quota / rate limit (30 non-cached OCR calls per 15 min)
    const ocrLimitKey = `ocr_user_${auth.user.username}`;
    const ocrLimit = checkLoginRateLimit(ocrLimitKey, 30, 15 * 60 * 1000);
    if (!ocrLimit.allowed) {
      logSecurityEvent('ocr_rate_limited', { user: auth.user.username });
      return NextResponse.json(
        { success: false, error: `Límite de peticiones OCR alcanzado. Espera ${ocrLimit.retryAfterSeconds || 60}s.` },
        { status: 429 }
      );
    }
    recordFailedLogin(ocrLimitKey, 30, 15 * 60 * 1000);

    // 3. Run AI OCR Extraction with Gemini 3.8 Flash
    try {
      const extracted = await extractInvoiceWithGemini(buffer, file.type, userApiKey || undefined);

      // Save to cache for future instant re-use
      saveCachedOcr(fileHash, extracted);

      return NextResponse.json({
        success: true,
        fromCache: false,
        data: extracted,
        fileInfo: {
          originalName: file.name,
          savedPath: relativePath,
          mimeType: file.type,
          size: file.size,
          url: `/api/files/${safeName}`,
        },
      });
    } catch (aiErr: any) {
      // If AI fails (e.g. no API key configured), return the file info anyway so user can enter manually
      return NextResponse.json({
        success: false,
        isAiError: true,
        error: aiErr.message || 'Error al procesar la factura con IA.',
        fileInfo: {
          originalName: file.name,
          savedPath: relativePath,
          mimeType: file.type,
          size: file.size,
          url: `/api/files/${safeName}`,
        },
      });
    }
  } catch (error: any) {
    console.error('Error en OCR endpoint:', error);
    return NextResponse.json({ success: false, error: safeErrorMessage(error, 'Error interno al procesar el archivo.') }, { status: 500 });
  }
}
