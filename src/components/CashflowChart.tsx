'use client';

import React, { useState } from 'react';
import { TrendingUp, TrendingDown, Calendar } from 'lucide-react';

export interface MonthlyCashflowPoint {
  mes: number;
  label: string;
  ingresos: number;
  gastos: number;
  neto: number;
}

export interface QuarterlySummaryItem {
  trimestre: number;
  ingresos: number;
  gastos: number;
  iva_pagar: number;
  neto: number;
  num_facturas: number;
}

interface CashflowChartProps {
  year: number;
  data: MonthlyCashflowPoint[];
  quarterly?: QuarterlySummaryItem[];
  selectedQuarter?: number;
  onSelectQuarter?: (q: number) => void;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return d;
}

export default function CashflowChart({
  year,
  data,
  quarterly = [],
  selectedQuarter = 0,
  onSelectQuarter,
}: CashflowChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const safeData = data.length > 0 ? data : [];
  const maxVal = Math.max(
    100,
    ...safeData.map((d) => Math.max(d.ingresos, d.gastos))
  );
  // Round ceiling to a clean step
  const stepCount = 4;
  const rawStep = maxVal / stepCount;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep || 1)));
  const niceStep = Math.ceil(rawStep / magnitude) * magnitude;
  const chartMax = niceStep * stepCount;

  const width = 680;
  const height = 230;
  const padLeft = 58;
  const padRight = 18;
  const padTop = 16;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const getX = (idx: number) =>
    safeData.length <= 1
      ? padLeft + plotW / 2
      : padLeft + (idx / (safeData.length - 1)) * plotW;

  const getY = (val: number) =>
    padTop + plotH - Math.max(0, Math.min(1, val / chartMax)) * plotH;

  const incomePoints = safeData.map((d, i) => ({ x: getX(i), y: getY(d.ingresos) }));
  const expensePoints = safeData.map((d, i) => ({ x: getX(i), y: getY(d.gastos) }));

  const incomeLine = buildSmoothPath(incomePoints);
  const expenseLine = buildSmoothPath(expensePoints);

  const baseLineY = padTop + plotH;
  const incomeArea =
    incomePoints.length > 0
      ? `${incomeLine} L ${incomePoints[incomePoints.length - 1].x} ${baseLineY} L ${incomePoints[0].x} ${baseLineY} Z`
      : '';
  const expenseArea =
    expensePoints.length > 0
      ? `${expenseLine} L ${expensePoints[expensePoints.length - 1].x} ${baseLineY} L ${expensePoints[0].x} ${baseLineY} Z`
      : '';

  const totalIngresos = safeData.reduce((acc, d) => acc + d.ingresos, 0);
  const totalGastos = safeData.reduce((acc, d) => acc + d.gastos, 0);

  const hoveredPoint = hoveredIdx !== null ? safeData[hoveredIdx] : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Dual-line Cashflow Chart (2/3 width) */}
      <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 flex flex-col justify-between">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">Flujo de Caja Mensual</h2>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                {year}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Evolución de ingresos emitidos frente a gastos recibidos (IVA incluido)
            </p>
          </div>

          <div className="flex items-center gap-4 text-xs font-semibold">
            <div className="flex items-center gap-1.5 text-slate-700">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
              <span>Ingresos</span>
              <span className="text-emerald-700 font-bold">
                ({totalIngresos.toLocaleString('es-ES', { maximumFractionDigits: 0 })} €)
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-700">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
              <span>Gastos</span>
              <span className="text-rose-600 font-bold">
                ({totalGastos.toLocaleString('es-ES', { maximumFractionDigits: 0 })} €)
              </span>
            </div>
          </div>
        </div>

        {/* SVG Chart Container */}
        <div className="relative w-full">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto overflow-visible select-none"
            onMouseLeave={() => setHoveredIdx(null)}
          >
            <defs>
              <linearGradient id="cfIncomeGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
              </linearGradient>
              <linearGradient id="cfExpenseGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.14" />
                <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Horizontal Grid Lines */}
            {Array.from({ length: stepCount + 1 }, (_, i) => {
              const val = (chartMax / stepCount) * i;
              const y = getY(val);
              return (
                <g key={i}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray={i === 0 ? undefined : '4 4'}
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 10}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    {val >= 1000 ? `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : `${val}`} €
                  </text>
                </g>
              );
            })}

            {/* Area Fills */}
            {expenseArea && <path d={expenseArea} fill="url(#cfExpenseGrad)" />}
            {incomeArea && <path d={incomeArea} fill="url(#cfIncomeGrad)" />}

            {/* Lines */}
            {expenseLine && (
              <path
                d={expenseLine}
                fill="none"
                stroke="#f43f5e"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            )}
            {incomeLine && (
              <path
                d={incomeLine}
                fill="none"
                stroke="#10b981"
                strokeWidth="3"
                strokeLinecap="round"
              />
            )}

            {/* Hover Guide Line */}
            {hoveredIdx !== null && incomePoints[hoveredIdx] && (
              <line
                x1={incomePoints[hoveredIdx].x}
                y1={padTop}
                x2={incomePoints[hoveredIdx].x}
                y2={baseLineY}
                stroke="#94a3b8"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
            )}

            {/* Data Points & Interactive Columns */}
            {safeData.map((d, i) => {
              const cx = getX(i);
              const iy = getY(d.ingresos);
              const ey = getY(d.gastos);
              const isHovered = hoveredIdx === i;
              const colW = safeData.length > 1 ? plotW / (safeData.length - 1) : plotW;

              return (
                <g key={d.mes}>
                  {/* X-axis label */}
                  <text
                    x={cx}
                    y={height - 8}
                    textAnchor="middle"
                    className={`text-[11px] font-medium ${
                      isHovered ? 'fill-slate-900 font-bold' : 'fill-slate-400'
                    }`}
                  >
                    {d.label}
                  </text>

                  {/* Dots */}
                  <circle
                    cx={cx}
                    cy={ey}
                    r={isHovered ? 5 : 3}
                    fill="#ffffff"
                    stroke="#f43f5e"
                    strokeWidth={isHovered ? 2.5 : 2}
                  />
                  <circle
                    cx={cx}
                    cy={iy}
                    r={isHovered ? 5.5 : 3.5}
                    fill="#ffffff"
                    stroke="#10b981"
                    strokeWidth={isHovered ? 3 : 2.5}
                  />

                  {/* Invisible hover hit area */}
                  <rect
                    x={cx - colW / 2}
                    y={padTop}
                    width={colW}
                    height={plotH + padBottom}
                    fill="transparent"
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(i)}
                  />
                </g>
              );
            })}
          </svg>

          {/* Floating Tooltip */}
          {hoveredPoint && hoveredIdx !== null && (
            <div
              className="pointer-events-none absolute top-2 bg-slate-900/95 text-white rounded-xl px-3.5 py-2.5 shadow-xl border border-slate-700 text-xs z-20 min-w-[175px]"
              style={{
                left: hoveredIdx > 7 ? 'auto' : `calc(${(hoveredIdx / 11) * 72}% + 48px)`,
                right: hoveredIdx > 7 ? '16px' : 'auto',
              }}
            >
              <div className="font-bold text-slate-200 mb-1.5 border-b border-slate-700 pb-1">
                {hoveredPoint.label} {year}
              </div>
              <div className="flex items-center justify-between gap-4 text-emerald-400">
                <span className="flex items-center gap-1">
                  <TrendingUp className="w-3 h-3" /> Ingresos:
                </span>
                <span className="font-mono font-bold">
                  {hoveredPoint.ingresos.toLocaleString('es-ES', { minimumFractionDigits: 2 })} €
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 text-rose-400 mt-0.5">
                <span className="flex items-center gap-1">
                  <TrendingDown className="w-3 h-3" /> Gastos:
                </span>
                <span className="font-mono font-bold">
                  {hoveredPoint.gastos.toLocaleString('es-ES', { minimumFractionDigits: 2 })} €
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 text-slate-200 mt-1 pt-1 border-t border-slate-700/80">
                <span>Balance:</span>
                <span className={`font-mono font-bold ${hoveredPoint.neto >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {hoveredPoint.neto >= 0 ? '+' : ''}
                  {hoveredPoint.neto.toLocaleString('es-ES', { minimumFractionDigits: 2 })} €
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Quarterly Tax & Net Summary Card (1/3 width, like Design 2) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-600" />
              Previsión Trimestral
            </h3>
            <span className="text-[11px] font-semibold text-slate-400">{year}</span>
          </div>

          <div className="space-y-2">
            {quarterly.map((q) => {
              const isSelected = selectedQuarter === q.trimestre;
              return (
                <button
                  key={q.trimestre}
                  type="button"
                  onClick={() => onSelectQuarter && onSelectQuarter(q.trimestre)}
                  className={`w-full text-left p-2.5 rounded-xl border transition-all flex items-center justify-between cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-50/80 border-emerald-300 shadow-xs'
                      : 'bg-slate-50/70 hover:bg-slate-100/80 border-slate-200/70'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`text-xs font-bold ${isSelected ? 'text-emerald-800' : 'text-slate-800'}`}>
                        {q.trimestre}T {year}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        ({q.num_facturas} fact.)
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      IVA: <strong className={q.iva_pagar > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                        {q.iva_pagar.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                      </strong>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Neto</span>
                    <span className={`text-xs font-mono font-bold ${q.neto >= 0 ? 'text-slate-900' : 'text-rose-600'}`}>
                      {q.neto.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <p className="text-[10px] text-slate-400 mt-3 pt-2.5 border-t border-slate-100">
          Haz clic en cualquier trimestre para filtrar el Dashboard.
        </p>
      </div>
    </div>
  );
}
