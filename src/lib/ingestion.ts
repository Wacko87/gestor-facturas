import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getCachedOcr, getSettings, saveCachedOcr } from './db/config';
import { checkDuplicateInvoice, createInvoice } from './db/invoices';
import { postProcessExtractedInvoice } from './ai-postprocess';
import { getUploadsRoot } from './storage';
import type { ExtractedInvoiceZod } from './ai-schema';
import type { ExtractedInvoiceData } from './ai';
import type { Invoice } from './types';

// ----------------------------------------------------
// Errors
// ----------------------------------------------------

/** User-facing validation failure (HTTP 400 in the API routes). */
export class InvalidInvoiceFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidInvoiceFileError';
  }
}

// ----------------------------------------------------
// Magic-byte validation
// ----------------------------------------------------

const ALLOWED_INVOICE_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

/** True when the buffer starts with a PDF, JPEG, PNG or WEBP signature. */
export function hasValidInvoiceMagicBytes(buffer: Buffer): boolean {
  const isPdf = buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF';
  const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer.length >= 4 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  return isPdf || isJpeg || isPng || isWebp;
}

/** Throws `InvalidInvoiceFileError` when the real content is not an allowed document. */
export function assertValidInvoiceFile(buffer: Buffer): void {
  if (!hasValidInvoiceMagicBytes(buffer)) {
    throw new InvalidInvoiceFileError('El contenido real del archivo no corresponde a un PDF o imagen válida.');
  }
}

/** Best-effort extension for the staged file (falls back to the MIME type). */
export function inferInvoiceExtension(originalName?: string, mimeType?: string): string {
  const rawExt = path.extname(originalName || '').toLowerCase();
  if (ALLOWED_INVOICE_EXTENSIONS.has(rawExt)) return rawExt;

  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('pdf')) return '.pdf';
  if (mime.includes('png')) return '.png';
  if (mime.includes('webp')) return '.webp';
  return '.jpg';
}

// ----------------------------------------------------
// Adapters (OCR + file staging)
// ----------------------------------------------------

/**
 * Raw OCR adapter contract: returns the zod-validated Gemini payload *before*
 * fiscal/concepto post-processing, so `postProcessExtractedInvoice` runs in
 * exactly one place.
 */
export type OcrAdapter = (
  buffer: Buffer,
  mimeType: string,
  userApiKey?: string
) => Promise<ExtractedInvoiceZod>;

export interface StagedUpload {
  /** Filename written to disk. */
  fileName: string;
  /** Absolute path of the staged file (used to verify / move it). */
  absolutePath: string;
  /** Path persisted on the invoice record (inside `uploads/` by default). */
  storedPath: string;
}

export interface StageFileContext {
  ext: string;
  originalName?: string;
  mimeType?: string;
  now: Date;
}

export type StageFileFn = (buffer: Buffer, ctx: StageFileContext) => StagedUpload;

export interface IngestionDeps {
  /** OCR adapter; defaults to the real Gemini call. */
  ocrAdapter?: OcrAdapter;
  /** File writer; defaults to writing into `uploads/`. */
  stageFile?: StageFileFn;
  /** Clock injection for deterministic filenames/tests. */
  now?: () => Date;
  /** Skip the magic-byte guard (trusted internal buffers only). */
  skipMagicByteCheck?: boolean;
}

/**
 * Default OCR adapter. Loaded lazily so importing this module (e.g. from unit
 * tests) never pulls in `@google/genai`.
 */
export async function geminiOcrAdapter(
  buffer: Buffer,
  mimeType: string,
  userApiKey?: string
): Promise<ExtractedInvoiceZod> {
  const { extractRawInvoiceWithGemini } = await import('./ai');
  return extractRawInvoiceWithGemini(buffer, mimeType, userApiKey);
}

function defaultStageFile(buffer: Buffer, ctx: StageFileContext): StagedUpload {
  const uploadsDir = getUploadsRoot();
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  const safeName = `${ctx.now.getTime()}_${crypto.randomBytes(4).toString('hex')}${ctx.ext}`;
  const absolutePath = path.join(uploadsDir, safeName);
  fs.writeFileSync(absolutePath, buffer);

  const relative = path.relative(process.cwd(), absolutePath);
  const storedPath =
    relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : absolutePath;

  return {
    fileName: safeName,
    absolutePath,
    storedPath,
  };
}

/** Stages a validated invoice file using the injected writer (or `uploads/`). */
export function stageInvoiceFile(
  buffer: Buffer,
  info: { originalName?: string; mimeType?: string; ext?: string },
  deps: Pick<IngestionDeps, 'stageFile' | 'now'> = {}
): StagedUpload {
  const now = deps.now?.() ?? new Date();
  const ext = info.ext || inferInvoiceExtension(info.originalName, info.mimeType);
  const writer = deps.stageFile ?? defaultStageFile;

  return writer(buffer, {
    ext,
    originalName: info.originalName,
    mimeType: info.mimeType,
    now,
  });
}

// ----------------------------------------------------
// Shared pipeline: validate → cache → OCR → post-process → cache
// ----------------------------------------------------

export interface ExtractInvoiceInput {
  buffer: Buffer;
  mimeType: string;
  originalName?: string;
  /** Per-call Gemini key supplied by the user (OCR preview only). */
  userApiKey?: string;
}

export interface ExtractInvoiceResult {
  data: ExtractedInvoiceData;
  fromCache: boolean;
  fileHash: string;
}

async function runOcrPipeline(input: ExtractInvoiceInput, deps: IngestionDeps): Promise<ExtractInvoiceResult> {
  if (!deps.skipMagicByteCheck) {
    assertValidInvoiceFile(input.buffer);
  }

  const fileHash = crypto.createHash('sha256').update(input.buffer).digest('hex');

  const cached = getCachedOcr(fileHash);
  if (cached) {
    return { data: cached, fromCache: true, fileHash };
  }

  const adapter = deps.ocrAdapter ?? geminiOcrAdapter;
  const raw = await adapter(input.buffer, input.mimeType, input.userApiKey);
  const data = postProcessExtractedInvoice(raw, getSettings());
  saveCachedOcr(fileHash, data);

  return { data, fromCache: false, fileHash };
}

/**
 * OCR preview pipeline: validate magic bytes → cache lookup → OCR adapter →
 * post-process → cache save. Never persists an invoice.
 */
export async function extractInvoiceWithPipeline(
  input: ExtractInvoiceInput,
  deps: IngestionDeps = {}
): Promise<ExtractInvoiceResult> {
  return runOcrPipeline(input, deps);
}

// ----------------------------------------------------
// Ingestion pipeline: pipeline + duplicate check + staging + persistence
// ----------------------------------------------------

export interface InvoiceFieldDefaults {
  /** Concepto used when the OCR result has none (e.g. the email subject). */
  concepto?: string;
  categoria?: string;
  metodo_pago?: string;
  /** Queue jobs always fill an empty due date with the invoice date. */
  dueDateFromInvoiceDate?: boolean;
  /** MIME type to persist when it differs from the uploaded file's. */
  archivoMime?: string;
}

export interface IngestInvoiceInput extends ExtractInvoiceInput {
  /** `skip` (default) returns the existing invoice; `ignore` always creates. */
  duplicatePolicy?: 'skip' | 'ignore';
  defaults?: InvoiceFieldDefaults;
}

export interface IngestInvoiceResult {
  status: 'created' | 'duplicate';
  /** Created invoice, or the existing invoice when `status === 'duplicate'`. */
  invoice: Invoice;
  data: ExtractedInvoiceData;
  fromCache: boolean;
  fileHash: string;
  duplicateReason?: string;
  similar?: boolean;
  stagedFile?: StagedUpload;
}

/**
 * Maps `ExtractedInvoiceData` onto `createInvoice(...)` in one place. Every
 * entrypoint (IMAP, Telegram, queue) goes through this function.
 */
function mapExtractedToInvoiceRecord(
  extracted: ExtractedInvoiceData,
  file: StagedUpload,
  options: { originalName?: string; mimeType?: string; now: Date; defaults?: InvoiceFieldDefaults }
): Omit<Invoice, 'id' | 'creado_en'> {
  const defaults = options.defaults || {};

  return {
    tipo: extracted.tipo || 'recibida',
    numero_factura: extracted.numero_factura,
    fecha: extracted.fecha,
    fecha_vencimiento: defaults.dueDateFromInvoiceDate
      ? extracted.fecha_vencimiento || extracted.fecha
      : extracted.fecha_vencimiento,
    trimestre: 1, // Recomputed from `fecha` by createInvoice()
    ano: options.now.getFullYear(), // Recomputed from `fecha` by createInvoice()
    emisor_nombre: extracted.emisor_nombre,
    emisor_cif: extracted.emisor_cif,
    receptor_nombre: extracted.receptor_nombre,
    receptor_cif: extracted.receptor_cif,
    concepto: extracted.concepto || defaults.concepto || 'Factura procesada por IA',
    categoria: extracted.categoria || defaults.categoria || 'Otros Gastos Deducibles',
    base_imponible: Number.isFinite(extracted.base_imponible) ? extracted.base_imponible : 0,
    tipo_iva: Number.isFinite(extracted.tipo_iva) ? extracted.tipo_iva : 21,
    cuota_iva: Number.isFinite(extracted.cuota_iva) ? extracted.cuota_iva : 0,
    tipo_irpf: Number.isFinite(extracted.tipo_irpf) ? extracted.tipo_irpf : 0,
    cuota_irpf: Number.isFinite(extracted.cuota_irpf) ? extracted.cuota_irpf : 0,
    total: Number.isFinite(extracted.total) ? extracted.total : 0,
    metodo_pago: extracted.metodo_pago || defaults.metodo_pago || 'Transferencia',
    estado_pago: 'pendiente',
    informada_asesoria: 0,
    deducibilidad: extracted.deducibilidad || 'total',
    motivo_deducibilidad: extracted.motivo_deducibilidad,
    archivo_nombre_original: options.originalName || file.fileName,
    archivo_ruta: file.storedPath,
    archivo_mime: defaults.archivoMime || options.mimeType,
    items: extracted.items,
  };
}

/**
 * Full ingestion pipeline: validate magic bytes → cache lookup → OCR adapter →
 * post-process → cache save → duplicate check → stage file → `createInvoice`.
 */
export async function ingestInvoice(
  input: IngestInvoiceInput,
  deps: IngestionDeps = {}
): Promise<IngestInvoiceResult> {
  const { data, fromCache, fileHash } = await runOcrPipeline(input, deps);

  let similar = false;

  if ((input.duplicatePolicy ?? 'skip') === 'skip') {
    const duplicate = checkDuplicateInvoice(data.emisor_cif, data.numero_factura, data.total);
    if (duplicate.isDuplicate && duplicate.duplicate) {
      return {
        status: 'duplicate',
        invoice: duplicate.duplicate,
        data,
        fromCache,
        fileHash,
        duplicateReason: duplicate.reason,
      };
    }
    similar = Boolean(duplicate.isSimilar);
  }

  const stagedFile = stageInvoiceFile(input.buffer, input, deps);
  const invoice = createInvoice(
    mapExtractedToInvoiceRecord(data, stagedFile, {
      originalName: input.originalName,
      mimeType: input.mimeType,
      now: deps.now?.() ?? new Date(),
      defaults: input.defaults,
    })
  );

  return { status: 'created', invoice, data, fromCache, fileHash, similar, stagedFile };
}
