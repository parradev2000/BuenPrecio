import {
  COST_ITEM_TYPE_LABELS,
  COST_SHEET_STATUS_LABELS,
  formatAmount,
  formatPct,
  todayIso,
} from '@buenprecio/shared';
import type { CostSheet, CostSheetItem } from '../../schema.js';
import { createPdfBuilder } from './builder.js';

export type CostSheetPdfBusiness = {
  name: string;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
};

export type CostSheetPdfInput = {
  business: CostSheetPdfBusiness;
  sheet: CostSheet;
  items: CostSheetItem[];
  itemName?: string | null;
  generatedBy?: string | null;
  generatedAt?: Date;
};

export function formatDateTime(date: Date): string {
  return date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

export async function buildCostSheetPdf(input: CostSheetPdfInput): Promise<Uint8Array> {
  const { business, sheet, items } = input;
  const generatedAt = input.generatedAt ?? new Date();
  const pdf = await createPdfBuilder('Buen Precio · Ficha de Costos y Gastos');

  pdf.addTitle('Ficha de Costos y Gastos');
  pdf.addSubtitle(business.name);

  pdf.addHeading('Datos de la ficha');
  pdf.addKeyValue('Ficha', `${sheet.name} (versión ${sheet.version})`);
  pdf.addKeyValue('Estado', COST_SHEET_STATUS_LABELS[sheet.status]);
  pdf.addKeyValue('Producto vinculado', input.itemName ?? 'Sin producto vinculado');
  pdf.addKeyValue('Fecha de cálculo', sheet.calculationDate);
  pdf.addKeyValue('Última revisión', sheet.lastReviewDate ?? 'Sin revisión registrada');
  pdf.addKeyValue(
    'Próxima revisión',
    `${sheet.nextReviewDate} (cada ${sheet.reviewFrequencyMonths} meses)`,
  );
  pdf.addKeyValue('Referencia normativa', sheet.normativeReference || 'Resolución 148/2023');
  pdf.addKeyValue('Cantidad producida', `${formatAmount(sheet.outputQuantity)} unidades`);
  pdf.addKeyValue('Moneda de cálculo', 'CUP (peso cubano)');
  if (business.address) pdf.addKeyValue('Dirección', business.address);

  pdf.addHeading('Desglose de costos');
  pdf.addTable(
    [
      { header: 'Tipo', weight: 1.1 },
      { header: 'Ítem', weight: 1.7 },
      { header: 'Cant.', weight: 0.55, align: 'right' },
      { header: 'Unidad', weight: 0.55 },
      { header: 'Merma %', weight: 0.5, align: 'right' },
      { header: 'Moneda', weight: 0.5 },
      { header: 'Costo unit. orig.', weight: 0.75, align: 'right' },
      { header: 'Tasa', weight: 0.6, align: 'right' },
      { header: 'Costo unit. CUP', weight: 0.75, align: 'right' },
      { header: 'Total CUP', weight: 0.75, align: 'right' },
    ],
    items.map((item) => [
      COST_ITEM_TYPE_LABELS[item.type],
      item.name,
      formatAmount(item.quantity),
      item.unitMeasure ?? '-',
      formatAmount(item.wastePct),
      item.currencyOriginal,
      formatAmount(item.unitCostOriginal),
      item.currencyOriginal === 'CUP' ? '1.0000' : Number(item.exchangeRateSnapshot).toFixed(4),
      formatAmount(item.unitCostCup),
      formatAmount(item.totalCost),
    ]),
  );

  pdf.addHeading('Resumen de costos y precio sugerido');
  pdf.addKeyValue('Costos directos', `${formatAmount(sheet.totalDirectCost)} CUP`);
  pdf.addKeyValue('Costos indirectos', `${formatAmount(sheet.totalIndirectCost)} CUP`);
  pdf.addKeyValue('Tributos incorporados al costo', `${formatAmount(sheet.totalTributes)} CUP`);
  pdf.addKeyValue('Costo total', `${formatAmount(sheet.totalCost)} CUP`);
  pdf.addKeyValue('Costo unitario', `${formatAmount(sheet.unitCost)} CUP`);
  pdf.addKeyValue('Margen deseado', formatPct(sheet.desiredMarginPct));
  pdf.addKeyValue('Precio de venta sugerido', `${formatAmount(sheet.suggestedPrice)} CUP`);

  if (sheet.notes) {
    pdf.addHeading('Notas');
    pdf.addParagraph(sheet.notes);
  }

  pdf.addSpacer(6);
  pdf.addParagraph(
    `Documento generado el ${formatDateTime(generatedAt)}${input.generatedBy ? ` por ${input.generatedBy}` : ''}. ` +
      'Los importes están expresados en CUP. Las tasas de cambio de los costos en divisas quedan registradas como snapshot en cada ítem.',
    { muted: true, size: 8 },
  );
  pdf.addParagraph(`Fecha de generación de referencia: ${todayIso()}.`, { muted: true, size: 8 });

  return pdf.toBytes();
}
