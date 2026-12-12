import { getDb } from './connection';
import type {
  Invoice,
  QuarterStats,
  FiscalHucha,
  CalendarInvoiceEvent,
  SubscriptionPriceAlert,
  YearOverYearComparison,
} from '../types';

// ----------------------------------------------------
// Quarterly stats
// ----------------------------------------------------

export function getQuarterStats(ano: number, trimestre?: number): QuarterStats {
  const db = getDb();

  let whereClause = 'WHERE ano = ?';
  const params: any[] = [ano];
  if (trimestre && trimestre > 0) {
    whereClause += ' AND trimestre = ?';
    params.push(trimestre);
  }

  const emitidas = db.prepare(`
    SELECT
      COUNT(*) as count,
      COALESCE(SUM(base_imponible), 0) as total_base,
      COALESCE(SUM(cuota_iva), 0) as total_iva,
      COALESCE(SUM(cuota_irpf), 0) as total_irpf,
      COALESCE(SUM(total), 0) as total_total
    FROM invoices
    ${whereClause} AND tipo = 'emitida'
  `).get(...params) as any;

  const recibidas = db.prepare(`
    SELECT
      COUNT(*) as count,
      COALESCE(SUM(base_imponible), 0) as total_base,
      COALESCE(SUM(cuota_iva), 0) as total_iva,
      COALESCE(SUM(cuota_irpf), 0) as total_irpf,
      COALESCE(SUM(total), 0) as total_total
    FROM invoices
    ${whereClause} AND tipo = 'recibida'
  `).get(...params) as any;

  const statusCounts = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN informada_asesoria = 1 THEN 1 ELSE 0 END), 0) as informadas,
      COALESCE(SUM(CASE WHEN informada_asesoria = 0 OR informada_asesoria IS NULL THEN 1 ELSE 0 END), 0) as pendientes,
      COALESCE(SUM(CASE WHEN tipo = 'recibida' AND impresa = 1 THEN 1 ELSE 0 END), 0) as impresas,
      COALESCE(SUM(CASE WHEN tipo = 'recibida' AND (impresa = 0 OR impresa IS NULL) THEN 1 ELSE 0 END), 0) as pendientes_imprimir
    FROM invoices
    ${whereClause}
  `).get(...params) as any;

  const total_ingresos_base = Number(emitidas.total_base || 0);
  const total_ingresos_iva = Number(emitidas.total_iva || 0);
  const total_ingresos_irpf = Number(emitidas.total_irpf || 0);
  const total_ingresos_total = Number(emitidas.total_total || 0);

  const total_gastos_base = Number(recibidas.total_base || 0);
  const total_gastos_iva = Number(recibidas.total_iva || 0);
  const total_gastos_irpf = Number(recibidas.total_irpf || 0);
  const total_gastos_total = Number(recibidas.total_total || 0);

  return {
    trimestre: trimestre || 0,
    ano,
    total_ingresos_base,
    total_ingresos_iva,
    total_ingresos_irpf,
    total_ingresos_total,
    num_emitidas: Number(emitidas.count || 0),
    total_gastos_base,
    total_gastos_iva,
    total_gastos_irpf,
    total_gastos_total,
    num_recibidas: Number(recibidas.count || 0),
    num_informadas: Number(statusCounts?.informadas || 0),
    num_pendientes: Number(statusCounts?.pendientes || 0),
    num_impresas: Number(statusCounts?.impresas || 0),
    num_pendientes_imprimir: Number(statusCounts?.pendientes_imprimir || 0),
    balance_iva: Number((total_ingresos_iva - total_gastos_iva).toFixed(2)),
    resultado_neto: Number((total_ingresos_base - total_gastos_base).toFixed(2)),
  };
}

export function calculateInvoicesStats(invoices: Invoice[], ano?: number, trimestre?: number): QuarterStats {
  const emitidas = invoices.filter((i) => i.tipo === 'emitida');
  const recibidas = invoices.filter((i) => i.tipo === 'recibida');

  const total_ingresos_base = Number(emitidas.reduce((sum, i) => sum + (Number(i.base_imponible) || 0), 0).toFixed(2));
  const total_ingresos_iva = Number(emitidas.reduce((sum, i) => sum + (Number(i.cuota_iva) || 0), 0).toFixed(2));
  const total_ingresos_irpf = Number(emitidas.reduce((sum, i) => sum + (Number(i.cuota_irpf) || 0), 0).toFixed(2));
  const total_ingresos_total = Number(emitidas.reduce((sum, i) => sum + (Number(i.total) || 0), 0).toFixed(2));

  const total_gastos_base = Number(recibidas.reduce((sum, i) => sum + (Number(i.base_imponible) || 0), 0).toFixed(2));
  const total_gastos_iva = Number(recibidas.reduce((sum, i) => sum + (Number(i.cuota_iva) || 0), 0).toFixed(2));
  const total_gastos_irpf = Number(recibidas.reduce((sum, i) => sum + (Number(i.cuota_irpf) || 0), 0).toFixed(2));
  const total_gastos_total = Number(recibidas.reduce((sum, i) => sum + (Number(i.total) || 0), 0).toFixed(2));

  const num_informadas = invoices.filter((i) => i.informada_asesoria === 1).length;
  const num_pendientes = invoices.filter((i) => !i.informada_asesoria).length;
  const num_impresas = recibidas.filter((i) => i.impresa === 1).length;
  const num_pendientes_imprimir = recibidas.filter((i) => !i.impresa).length;

  return {
    trimestre: trimestre || 0,
    ano: ano || (invoices[0]?.ano || new Date().getFullYear()),
    total_ingresos_base,
    total_ingresos_iva,
    total_ingresos_irpf,
    total_ingresos_total,
    num_emitidas: emitidas.length,
    total_gastos_base,
    total_gastos_iva,
    total_gastos_irpf,
    total_gastos_total,
    num_recibidas: recibidas.length,
    num_informadas,
    num_pendientes,
    num_impresas,
    num_pendientes_imprimir,
    balance_iva: Number((total_ingresos_iva - total_gastos_iva).toFixed(2)),
    resultado_neto: Number((total_ingresos_base - total_gastos_base).toFixed(2)),
  };
}

// ----------------------------------------------------
// Hucha de Hacienda
// ----------------------------------------------------

export function getHuchaFiscal(ano: number, trimestre?: number): FiscalHucha {
  const db = getDb();
  let where = 'WHERE ano = ?';
  const params: any[] = [ano];
  if (trimestre && trimestre > 0) {
    where += ' AND trimestre = ?';
    params.push(trimestre);
  }

  // IVA Repercutido (ventas)
  const emitidas = db.prepare(`
    SELECT
      COALESCE(SUM(base_imponible), 0) as base,
      COALESCE(SUM(cuota_iva), 0) as iva,
      COALESCE(SUM(cuota_irpf), 0) as irpf,
      COALESCE(SUM(total), 0) as total
    FROM invoices ${where} AND tipo = 'emitida'
  `).get(...params) as any;

  // IVA Soportado DEDUCIBLE (compras donde deducibilidad != 'ticket_simplificado')
  const recibidasDeducibles = db.prepare(`
    SELECT
      COALESCE(SUM(base_imponible), 0) as base,
      COALESCE(SUM(cuota_iva), 0) as iva
    FROM invoices ${where} AND tipo = 'recibida' AND (deducibilidad IS NULL OR deducibilidad != 'ticket_simplificado')
  `).get(...params) as any;

  // Gastos totales (incluyendo tickets que son deducibles en IRPF)
  const recibidasTotal = db.prepare(`
    SELECT
      COALESCE(SUM(base_imponible), 0) as base,
      COALESCE(SUM(total), 0) as total
    FROM invoices ${where} AND tipo = 'recibida'
  `).get(...params) as any;

  const total_facturado_neto = Number(emitidas.base || 0);
  const iva_repercutido = Number(emitidas.iva || 0);
  const iva_soportado_deducible = Number(recibidasDeducibles.iva || 0);
  const irpf_retenido_ventas = Number(emitidas.irpf || 0);

  // Reserva IVA (Modelo 303: si repercutido > soportado, hay que reservarlo íntegro)
  const balance_iva = iva_repercutido - iva_soportado_deducible;
  const reserva_iva = Math.max(0, Number(balance_iva.toFixed(2)));

  // Rendimiento neto para IRPF = Base Ingresos - Base Gastos
  const rendimiento_neto = total_facturado_neto - Number(recibidasTotal.base || 0);
  // Estimación Modelo 130: 20% del rendimiento neto menos retenciones en factura
  const pago_fraccionado_irpf = rendimiento_neto > 0 ? (rendimiento_neto * 0.20) - irpf_retenido_ventas : 0;
  const reserva_irpf = Math.max(0, Number(pago_fraccionado_irpf.toFixed(2)));

  const total_reserva_hacienda = Number((reserva_iva + reserva_irpf).toFixed(2));

  // Dinero real disponible = Cobros netos - Pagos reales - Hucha fiscal
  const cobrado_real = Number(emitidas.total || 0);
  const pagado_real = Number(recibidasTotal.total || 0);
  const dinero_disponible_real = Number((cobrado_real - pagado_real - total_reserva_hacienda).toFixed(2));

  return {
    total_facturado_neto,
    reserva_iva,
    reserva_irpf,
    total_reserva_hacienda,
    dinero_disponible_real,
  };
}

// ----------------------------------------------------
// Calendar (Cobros vs Pagos)
// ----------------------------------------------------

export function getCalendarEvents(tipo?: 'emitida' | 'recibida', ano?: number, mes?: number): CalendarInvoiceEvent[] {
  const db = getDb();
  let sql = 'SELECT * FROM invoices WHERE 1=1';
  const params: any[] = [];

  if (tipo) {
    sql += ' AND tipo = ?';
    params.push(tipo);
  }

  if (ano) {
    sql += " AND (ano = ? OR strftime('%Y', fecha_vencimiento) = ?)";
    params.push(ano, String(ano));
  }

  if (mes && mes > 0) {
    const mesStr = mes < 10 ? `0${mes}` : `${mes}`;
    sql += " AND strftime('%m', COALESCE(fecha_vencimiento, fecha)) = ?";
    params.push(mesStr);
  }

  sql += ' ORDER BY COALESCE(fecha_vencimiento, fecha) ASC';

  const rows = db.prepare(sql).all(...params) as Invoice[];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return rows.map((inv) => {
    const dueStr = inv.fecha_vencimiento || inv.fecha;
    const dueDate = new Date(dueStr);
    dueDate.setHours(0, 0, 0, 0);

    const diffTime = dueDate.getTime() - today.getTime();
    const dias_restantes = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    const vencida = dias_restantes < 0 && inv.estado_pago === 'pendiente';

    return {
      id: inv.id,
      tipo: inv.tipo,
      numero_factura: inv.numero_factura,
      contraparte: inv.tipo === 'emitida' ? (inv.receptor_nombre || 'Cliente Final') : inv.emisor_nombre,
      cif: inv.tipo === 'emitida' ? (inv.receptor_cif || '-') : inv.emisor_cif,
      fecha_emision: inv.fecha,
      fecha_vencimiento: dueStr,
      total: inv.total,
      estado_pago: inv.estado_pago,
      dias_restantes,
      vencida,
    };
  });
}

// ----------------------------------------------------
// Business Intelligence & Analytics
// ----------------------------------------------------

export function getAnalyticsData(ano: number) {
  const db = getDb();

  // Categories breakdown
  const categoryExpenses = db.prepare(`
    SELECT
      categoria,
      COUNT(*) as count,
      COALESCE(SUM(base_imponible), 0) as total_base,
      COALESCE(SUM(total), 0) as total_gasto
    FROM invoices
    WHERE ano = ? AND tipo = 'recibida'
    GROUP BY categoria
    ORDER BY total_gasto DESC
  `).all(ano) as any[];

  // Quarterly comparison
  const quarterly = [1, 2, 3, 4].map((t) => {
    const stats = getQuarterStats(ano, t);
    return {
      trimestre: t,
      ingresos: stats.total_ingresos_base,
      gastos: stats.total_gastos_base,
      iva_pagar: stats.balance_iva,
      neto: stats.resultado_neto,
      num_facturas: stats.num_emitidas + stats.num_recibidas,
    };
  });

  // Top suppliers
  const topSuppliers = db.prepare(`
    SELECT
      emisor_nombre,
      emisor_cif,
      COUNT(*) as count,
      COALESCE(SUM(total), 0) as total_facturado
    FROM invoices
    WHERE ano = ? AND tipo = 'recibida'
    GROUP BY emisor_cif
    ORDER BY total_facturado DESC
    LIMIT 6
  `).all(ano) as any[];

  // Top clients
  const topClients = db.prepare(`
    SELECT
      COALESCE(receptor_nombre, 'Cliente General') as cliente,
      receptor_cif,
      COUNT(*) as count,
      COALESCE(SUM(total), 0) as total_ingreso
    FROM invoices
    WHERE ano = ? AND tipo = 'emitida'
    GROUP BY receptor_cif, receptor_nombre
    ORDER BY total_ingreso DESC
    LIMIT 6
  `).all(ano) as any[];

  // Deductibility audit summary
  const auditDeducibilidad = db.prepare(`
    SELECT
      COALESCE(deducibilidad, 'total') as status,
      COUNT(*) as count,
      COALESCE(SUM(cuota_iva), 0) as total_iva,
      COALESCE(SUM(total), 0) as total_importe
    FROM invoices
    WHERE ano = ? AND tipo = 'recibida'
    GROUP BY deducibilidad
  `).all(ano) as any[];

  // Monthly cashflow (1..12)
  const monthlyRows = db.prepare(`
    SELECT
      CAST(strftime('%m', fecha) AS INTEGER) as mes,
      tipo,
      COALESCE(SUM(total), 0) as total_importe
    FROM invoices
    WHERE ano = ? AND fecha IS NOT NULL AND length(fecha) >= 7
    GROUP BY mes, tipo
  `).all(ano) as Array<{ mes: number; tipo: string; total_importe: number }>;

  const monthLabels = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const monthlyMap = new Map<number, { ingresos: number; gastos: number }>();
  for (let m = 1; m <= 12; m++) {
    monthlyMap.set(m, { ingresos: 0, gastos: 0 });
  }
  for (const row of monthlyRows) {
    const entry = monthlyMap.get(row.mes);
    if (!entry) continue;
    if (row.tipo === 'emitida') entry.ingresos += Number(row.total_importe) || 0;
    else if (row.tipo === 'recibida') entry.gastos += Number(row.total_importe) || 0;
  }
  const monthlyCashflow = Array.from({ length: 12 }, (_, idx) => {
    const mes = idx + 1;
    const vals = monthlyMap.get(mes) || { ingresos: 0, gastos: 0 };
    return {
      mes,
      label: monthLabels[idx],
      ingresos: Number(vals.ingresos.toFixed(2)),
      gastos: Number(vals.gastos.toFixed(2)),
      neto: Number((vals.ingresos - vals.gastos).toFixed(2)),
    };
  });

  return {
    ano,
    categoryExpenses,
    quarterly,
    monthlyCashflow,
    topSuppliers,
    topClients,
    auditDeducibilidad,
  };
}

// ----------------------------------------------------
// Subscription & Recurring Services Price Alerts
// ----------------------------------------------------

export function getSubscriptionPriceAlerts(ano: number): SubscriptionPriceAlert[] {
  const db = getDb();

  // Find all distinct suppliers with multiple invoices in recent history
  const suppliers = db.prepare(`
    SELECT
      emisor_cif,
      emisor_nombre,
      categoria,
      COUNT(*) as total_facturas
    FROM invoices
    WHERE tipo = 'recibida'
    GROUP BY emisor_cif
    HAVING total_facturas >= 2
  `).all() as any[];

  const alerts: SubscriptionPriceAlert[] = [];

  for (const sup of suppliers) {
    const invoices = db.prepare(`
      SELECT id, numero_factura, fecha, total, categoria, emisor_nombre, emisor_cif
      FROM invoices
      WHERE tipo = 'recibida' AND emisor_cif = ?
      ORDER BY fecha DESC, id DESC
      LIMIT 2
    `).all(sup.emisor_cif) as Invoice[];

    if (invoices.length >= 2) {
      const latest = invoices[0];
      const previous = invoices[1];

      const diferencia_eur = Number((latest.total - previous.total).toFixed(2));
      const diferencia_pct = previous.total > 0
        ? Number(((diferencia_eur / previous.total) * 100).toFixed(1))
        : 0;

      alerts.push({
        emisor_nombre: latest.emisor_nombre,
        emisor_cif: latest.emisor_cif,
        categoria: latest.categoria,
        ultimo_total: latest.total,
        ultima_fecha: latest.fecha,
        ultimo_numero: latest.numero_factura,
        anterior_total: previous.total,
        anterior_fecha: previous.fecha,
        anterior_numero: previous.numero_factura,
        diferencia_eur,
        diferencia_pct,
        es_subida: diferencia_pct > 0.5,
        es_bajada: diferencia_pct < -0.5,
        num_facturas_historicas: sup.total_facturas,
      });
    }
  }

  // Sort by highest percentage increase first
  alerts.sort((a, b) => b.diferencia_pct - a.diferencia_pct);
  return alerts;
}

// ----------------------------------------------------
// Year over Year Comparison (YoY)
// ----------------------------------------------------

export function getYearOverYearComparison(anoActual: number, anoAnterior: number = anoActual - 1): YearOverYearComparison {
  const db = getDb();

  const statsActual = getQuarterStats(anoActual);
  const statsAnterior = getQuarterStats(anoAnterior);

  const calcDiffPct = (actual: number, anterior: number) => {
    if (anterior === 0) return actual > 0 ? 100 : 0;
    return Number((((actual - anterior) / Math.abs(anterior)) * 100).toFixed(1));
  };

  const ingresos_diff_pct = calcDiffPct(statsActual.total_ingresos_base, statsAnterior.total_ingresos_base);
  const gastos_diff_pct = calcDiffPct(statsActual.total_gastos_base, statsAnterior.total_gastos_base);
  const neto_diff_pct = calcDiffPct(statsActual.resultado_neto, statsAnterior.resultado_neto);

  // Compare quarters (1T, 2T, 3T, 4T)
  const trimestres = [1, 2, 3, 4].map((t) => {
    const act = getQuarterStats(anoActual, t);
    const ant = getQuarterStats(anoAnterior, t);
    return {
      trimestre: t,
      ingresos_actual: act.total_ingresos_base,
      ingresos_anterior: ant.total_ingresos_base,
      gastos_actual: act.total_gastos_base,
      gastos_anterior: ant.total_gastos_base,
      neto_actual: act.resultado_neto,
      neto_anterior: ant.resultado_neto,
    };
  });

  // Compare categories
  const categoriesActual = db.prepare(`
    SELECT categoria, COALESCE(SUM(total), 0) as total
    FROM invoices WHERE ano = ? AND tipo = 'recibida'
    GROUP BY categoria
  `).all(anoActual) as { categoria: string; total: number }[];

  const categoriesAnterior = db.prepare(`
    SELECT categoria, COALESCE(SUM(total), 0) as total
    FROM invoices WHERE ano = ? AND tipo = 'recibida'
    GROUP BY categoria
  `).all(anoAnterior) as { categoria: string; total: number }[];

  const mapAnterior: Record<string, number> = {};
  categoriesAnterior.forEach((c) => { mapAnterior[c.categoria] = c.total; });

  const allCategories = Array.from(new Set([
    ...categoriesActual.map((c) => c.categoria),
    ...categoriesAnterior.map((c) => c.categoria),
  ]));

  const categorias = allCategories.map((cat) => {
    const actual = categoriesActual.find((c) => c.categoria === cat)?.total || 0;
    const anterior = mapAnterior[cat] || 0;
    return {
      categoria: cat,
      total_actual: Number(actual.toFixed(2)),
      total_anterior: Number(anterior.toFixed(2)),
      diff_pct: calcDiffPct(actual, anterior),
    };
  });

  categorias.sort((a, b) => b.total_actual - a.total_actual);

  return {
    ano_actual: anoActual,
    ano_anterior: anoAnterior,
    ingresos_actual: statsActual.total_ingresos_base,
    ingresos_anterior: statsAnterior.total_ingresos_base,
    ingresos_diff_pct,
    gastos_actual: statsActual.total_gastos_base,
    gastos_anterior: statsAnterior.total_gastos_base,
    gastos_diff_pct,
    neto_actual: statsActual.resultado_neto,
    neto_anterior: statsAnterior.resultado_neto,
    neto_diff_pct,
    trimestres,
    categorias,
  };
}
