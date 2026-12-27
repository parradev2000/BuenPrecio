import { COST_ITEM_TYPE_LABELS, COST_SHEET_STATUS_LABELS } from '@buenprecio/shared';
import type { CostSheet, CostSheetItem } from '../schema.js';

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  // Evita inyección de fórmulas al abrir el CSV en hojas de cálculo.
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
  if (/[";\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function row(values: Array<string | number | null | undefined>): string {
  return values.map(csvCell).join(';');
}

/** CSV de la ficha con BOM UTF-8 y separador `;` para abrir correctamente en Excel (es-CU). */
export function buildCostSheetCsv(
  sheet: CostSheet,
  items: CostSheetItem[],
  itemName?: string | null,
): string {
  const lines: string[] = [];
  lines.push(row(['Ficha de costos y gastos', sheet.name]));
  lines.push(row(['Versión', sheet.version, 'Estado', COST_SHEET_STATUS_LABELS[sheet.status]]));
  lines.push(row(['Producto vinculado', itemName ?? '']));
  lines.push(row(['Fecha de cálculo', sheet.calculationDate]));
  lines.push(row(['Última revisión', sheet.lastReviewDate ?? '']));
  lines.push(row(['Próxima revisión', sheet.nextReviewDate]));
  lines.push(row(['Referencia normativa', sheet.normativeReference ?? '']));
  lines.push(row(['Cantidad producida', sheet.outputQuantity]));
  lines.push(row(['Moneda base', 'CUP']));
  lines.push('');
  lines.push(
    row([
      'Tipo',
      'Ítem',
      'Unidad',
      'Cantidad',
      'Merma %',
      'Moneda',
      'Costo unitario original',
      'Tasa de cambio',
      'Fuente de la tasa',
      'Costo unitario CUP',
      'Total CUP',
      'Notas del proveedor',
    ]),
  );
  for (const item of items) {
    lines.push(
      row([
        COST_ITEM_TYPE_LABELS[item.type],
        item.name,
        item.unitMeasure ?? '',
        item.quantity,
        item.wastePct,
        item.currencyOriginal,
        item.unitCostOriginal,
        item.currencyOriginal === 'CUP' ? '1' : item.exchangeRateSnapshot,
        item.exchangeRateSource ?? '',
        item.unitCostCup,
        item.totalCost,
        item.supplierNotes ?? '',
      ]),
    );
  }
  lines.push('');
  lines.push(row(['Resumen', 'Importe CUP']));
  lines.push(row(['Costos directos', sheet.totalDirectCost]));
  lines.push(row(['Costos indirectos', sheet.totalIndirectCost]));
  lines.push(row(['Tributos incorporados al costo', sheet.totalTributes]));
  lines.push(row(['Costo total', sheet.totalCost]));
  lines.push(row(['Costo unitario', sheet.unitCost]));
  lines.push(row(['Margen deseado %', sheet.desiredMarginPct]));
  lines.push(row(['Precio de venta sugerido', sheet.suggestedPrice]));
  if (sheet.notes) {
    lines.push('');
    lines.push(row(['Notas', sheet.notes]));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
