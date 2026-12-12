import type { Invoice } from './types';
import {
  FISCAL_ROUNDING_TOLERANCE,
  normalizeFiscalId,
} from './fiscal-domain';

// Algoritmo oficial de validación de NIF/NIE/CIF español
export function validarIdentificacionFiscal(identificador?: string): { valido: boolean; tipo: 'DNI/NIF' | 'NIE' | 'CIF' | 'VIES' | 'DESCONOCIDO'; mensaje: string } {
  if (!identificador || typeof identificador !== 'string') {
    return { valido: false, tipo: 'DESCONOCIDO', mensaje: 'Identificador vacío' };
  }

  const clean = normalizeFiscalId(identificador);
  if (!clean || clean.length < 8 || clean.length > 12) {
    return { valido: false, tipo: 'DESCONOCIDO', mensaje: 'Longitud de NIF/CIF incorrecta' };
  }

  const letrasDNI = 'TRWAGMYFPDXBNJZSQVHLCKE';

  // 1. DNI / NIF (8 números + 1 letra)
  const nifRegex = /^(\d{8})([A-Z])$/;
  const matchNif = clean.match(nifRegex);
  if (matchNif) {
    const num = parseInt(matchNif[1], 10);
    const letraEsperada = letrasDNI[num % 23];
    const valido = matchNif[2] === letraEsperada;
    return {
      valido,
      tipo: 'DNI/NIF',
      mensaje: valido ? 'NIF de persona física válido' : `Letra de control incorrecta (esperada: ${letraEsperada})`,
    };
  }

  // 2. NIE (X, Y o Z + 7 números + 1 letra)
  const nieRegex = /^([XYZ])(\d{7})([A-Z])$/;
  const matchNie = clean.match(nieRegex);
  if (matchNie) {
    const prefijos: Record<string, string> = { X: '0', Y: '1', Z: '2' };
    const numStr = prefijos[matchNie[1]] + matchNie[2];
    const num = parseInt(numStr, 10);
    const letraEsperada = letrasDNI[num % 23];
    const valido = matchNie[3] === letraEsperada;
    return {
      valido,
      tipo: 'NIE',
      mensaje: valido ? 'NIE de residente extranjero válido' : `Letra de control de NIE incorrecta (esperada: ${letraEsperada})`,
    };
  }

  // 3. CIF de personas jurídicas y entidades (Letra + 7 números + Carácter de control)
  // Letras: A, B, C, D, E, F, G, H, J, P, Q, R, S, U, V, W, N
  const cifRegex = /^([ABCDEFGHJPQRSUVWN])(\d{7})([0-9A-J])$/;
  const matchCif = clean.match(cifRegex);
  if (matchCif) {
    const letra = matchCif[1];
    const digits = matchCif[2];
    const control = matchCif[3];

    let sumPares = 0;
    let sumImpares = 0;

    for (let i = 0; i < 7; i++) {
      const d = parseInt(digits[i], 10);
      if (i % 2 === 0) {
        // Posiciones impares (índice 0, 2, 4, 6): se multiplican por 2 y se suman sus dígitos
        const mult = d * 2;
        sumImpares += mult < 10 ? mult : mult - 9;
      } else {
        // Posiciones pares (índice 1, 3, 5): se suman directamente
        sumPares += d;
      }
    }

    const sumaTotal = sumPares + sumImpares;
    const unidad = sumaTotal % 10;
    const digitoControl = unidad === 0 ? 0 : 10 - unidad;
    const letrasControl = 'JABCDEFGHI';
    const letraControlEsperada = letrasControl[digitoControl];

    // Criterio de tipo de control según letra inicial
    const soloNumeros = ['A', 'B', 'E', 'H'].includes(letra);
    const soloLetras = ['P', 'Q', 'R', 'S', 'W'].includes(letra);

    let valido = false;
    if (soloNumeros) {
      valido = control === String(digitoControl);
    } else if (soloLetras) {
      valido = control === letraControlEsperada;
    } else {
      valido = control === String(digitoControl) || control === letraControlEsperada;
    }

    return {
      valido,
      tipo: 'CIF',
      mensaje: valido ? `CIF societario válido (${letra})` : `Dígito/letra de control CIF incorrecto`,
    };
  }

  // 4. Operador intracomunitario europeo (VIES) - ej: IE..., DE..., FR...
  const viesRegex = /^[A-Z]{2}[0-9A-Z]{6,12}$/;
  if (viesRegex.test(clean)) {
    return {
      valido: true,
      tipo: 'VIES',
      mensaje: 'NIF/VAT de operador intracomunitario de la Unión Europea',
    };
  }

  return { valido: false, tipo: 'DESCONOCIDO', mensaje: 'Formato de NIF/CIF no reconocido' };
}

export interface FiscalAuditResult {
  score: number; // 0 - 100
  nivelRiesgo: 'bajo' | 'medio' | 'alto';
  cifEmisorValido: boolean;
  cifReceptorValido: boolean;
  tieneDatosTitular: boolean;
  matematicasCuadran: boolean;
  fechaValida: boolean;
  numeroValido: boolean;
  checklist: Array<{ titulo: string; cumple: boolean; detalle: string }>;
  advertencias: string[];
  recomendacionGestor: string;
}

export function auditInvoiceLegality(invoice: Partial<Invoice>, titularCif?: string): FiscalAuditResult {
  const checklist: Array<{ titulo: string; cumple: boolean; detalle: string }> = [];
  const advertencias: string[] = [];
  let score = 100;

  // 1. Identificación Emisor
  const valEmisor = validarIdentificacionFiscal(invoice.emisor_cif);
  const emisorNombreOk = Boolean(invoice.emisor_nombre && invoice.emisor_nombre.trim().length > 2);
  const cifEmisorValido = valEmisor.valido;

  checklist.push({
    titulo: 'Identificación Fiscal del Emisor (CIF/NIF)',
    cumple: cifEmisorValido && emisorNombreOk,
    detalle: cifEmisorValido 
      ? `${valEmisor.tipo}: ${invoice.emisor_cif} (${valEmisor.mensaje})` 
      : `Error: ${valEmisor.mensaje}`,
  });

  if (!cifEmisorValido) {
    score -= 30;
    advertencias.push(`El CIF/NIF del emisor (${invoice.emisor_cif || 'No consta'}) no cumple el algoritmo de verificación oficial.`);
  }

  // 2. Identificación Receptor / Titular
  let tieneDatosTitular = false;
  let cifReceptorValido = false;

  if (invoice.tipo === 'recibida') {
    // Para gastos: debe tener el CIF del usuario
    if (invoice.receptor_cif) {
      const valReceptor = validarIdentificacionFiscal(invoice.receptor_cif);
      cifReceptorValido = valReceptor.valido;
      if (titularCif) {
        const cleanTitular = normalizeFiscalId(titularCif);
        const cleanRec = normalizeFiscalId(invoice.receptor_cif);
        tieneDatosTitular = cleanTitular === cleanRec;
      } else {
        tieneDatosTitular = cifReceptorValido;
      }
    }

    checklist.push({
      titulo: 'Datos del Receptor / Destinatario (Tu NIF/CIF)',
      cumple: tieneDatosTitular,
      detalle: tieneDatosTitular
        ? `Factura completa con tu CIF (${invoice.receptor_cif}). Deducible en IVA e IRPF.`
        : invoice.receptor_cif
        ? `Consta NIF ${invoice.receptor_cif} pero no coincide con el CIF titular configurado.`
        : `Ticket simplificado: No figura tu CIF. Hacienda no permite deducir el IVA en el Modelo 303 sin factura rectificativa.`,
    });

    if (!tieneDatosTitular) {
      score -= 25;
      advertencias.push('Sin tu CIF como cliente, la AEAT rechaza la deducción del IVA en comprobaciones del Modelo 303.');
    }
  } else {
    // Para emitidas: debe constar nombre del cliente
    cifReceptorValido = Boolean(invoice.receptor_nombre && invoice.receptor_nombre.trim().length > 1);
    checklist.push({
      titulo: 'Datos del Cliente Receptor',
      cumple: cifReceptorValido,
      detalle: cifReceptorValido ? `Cliente: ${invoice.receptor_nombre}` : 'Falta el nombre o razón social del cliente.',
    });
    if (!cifReceptorValido) score -= 20;
  }

  // 3. Numeración y Serie
  const numeroValido = Boolean(invoice.numero_factura && invoice.numero_factura.trim().length > 0 && invoice.numero_factura !== 'S/N');
  checklist.push({
    titulo: 'Número de Factura o Serie Correlativa',
    cumple: numeroValido,
    detalle: numeroValido ? `Nº ${invoice.numero_factura}` : 'Falta el número identificador o código de factura.',
  });
  if (!numeroValido) {
    score -= 15;
    advertencias.push('El RD 1619/2012 exige una serie y numeración correlativa identificativa.');
  }

  // 4. Fecha de expedición
  const fechaValida = Boolean(invoice.fecha && /^\d{4}-\d{2}-\d{2}$/.test(invoice.fecha));
  checklist.push({
    titulo: 'Fecha de Expedición Legal',
    cumple: fechaValida,
    detalle: fechaValida ? `Fecha: ${invoice.fecha}` : 'Fecha no especificada o con formato incorrecto.',
  });
  if (!fechaValida) {
    score -= 15;
    advertencias.push('La fecha de devengo o expedición es obligatoria por ley.');
  }

  // 5. Cuadre Matemático (Base + IVA - IRPF = Total)
  const base = Number(invoice.base_imponible || 0);
  const cuotaIva = Number(invoice.cuota_iva || 0);
  const cuotaIrpf = Number(invoice.cuota_irpf || 0);
  const total = Number(invoice.total || 0);

  const totalCalculado = Number((base + cuotaIva - cuotaIrpf).toFixed(2));
  const diffMatematica = Math.abs(total - totalCalculado);
  const matematicasCuadran = diffMatematica <= FISCAL_ROUNDING_TOLERANCE; // Margen de 5 céntimos por redondeos

  checklist.push({
    titulo: 'Cuadre Tributario (Base + IVA - IRPF = Total)',
    cumple: matematicasCuadran,
    detalle: matematicasCuadran
      ? `Cuadre exacto: ${base.toFixed(2)} + ${cuotaIva.toFixed(2)} - ${cuotaIrpf.toFixed(2)} = ${total.toFixed(2)} €`
      : `Descuadre de ${diffMatematica.toFixed(2)} € detectado entre el total declarado y la suma impositiva.`,
  });

  if (!matematicasCuadran) {
    score -= 20;
    advertencias.push(`Existe un descuadre matemático de ${diffMatematica.toFixed(2)} € en el cálculo de impuestos.`);
  }

  // 6. Nivel de Riesgo Global
  score = Math.max(0, Math.min(100, score));
  let nivelRiesgo: 'bajo' | 'medio' | 'alto' = 'bajo';
  let recomendacionGestor = 'Documento plenamente deducible y respaldado ante una inspección o comprobación de la AEAT.';

  if (score < 60) {
    nivelRiesgo = 'alto';
    recomendacionGestor = 'Riesgo alto: Solicita urgentemente al proveedor una factura rectificativa o canje con todos los datos fiscales antes de presentar el trimestre.';
  } else if (score < 85) {
    nivelRiesgo = 'medio';
    recomendacionGestor = 'Riesgo medio: Si es un ticket simplificado, computará como gasto deducible en el IRPF pero no podrás deducir la cuota de IVA en el Modelo 303.';
  }

  return {
    score,
    nivelRiesgo,
    cifEmisorValido,
    cifReceptorValido,
    tieneDatosTitular,
    matematicasCuadran,
    fechaValida,
    numeroValido,
    checklist,
    advertencias,
    recomendacionGestor,
  };
}
