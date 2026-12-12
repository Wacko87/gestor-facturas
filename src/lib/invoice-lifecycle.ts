import { registerInvoiceLifecycleHooks } from './db/invoices';
import { rechainVeriFactuLedger, sealInvoiceWithVeriFactu } from './verifactu';

let installed = false;

/**
 * Wires VeriFactu sealing and ledger rechaining above the persistence layer,
 * eliminating any circular dependency inside `src/lib/db/invoices.ts`.
 */
export function installVeriFactuLifecycleHooks(): void {
  if (installed) return;
  installed = true;

  registerInvoiceLifecycleHooks({
    onInvoiceCreated(invoice) {
      if (invoice.tipo !== 'emitida' || invoice.verifactu_estado === 'borrador') return;
      try {
        sealInvoiceWithVeriFactu(invoice.id);
      } catch (vfErr) {
        console.warn('Aviso al sellar VeriFactu en createInvoice:', vfErr);
      }
    },
    onInvoiceUpdated(invoice, previous) {
      const affected = previous ?? invoice;
      if (affected.tipo !== 'emitida') return;
      try {
        rechainVeriFactuLedger();
      } catch (e: any) {
        console.warn('Advertencia reencadenando VeriFactu tras edición:', e?.message);
      }
    },
    onInvoiceDeleted(_invoiceId, previous) {
      if (previous && previous.tipo !== 'emitida') return;
      try {
        rechainVeriFactuLedger();
      } catch (e: any) {
        console.warn('Advertencia reencadenando VeriFactu tras eliminación:', e?.message);
      }
    },
  });
}
