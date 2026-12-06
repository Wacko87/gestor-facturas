import path from 'path';
import fs from 'fs';
import { Invoice, getQuarterFromDate } from './types';

export function getStorageRoot(): string {
  const envPath = process.env.STORAGE_PATH;
  if (envPath && envPath.trim().length > 0) {
    return path.resolve(envPath);
  }
  return path.join(process.cwd(), 'storage');
}

/**
 * Verifies that a relative or absolute path resolves strictly inside storage/ or uploads/.
 */
export function isAllowedInvoiceFilePath(relOrAbsPath: string): boolean {
  if (!relOrAbsPath || typeof relOrAbsPath !== 'string') return false;
  const cwd = process.cwd();
  const storageRoot = getStorageRoot();
  const defaultStorage = path.resolve(cwd, 'storage');
  const uploadsDir = path.resolve(cwd, 'uploads');

  const candidate = path.isAbsolute(relOrAbsPath)
    ? relOrAbsPath
    : path.join(cwd, relOrAbsPath);
  const resolved = path.resolve(candidate);

  return (
    resolved.startsWith(storageRoot + path.sep) ||
    resolved.startsWith(defaultStorage + path.sep) ||
    resolved.startsWith(uploadsDir + path.sep)
  );
}

export function sanitizePathSegment(str: string): string {
  if (!str) return 'Sin_Nombre';
  return str
    .trim()
    .replace(/[\/\\?%*:|"<>#]/g, '') // Remove invalid filesystem characters
    .replace(/\s+/g, '_')            // Replace spaces with underscores
    .replace(/_{2,}/g, '_')          // Collapse duplicate underscores
    .replace(/^\.+|\.+$/g, '')       // Remove leading/trailing dots
    .substring(0, 80);               // Keep reasonable length
}

/**
 * Computes Option A folder structure:
 * storage/{Ano}/{Trimestre}T/{01_Emitidas_Ingresos|02_Recibidas_Gastos}/{Empresa}/{Fecha}_{NumFactura}.ext
 */
export function computeOrganizedRelativePath(invoice: {
  tipo: string;
  fecha: string;
  ano?: number;
  trimestre?: number;
  emisor_nombre: string;
  receptor_nombre?: string;
  numero_factura: string;
  archivo_nombre_original?: string;
  archivo_ruta?: string;
}): string {
  const q = getQuarterFromDate(invoice.fecha);
  const ano = invoice.ano || q.ano;
  const trimestre = invoice.trimestre || q.trimestre;

  const isEmitida = invoice.tipo === 'emitida';
  const folderType = isEmitida ? '01_Emitidas_Ingresos' : '02_Recibidas_Gastos';

  const companyRaw = isEmitida
    ? (invoice.receptor_nombre || 'Cliente')
    : (invoice.emisor_nombre || 'Proveedor');
  const companySafe = sanitizePathSegment(companyRaw);

  const numFacturaSafe = sanitizePathSegment(invoice.numero_factura || 'SF');
  const dateSafe = (invoice.fecha || 'YYYY-MM-DD').replace(/[^0-9-]/g, '');

  // Extract extension
  const originalName = invoice.archivo_nombre_original || invoice.archivo_ruta || '';
  const ext = (path.extname(originalName) || '.pdf').toLowerCase();

  const fileName = `${dateSafe}_${numFacturaSafe}${ext}`;

  return path.join(
    'storage',
    String(ano),
    `${trimestre}T`,
    folderType,
    companySafe,
    fileName
  );
}

/**
 * Moves a file from a temporary location (e.g. uploads/...) into the organized storage tree.
 */
export function organizeInvoiceFile(
  currentRelOrAbsPath: string,
  invoice: Parameters<typeof computeOrganizedRelativePath>[0]
): string {
  let currentFullPath = path.isAbsolute(currentRelOrAbsPath)
    ? currentRelOrAbsPath
    : path.join(process.cwd(), currentRelOrAbsPath);

  if (!fs.existsSync(currentFullPath)) {
    const stripped = currentRelOrAbsPath.replace(/^\/?app\//, '');
    const altPath = path.join(process.cwd(), stripped);
    if (fs.existsSync(altPath)) {
      currentFullPath = altPath;
    } else {
      return currentRelOrAbsPath; // Nothing to move
    }
  }

  if (!isAllowedInvoiceFilePath(currentFullPath)) {
    console.warn(`[SEGURIDAD] Bloqueado intento de mover archivo fuera de storage/uploads: ${currentRelOrAbsPath}`);
    return currentRelOrAbsPath;
  }

  const targetRelPath = computeOrganizedRelativePath(invoice);
  const targetFullPath = path.join(process.cwd(), targetRelPath);

  // If already at destination, do nothing
  if (path.resolve(currentFullPath) === path.resolve(targetFullPath)) {
    return targetRelPath;
  }

  // Ensure target folder exists
  const targetDir = path.dirname(targetFullPath);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  // Move file across filesystems/mount points safely (handling EXDEV)
  try {
    fs.renameSync(currentFullPath, targetFullPath);
  } catch (err: any) {
    if (err && err.code === 'EXDEV') {
      fs.copyFileSync(currentFullPath, targetFullPath);
      fs.unlinkSync(currentFullPath);
    } else {
      throw err;
    }
  }

  // Clean up source directory if it was an empty folder
  cleanEmptyParentDirs(path.dirname(currentFullPath));

  return targetRelPath;
}

/**
 * If invoice metadata (date, company, number, type) changes, relocate the file physically on disk.
 */
export function relocateInvoiceFile(
  currentRelPath: string | null | undefined,
  updatedInvoice: Parameters<typeof computeOrganizedRelativePath>[0]
): string | null {
  if (!currentRelPath) return null;

  const currentFullPath = path.isAbsolute(currentRelPath)
    ? currentRelPath
    : path.join(process.cwd(), currentRelPath);
  if (!fs.existsSync(currentFullPath)) {
    return currentRelPath;
  }

  return organizeInvoiceFile(currentRelPath, updatedInvoice);
}

/**
 * Deletes an invoice file and prunes any empty parent directories left behind.
 */
export function deleteInvoiceFile(relPath: string | null | undefined): void {
  if (!relPath) return;

  const fullPath = path.isAbsolute(relPath)
    ? relPath
    : path.join(process.cwd(), relPath);
  if (!isAllowedInvoiceFilePath(fullPath)) {
    console.warn(`[SEGURIDAD] Bloqueado intento de borrar archivo fuera de storage/uploads: ${relPath}`);
    return;
  }
  if (fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
      cleanEmptyParentDirs(path.dirname(fullPath));
    } catch (err) {
      console.error('Error al borrar archivo físico de factura:', err);
    }
  }
}

/**
 * Removes empty directories recursively up to storage/ or uploads/
 */
function cleanEmptyParentDirs(dirPath: string): void {
  const cwd = process.cwd();
  const rootStorage = path.join(cwd, 'storage');
  const rootUploads = path.join(cwd, 'uploads');

  let current = dirPath;
  while (
    current !== rootStorage &&
    current !== rootUploads &&
    current !== cwd &&
    current.startsWith(cwd)
  ) {
    try {
      if (fs.existsSync(current)) {
        const files = fs.readdirSync(current);
        if (files.length === 0) {
          fs.rmdirSync(current);
          current = path.dirname(current);
        } else {
          break;
        }
      } else {
        current = path.dirname(current);
      }
    } catch (e) {
      break;
    }
  }
}
