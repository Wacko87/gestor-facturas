import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import fs from 'fs';
import * as archiverModule from 'archiver';
import { PassThrough } from 'stream';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';
import { getAllInvoices, getQuarterStats, getSettings, calculateInvoicesStats } from '@/lib/db';
import { 
  generateGestoriaExcel, 
  generateContaSolIVR, 
  generateContaSolIVS, 
  generateContaSolWorkbook, 
  generateContaSolInstructionsTxt 
} from '@/lib/excel';

function createZipArchive(options?: any) {
  const mod: any = archiverModule;
  if (typeof mod.ZipArchive === 'function') {
    return new mod.ZipArchive(options);
  }
  if (typeof mod.default === 'function') {
    return mod.default('zip', options);
  }
  if (typeof mod === 'function') {
    return mod('zip', options);
  }
  throw new Error('No se pudo inicializar ZipArchive');
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const idsParam = searchParams.get('ids');
    const ids = idsParam 
      ? idsParam.split(',').map((n) => parseInt(n.trim(), 10)).filter((n) => !isNaN(n))
      : undefined;
    const isCustomSelection = Array.isArray(ids) && ids.length > 0;

    const ano = searchParams.get('ano') ? Number(searchParams.get('ano')) : new Date().getFullYear();
    const trimestre = searchParams.get('trimestre') ? Number(searchParams.get('trimestre')) : 0;

    const emitidas = isCustomSelection
      ? getAllInvoices({ ids, tipo: 'emitida' })
      : getAllInvoices({ tipo: 'emitida', ano, trimestre });

    const recibidas = isCustomSelection
      ? getAllInvoices({ ids, tipo: 'recibida' })
      : getAllInvoices({ tipo: 'recibida', ano, trimestre });

    const stats = isCustomSelection
      ? calculateInvoicesStats([...emitidas, ...recibidas], ano, trimestre)
      : getQuarterStats(ano, trimestre);

    const settings = getSettings();

    // 1. Generate Excel Workbook
    const excelBuffer = generateGestoriaExcel(emitidas, recibidas, stats, trimestre, ano);

    // 2. Setup Archiver ZIP stream
    const archive = createZipArchive({ zlib: { level: 9 } });
    const passThrough = new PassThrough();
    archive.pipe(passThrough);

    // Add Excel to root of zip
    const excelFileName = isCustomSelection
      ? `Libro_Registro_Facturas_Seleccionadas_${new Date().toISOString().split('T')[0]}.xlsx`
      : trimestre === 0
        ? `Libro_Registro_Facturas_Anual_${ano}.xlsx`
        : `Libro_Registro_Facturas_${ano}_T${trimestre}.xlsx`;
    archive.append(excelBuffer, { name: excelFileName });

    // Archivos adicionales preparados para ContaSOL (Software DELSOL)
    const contasolIVRBuffer = generateContaSolIVR(emitidas);
    const contasolIVSBuffer = generateContaSolIVS(recibidas);
    const contasolWorkbookBuffer = generateContaSolWorkbook(emitidas, recibidas);
    const contasolInstructions = generateContaSolInstructionsTxt(ano, trimestre);

    archive.append(contasolIVRBuffer, { name: 'ContaSOL/IVR.xlsx' });
    archive.append(contasolIVSBuffer, { name: 'ContaSOL/IVS.xlsx' });
    archive.append(contasolWorkbookBuffer, { 
      name: `ContaSOL/ContaSOL_Libros_IVA_${isCustomSelection ? 'Seleccionadas' : (trimestre === 0 ? `Anual_${ano}` : `${ano}_T${trimestre}`)}.xlsx` 
    });
    archive.append(contasolInstructions, { name: 'ContaSOL/INSTRUCCIONES_IMPORTACION_CONTASOL.txt' });

    // Helper to sanitize filename
    const cleanStr = (s: string) => (s || '').replace(/[\/\\?%*:|"<>]/g, '_').trim();

    // Verificación estricta de límites de directorio (sandbox)
    const storageDir = path.resolve(process.cwd(), 'storage');
    const uploadsDir = path.resolve(process.cwd(), 'uploads');
    const isInsideAllowedDir = (p: string) => {
      try {
        const resolved = path.resolve(p);
        return resolved.startsWith(storageDir) || resolved.startsWith(uploadsDir);
      } catch {
        return false;
      }
    };

    // 3. Add Facturas Emitidas
    for (const inv of emitidas) {
      if (inv.archivo_ruta) {
        const fullPath = path.isAbsolute(inv.archivo_ruta) ? inv.archivo_ruta : path.join(process.cwd(), inv.archivo_ruta);
        if (isInsideAllowedDir(fullPath) && fs.existsSync(fullPath)) {
          const ext = path.extname(fullPath) || '.pdf';
          const normalizedName = `${cleanStr(inv.fecha)}_${cleanStr(inv.receptor_cif || 'SIN_CIF')}_${cleanStr(inv.numero_factura)}_${cleanStr(inv.receptor_nombre || 'Cliente')}${ext}`;
          archive.file(fullPath, { name: `01_Facturas_Emitidas_Ingresos/${normalizedName}` });
        }
      }
    }

    // 4. Add Facturas Recibidas
    for (const inv of recibidas) {
      if (inv.archivo_ruta) {
        const fullPath = path.isAbsolute(inv.archivo_ruta) ? inv.archivo_ruta : path.join(process.cwd(), inv.archivo_ruta);
        if (isInsideAllowedDir(fullPath) && fs.existsSync(fullPath)) {
          const ext = path.extname(fullPath) || '.pdf';
          const normalizedName = `${cleanStr(inv.fecha)}_${cleanStr(inv.emisor_cif)}_${cleanStr(inv.numero_factura)}_${cleanStr(inv.emisor_nombre)}${ext}`;
          archive.file(fullPath, { name: `02_Facturas_Recibidas_Gastos/${normalizedName}` });
        }
      }
    }

    // 5. Add text summary for Gestor
    const txtSummary = `========================================================
PAQUETE DE FACTURAS PARA ASESORÍA / GESTORÍA
========================================================
Titular: ${settings.nombre_titular || 'Autónomo / Empresa'}
CIF/NIF: ${settings.cif_titular || '-'}
Periodo / Selección: ${isCustomSelection ? `Selección Personalizada de ${emitidas.length + recibidas.length} Facturas` : (trimestre === 0 ? `Ejercicio Completo ${ano}` : `${ano} - Trimestre ${trimestre} (T${trimestre})`)}
Generado el: ${new Date().toLocaleString('es-ES')}

--------------------------------------------------------
1. VENTAS / INGRESOS (Facturas Emitidas)
--------------------------------------------------------
- Total Facturas Emitidas: ${stats.num_emitidas}
- Base Imponible Total:    ${stats.total_ingresos_base.toFixed(2)} €
- IVA Repercutido Cobrado: ${stats.total_ingresos_iva.toFixed(2)} €
- Retenciones IRPF:        ${stats.total_ingresos_irpf.toFixed(2)} €
- Total Facturado:         ${stats.total_ingresos_total.toFixed(2)} €

--------------------------------------------------------
2. COMPRAS / GASTOS (Facturas Recibidas)
--------------------------------------------------------
- Total Facturas Recibidas: ${stats.num_recibidas}
- Base Imponible Total:     ${stats.total_gastos_base.toFixed(2)} €
- IVA Soportado Deducible:  ${stats.total_gastos_iva.toFixed(2)} €
- Retenciones Practicadas:  ${stats.total_gastos_irpf.toFixed(2)} €
- Total Gastos:             ${stats.total_gastos_total.toFixed(2)} €

--------------------------------------------------------
3. LIQUIDACIÓN ESTIMADA
--------------------------------------------------------
- Resultado Neto del Periodo: ${stats.resultado_neto.toFixed(2)} €
- Balance IVA (Modelo 303):   ${stats.balance_iva.toFixed(2)} €
  (${stats.balance_iva > 0 ? 'A INGRESAR / A PAGAR' : stats.balance_iva < 0 ? 'A COMPENSAR / A FAVOR' : 'SALDO CERO'})

--------------------------------------------------------
CONTENIDO DEL PAQUETE:
- ${excelFileName} (Libro oficial de registro contable con hojas de Ingresos, Gastos y Resumen)
- Carpeta 'ContaSOL/':
  * IVR.xlsx (IVA Repercutido / Facturas Emitidas listo para importar en ContaSOL)
  * IVS.xlsx (IVA Soportado / Facturas Recibidas listo para importar en ContaSOL)
  * ContaSOL_Libros_IVA_${isCustomSelection ? 'Seleccionadas' : (trimestre === 0 ? `Anual_${ano}` : `${ano}_T${trimestre}`)}.xlsx (Libro conjunto)
  * INSTRUCCIONES_IMPORTACION_CONTASOL.txt (Guía paso a paso para la asesoría)
- Carpeta '01_Facturas_Emitidas_Ingresos/' (Todos los justificantes PDF con nomenclatura estándar)
- Carpeta '02_Facturas_Recibidas_Gastos/' (Todos los justificantes PDF con nomenclatura estándar)
========================================================
`;
    archive.append(txtSummary, { name: 'Resumen_Fiscal_Asesoria.txt' });

    // Finalize the archive (do not await, it streams)
    archive.finalize();

    const zipFilename = isCustomSelection
      ? `Paquete_Facturas_Seleccionadas_${new Date().toISOString().split('T')[0]}_(${emitidas.length + recibidas.length}_facturas).zip`
      : trimestre === 0
        ? `Paquete_Fiscal_Asesoria_Anual_${ano}.zip`
        : `Paquete_Fiscal_Asesoria_${ano}_T${trimestre}.zip`;

    // Convert PassThrough stream into web ReadableStream
    const readable = new ReadableStream({
      start(controller) {
        passThrough.on('data', (chunk) => controller.enqueue(chunk));
        passThrough.on('end', () => controller.close());
        passThrough.on('error', (err) => controller.error(err));
      },
    });

    return new NextResponse(readable, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${zipFilename}"`,
      },
    });
  } catch (error: any) {
    console.error('Error generando ZIP:', error);
    return NextResponse.json({ success: false, error: safeErrorMessage(error, 'Error interno al generar el ZIP.') }, { status: 500 });
  }
}
