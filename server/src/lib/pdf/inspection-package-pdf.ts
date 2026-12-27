import {
  ALERT_LEVEL_LABELS,
  COST_ITEM_TYPE_LABELS,
  COST_SHEET_STATUS_LABELS,
  DOCUMENT_TYPE_LABELS,
  DOCUMENT_VISIBILITY_LABELS,
  PRICE_MARGIN_TYPE_LABELS,
  PRICE_RECORD_STATUS_LABELS,
  expiryAlert,
  formatAmount,
  formatPct,
} from '@buenprecio/shared';
import type { CostSheet, CostSheetItem, PriceFormationRecord } from '../../schema.js';
import { createPdfBuilder } from './builder.js';
import { formatDateTime } from './cost-sheet-pdf.js';

export type InspectionPackageBusiness = {
  name: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  categoryName?: string | null;
  ownerName?: string | null;
};

export type InspectionPriceRecord = PriceFormationRecord & { itemName?: string | null };

export type InspectionDocument = {
  title: string;
  docType: string;
  docNumber: string | null;
  issuingAuthority: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  visibility: string;
  linkedTo: string;
};

export type InspectionAuditEntry = {
  action: string;
  entityType: string;
  createdAt: Date;
  userName?: string | null;
};

export type InspectionPackageInput = {
  business: InspectionPackageBusiness;
  sheet: CostSheet;
  items: CostSheetItem[];
  priceRecords: InspectionPriceRecord[];
  documents: InspectionDocument[];
  auditLogs: InspectionAuditEntry[];
  generatedBy?: string | null;
  generatedAt?: Date;
};

const ACTION_LABELS: Record<string, string> = {
  'cost_sheet.created': 'Ficha creada',
  'cost_sheet.updated': 'Ficha actualizada',
  'cost_sheet.activated': 'Ficha activada',
  'cost_sheet.archived': 'Ficha archivada',
  'cost_sheet.reviewed': 'Revisión semestral registrada',
  'cost_sheet.versioned': 'Nueva versión de ficha',
  'price_record.created': 'Precio registrado',
  'price_record.updated': 'Precio actualizado',
  'price_record.applied': 'Precio aplicado al catálogo',
  'tax_obligation.created': 'Obligación tributaria creada',
  'tax_obligation.updated': 'Obligación tributaria actualizada',
  'tax_obligation.deleted': 'Obligación tributaria eliminada',
  'document.created': 'Documento registrado',
  'document.updated': 'Documento actualizado',
  'document.deleted': 'Documento eliminado',
  'document.linked': 'Documento vinculado',
  'document.unlinked': 'Documento desvinculado',
  'inspection_package.generated': 'Expediente generado',
};

export async function buildInspectionPackagePdf(input: InspectionPackageInput): Promise<Uint8Array> {
  const { business, sheet, items } = input;
  const generatedAt = input.generatedAt ?? new Date();
  const pdf = await createPdfBuilder('Buen Precio · Expediente de Precios e Inspección');

  pdf.addTitle('Expediente de Precios e Inspección');
  pdf.addSubtitle(business.name);

  pdf.addHeading('1. Datos del negocio');
  pdf.addKeyValue('Negocio', business.name);
  if (business.categoryName) pdf.addKeyValue('Actividad', business.categoryName);
  if (business.ownerName) pdf.addKeyValue('Titular / representante', business.ownerName);
  if (business.address) pdf.addKeyValue('Dirección', business.address);
  if (business.phone) pdf.addKeyValue('Teléfono', business.phone);
  if (business.email) pdf.addKeyValue('Correo', business.email);
  pdf.addKeyValue('Fecha de emisión', formatDateTime(generatedAt));

  pdf.addHeading('2. Ficha de costos activa');
  pdf.addKeyValue('Ficha', `${sheet.name} (versión ${sheet.version})`);
  pdf.addKeyValue('Estado', COST_SHEET_STATUS_LABELS[sheet.status]);
  pdf.addKeyValue('Fecha de cálculo', sheet.calculationDate);
  pdf.addKeyValue('Última revisión', sheet.lastReviewDate ?? 'Sin revisión registrada');
  const reviewAlert = expiryAlert(sheet.nextReviewDate);
  pdf.addKeyValue(
    'Próxima revisión',
    `${sheet.nextReviewDate} · ${ALERT_LEVEL_LABELS[reviewAlert.level]}`,
  );
  pdf.addKeyValue('Referencia normativa', sheet.normativeReference || 'Resolución 148/2023');

  pdf.addTable(
    [
      { header: 'Tipo', weight: 1.1 },
      { header: 'Ítem', weight: 2 },
      { header: 'Cant.', weight: 0.6, align: 'right' },
      { header: 'Merma %', weight: 0.6, align: 'right' },
      { header: 'Moneda', weight: 0.6 },
      { header: 'Costo unit. CUP', weight: 0.9, align: 'right' },
      { header: 'Total CUP', weight: 0.9, align: 'right' },
    ],
    items.map((item) => [
      COST_ITEM_TYPE_LABELS[item.type],
      item.name,
      formatAmount(item.quantity),
      formatAmount(item.wastePct),
      item.currencyOriginal,
      formatAmount(item.unitCostCup),
      formatAmount(item.totalCost),
    ]),
  );
  pdf.addKeyValue('Costos directos', `${formatAmount(sheet.totalDirectCost)} CUP`);
  pdf.addKeyValue('Costos indirectos', `${formatAmount(sheet.totalIndirectCost)} CUP`);
  pdf.addKeyValue('Tributos en el costo', `${formatAmount(sheet.totalTributes)} CUP`);
  pdf.addKeyValue('Costo total', `${formatAmount(sheet.totalCost)} CUP`);
  pdf.addKeyValue('Costo unitario', `${formatAmount(sheet.unitCost)} CUP`);
  pdf.addKeyValue('Precio sugerido', `${formatAmount(sheet.suggestedPrice)} CUP`);

  pdf.addHeading('3. Formación de precios');
  if (input.priceRecords.length === 0) {
    pdf.addParagraph('No hay registros de formación de precios vinculados a esta ficha.', { muted: true });
  } else {
    pdf.addTable(
      [
        { header: 'Producto', weight: 1.5 },
        { header: 'Costo base', weight: 0.8, align: 'right' },
        { header: 'Margen', weight: 0.65, align: 'right' },
        { header: 'Tipo', weight: 0.9 },
        { header: 'Imp. %', weight: 0.55, align: 'right' },
        { header: 'PVP CUP', weight: 0.8, align: 'right' },
        { header: 'Vigencia', weight: 0.95 },
        { header: 'Estado', weight: 0.65 },
        { header: 'Base normativa', weight: 1.3 },
      ],
      input.priceRecords.map((record) => [
        record.itemName ?? 'Sin producto',
        formatAmount(record.baseCost),
        formatPct(record.marginPct),
        PRICE_MARGIN_TYPE_LABELS[record.marginType],
        formatAmount(record.taxesPct),
        formatAmount(record.finalPrice),
        record.effectiveTo ? `${record.effectiveFrom} a ${record.effectiveTo}` : `Desde ${record.effectiveFrom}`,
        PRICE_RECORD_STATUS_LABELS[record.status],
        record.normativeBasis,
      ]),
    );
  }

  pdf.addHeading('4. Documentos de respaldo');
  if (input.documents.length === 0) {
    pdf.addParagraph('No hay documentos vinculados a la ficha o a sus registros de precios.', { muted: true });
  } else {
    pdf.addTable(
      [
        { header: 'Documento', weight: 1.8 },
        { header: 'Tipo', weight: 0.9 },
        { header: 'Número', weight: 0.8 },
        { header: 'Emisor', weight: 1.1 },
        { header: 'Vigencia', weight: 1.2 },
        { header: 'Estado', weight: 0.75 },
        { header: 'Vinculado a', weight: 1 },
      ],
      input.documents.map((doc) => [
        doc.title,
        DOCUMENT_TYPE_LABELS[doc.docType as keyof typeof DOCUMENT_TYPE_LABELS] ?? doc.docType,
        doc.docNumber ?? '-',
        doc.issuingAuthority ?? '-',
        doc.expiryDate ? `${doc.issueDate ?? '-'} a ${doc.expiryDate}` : doc.issueDate ?? 'Sin vencimiento',
        doc.expiryDate ? ALERT_LEVEL_LABELS[expiryAlert(doc.expiryDate).level] : 'Vigente',
        doc.linkedTo,
      ]),
    );
    const visibilitySummary = input.documents
      .map(
        (doc) =>
          `${doc.title}: ${DOCUMENT_VISIBILITY_LABELS[doc.visibility as keyof typeof DOCUMENT_VISIBILITY_LABELS] ?? doc.visibility}`,
      )
      .join('; ');
    pdf.addParagraph(`Visibilidad de los archivos: ${visibilitySummary}.`, { muted: true, size: 8 });
  }

  pdf.addHeading('5. Historial de auditoría reciente');
  if (input.auditLogs.length === 0) {
    pdf.addParagraph('Sin eventos de auditoría registrados.', { muted: true });
  } else {
    pdf.addTable(
      [
        { header: 'Fecha (UTC)', weight: 1.1 },
        { header: 'Acción', weight: 2 },
        { header: 'Entidad', weight: 1 },
        { header: 'Usuario', weight: 1.1 },
      ],
      input.auditLogs.map((entry) => [
        formatDateTime(entry.createdAt),
        ACTION_LABELS[entry.action] ?? entry.action,
        entry.entityType,
        entry.userName ?? 'Sistema',
      ]),
    );
  }

  pdf.addSpacer(8);
  pdf.addParagraph(
    'Este expediente reúne la ficha de costos activa, los registros de formación de precios, los documentos de respaldo vinculados y la trazabilidad de cambios registrada en Buen Precio. ' +
      'La información aquí contenida se genera a partir de los datos registrados por el negocio y debe conservarse junto con los comprobantes originales.',
    { muted: true, size: 8 },
  );
  pdf.addParagraph(
    `Generado el ${formatDateTime(generatedAt)}${input.generatedBy ? ` por ${input.generatedBy}` : ''}.`,
    { muted: true, size: 8 },
  );

  return pdf.toBytes();
}
