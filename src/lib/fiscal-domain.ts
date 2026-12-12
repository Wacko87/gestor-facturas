/**
 * Pure zero-IO Spanish fiscal domain invariants, normalization, and payload validation.
 * Safe for both server routes and client UI components.
 */

export const FISCAL_ROUNDING_TOLERANCE = 0.05;
export const MULTI_RATE_IVA_TOLERANCE = 0.10;
export const MAX_FISCAL_AMOUNT = 10_000_000;
export const MAX_ITEM_QUANTITY = 1_000_000;

export function normalizeFiscalId(id?: string | null): string {
  if (!id) return '';
  return id.trim().toUpperCase().replace(/[\s\-_.]/g, '');
}

export function isOmittedProductDescription(desc: string): boolean {
  if (!desc) return true;
  const n = desc.trim().toLowerCase();
  return n === 'producto / servicio' || /scrap\s*aevae/i.test(n) || /\baevae\b/i.test(n);
}

export function filterOmittedConceptoText(text: string): string {
  if (!text) return '';
  return text
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !isOmittedProductDescription(p))
    .join(', ');
}

export function isGenericConceptoText(concepto: string): boolean {
  const trimmed = concepto.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  return (
    /^(compra de productos|compra de materiales|compra de insumos|compra de materias primas|compra de fertilizantes|compra de material|materiales agr[ií]colas|productos agr[ií]colas|compra \/ servicio|varios productos|factura de compra|gastos financieros \()/i.test(trimmed) ||
    lower.startsWith('compra de') ||
    lower.startsWith('servicios de suministro de agua') ||
    lower.startsWith('entrega de agua')
  );
}

export function deriveConceptoFromItems(
  rawConcepto: string,
  items?: Array<{ descripcion?: string }>,
  options: { preferMultipleItems?: boolean; fallback?: string } = {}
): string {
  let concepto = filterOmittedConceptoText((rawConcepto || '').trim());
  const validItemNames: string[] = [];
  const seen = new Set<string>();

  if (Array.isArray(items)) {
    for (const it of items) {
      const desc = (it.descripcion || '').trim();
      if (!desc || isOmittedProductDescription(desc)) continue;
      const key = desc.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        validItemNames.push(desc);
      }
    }
  }

  const shouldReplace =
    isGenericConceptoText(concepto) ||
    (Boolean(options.preferMultipleItems) && validItemNames.length > 1);

  if (validItemNames.length > 0 && shouldReplace) {
    return validItemNames.join(', ');
  }
  if (!concepto) {
    if (validItemNames.length > 0) return validItemNames.join(', ');
    return options.fallback ?? '';
  }
  return concepto;
}

export function validateInvoiceAmounts(
  body: Record<string, any>,
  options: { validateItems?: boolean } = {}
): string | null {
  const numFields = ['base_imponible', 'cuota_iva', 'cuota_irpf', 'total'] as const;
  for (const f of numFields) {
    if (body[f] !== undefined && body[f] !== null) {
      const val = Number(body[f]);
      if (!Number.isFinite(val) || Math.abs(val) > MAX_FISCAL_AMOUNT) {
        return `Importe fuera de rango válido en ${f}.`;
      }
    }
  }

  for (const pctField of ['tipo_iva', 'tipo_irpf'] as const) {
    if (body[pctField] !== undefined && body[pctField] !== null) {
      const pct = Number(body[pctField]);
      const isMultiRateSentinel = pctField === 'tipo_iva' && pct === -1;
      if (!Number.isFinite(pct) || (!isMultiRateSentinel && (pct < 0 || pct > 100))) {
        return `Porcentaje inválido en ${pctField} (debe estar entre 0 y 100).`;
      }
    }
  }

  if (options.validateItems && Array.isArray(body.items)) {
    for (const item of body.items) {
      const qty = Number(item?.cantidad ?? 1);
      const price = Number(item?.precio_unitario ?? 0);
      if (
        !Number.isFinite(qty) ||
        Math.abs(qty) > MAX_ITEM_QUANTITY ||
        !Number.isFinite(price) ||
        Math.abs(price) > MAX_FISCAL_AMOUNT
      ) {
        return 'Cantidad o precio unitario fuera de rango válido en las líneas.';
      }
    }
  }

  return null;
}
