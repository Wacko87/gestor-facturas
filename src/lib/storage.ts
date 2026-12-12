import path from 'path';
import fs from 'fs';
import { getQuarterFromDate } from './types';

/**
 * Root of the organized invoice tree. `STORAGE_PATH` lets deployments (Docker,
 * Unraid, tests) relocate it without changing the code.
 */
export function getStorageRoot(): string {
  const envPath = process.env.STORAGE_PATH;
  if (envPath && envPath.trim().length > 0) {
    return path.resolve(envPath);
  }
  return path.join(process.cwd(), 'storage');
}

/**
 * Root of the temporary uploads directory. `UPLOADS_PATH` mirrors `STORAGE_PATH`
 * for deployments that keep uploads on a different volume.
 */
export function getUploadsRoot(): string {
  const envPath = process.env.UPLOADS_PATH;
  if (envPath && envPath.trim().length > 0) {
    return path.resolve(envPath);
  }
  return path.join(process.cwd(), 'uploads');
}

/** Every directory an invoice file is allowed to live in. */
export function getAllowedInvoiceRoots(): string[] {
  return [getStorageRoot(), getUploadsRoot()];
}

/** True when `candidate` is strictly inside `root` (never a sibling prefix). */
function isUnderRoot(candidate: string, root: string): boolean {
  return candidate === root || candidate.startsWith(root + path.sep);
}

/**
 * Returns the lexical and (when it exists) real form of a path. Keeping both
 * lets the sandbox reject symlinks that point out of the allowed roots.
 */
function getPathForms(targetPath: string): string[] {
  const resolved = path.resolve(targetPath);
  try {
    const real = fs.realpathSync(resolved);
    return real === resolved ? [resolved] : [resolved, real];
  } catch {
    return [resolved];
  }
}

/**
 * Verifies that a path resolves inside storage/ or uploads/, including its real
 * (symlink-resolved) form so `../` traversal and symlink escapes both fail.
 */
export function isAllowedInvoiceFilePath(relOrAbsPath: string): boolean {
  if (!relOrAbsPath || typeof relOrAbsPath !== 'string') return false;

  const candidate = path.isAbsolute(relOrAbsPath)
    ? relOrAbsPath
    : path.join(process.cwd(), relOrAbsPath);

  const rootForms = new Set<string>();
  for (const root of getAllowedInvoiceRoots()) {
    for (const form of getPathForms(root)) rootForms.add(form);
  }

  return getPathForms(candidate).every((form) =>
    [...rootForms].some((root) => isUnderRoot(form, root))
  );
}

function existingFilePath(candidate: string): string | null {
  try {
    if (fs.existsSync(candidate) && !fs.statSync(candidate).isDirectory()) {
      return candidate;
    }
  } catch {
    // Unreadable paths are treated as missing.
  }
  return null;
}

/**
 * Every allowed absolute candidate for a stored `archivo_ruta`: the direct
 * path plus the multi-candidate lookup across storage/ and uploads/.
 */
function invoiceFileCandidates(candidatePath: string): string[] {
  const raw = candidatePath.trim();
  const candidates: string[] = [];

  // 1. Direct hit: absolute path or path relative to the working directory.
  const direct = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(process.cwd(), raw);
  if (isAllowedInvoiceFilePath(direct)) candidates.push(direct);

  // 2. Multi-candidate lookup across storage/ and uploads/.
  const cleanSubPath = path
    .normalize(raw)
    .replace(/^(\.\.[\/\\])+/, '')
    .replace(/^(\/?(app\/)?(storage|uploads)\/)/, '');
  const filenameOnly = path.basename(cleanSubPath);

  for (const root of getAllowedInvoiceRoots()) {
    for (const candidate of [
      path.join(root, cleanSubPath),
      path.join(root, filenameOnly),
    ]) {
      const absolute = path.resolve(candidate);
      if (isAllowedInvoiceFilePath(absolute)) candidates.push(absolute);
    }
  }

  return [...new Set(candidates)];
}

/**
 * Single authority for turning a stored `archivo_ruta` into an absolute file
 * path. Accepts absolute paths, cwd-relative paths and legacy `storage/…` /
 * `uploads/…` / `app/…` relative paths, and always enforces the sandbox.
 */
export function resolveInvoiceFilePath(candidatePath?: string | null): string | null {
  if (!candidatePath || typeof candidatePath !== 'string') return null;
  if (!candidatePath.trim()) return null;

  for (const candidate of invoiceFileCandidates(candidatePath)) {
    const found = existingFilePath(candidate);
    if (found) return found;
  }

  return null;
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

/** Strips the logical `storage/` prefix so the path can be joined to getStorageRoot(). */
function storageRelativeSubPath(targetRelPath: string): string {
  const normalized = targetRelPath.split(path.sep).join('/');
  const prefix = 'storage/';
  return normalized === 'storage'
    ? ''
    : normalized.startsWith(prefix)
      ? normalized.slice(prefix.length)
      : normalized;
}

/**
 * Persists a path in the form callers expect: relative to the working directory
 * when possible (the historical `storage/…` strings), absolute otherwise.
 */
function toStoredInvoicePath(fullPath: string): string {
  const cwd = process.cwd();
  const relative = path.relative(cwd, fullPath);
  if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
    return relative;
  }
  return fullPath;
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
    const resolved = resolveInvoiceFilePath(currentRelOrAbsPath);
    if (resolved) {
      currentFullPath = resolved;
    } else {
      const stripped = currentRelOrAbsPath.replace(/^\/?app\//, '');
      const altPath = path.join(process.cwd(), stripped);
      if (fs.existsSync(altPath)) {
        currentFullPath = altPath;
      } else {
        return currentRelOrAbsPath; // Nothing to move
      }
    }
  }

  if (!isAllowedInvoiceFilePath(currentFullPath)) {
    console.warn(`[SEGURIDAD] Bloqueado intento de mover archivo fuera de storage/uploads: ${currentRelOrAbsPath}`);
    return currentRelOrAbsPath;
  }

  const targetRelPath = computeOrganizedRelativePath(invoice);
  const targetFullPath = path.join(getStorageRoot(), storageRelativeSubPath(targetRelPath));
  const storedPath = toStoredInvoicePath(targetFullPath);

  // If already at destination, do nothing
  if (path.resolve(currentFullPath) === path.resolve(targetFullPath)) {
    return storedPath;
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

  return storedPath;
}

/**
 * If invoice metadata (date, company, number, type) changes, relocate the file physically on disk.
 */
export function relocateInvoiceFile(
  currentRelPath: string | null | undefined,
  updatedInvoice: Parameters<typeof computeOrganizedRelativePath>[0]
): string | null {
  if (!currentRelPath) return null;

  const currentFullPath = resolveInvoiceFilePath(currentRelPath);
  if (!currentFullPath) {
    return currentRelPath;
  }

  return organizeInvoiceFile(currentFullPath, updatedInvoice);
}

/**
 * Deletes an invoice file and prunes any empty parent directories left behind.
 */
export function deleteInvoiceFile(relPath: string | null | undefined): void {
  if (!relPath) return;

  const fullPath = resolveInvoiceFilePath(relPath);
  if (!fullPath) {
    if (invoiceFileCandidates(relPath).length === 0) {
      console.warn(`[SEGURIDAD] Bloqueado intento de borrar archivo fuera de storage/uploads: ${relPath}`);
    }
    return;
  }
  try {
    fs.unlinkSync(fullPath);
    cleanEmptyParentDirs(path.dirname(fullPath));
  } catch (err) {
    console.error('Error al borrar archivo físico de factura:', err);
  }
}

/**
 * Removes empty directories recursively up to storage/ or uploads/
 */
function cleanEmptyParentDirs(dirPath: string): void {
  const roots = new Set<string>();
  for (const root of getAllowedInvoiceRoots()) {
    for (const form of getPathForms(root)) roots.add(form);
  }
  const rootList = [...roots];

  let current = path.resolve(dirPath);
  while (true) {
    // Never climb past (or delete) an allowed root or the working directory.
    if (rootList.some((root) => current === root) || current === path.resolve(process.cwd())) {
      break;
    }
    if (!rootList.some((root) => isUnderRoot(current, root))) {
      break;
    }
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
