// Constantes y reglas de cumplimiento del módulo de costos, precios, tributos y documentos.
// Contexto normativo cubano. Cualquier cambio normativo debe reflejarse aquí.

export const CURRENCIES = ['CUP', 'USD', 'MLC', 'EUR'] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

export const FOREIGN_CURRENCIES = ['USD', 'MLC', 'EUR'] as const;
export type ForeignCurrency = (typeof FOREIGN_CURRENCIES)[number];

export const BASE_CURRENCY: CurrencyCode = 'CUP';

export const CURRENCY_LABELS: Record<CurrencyCode, string> = {
  CUP: 'CUP (peso cubano)',
  USD: 'USD (dólar)',
  MLC: 'MLC (moneda libremente convertible)',
  EUR: 'EUR (euro)',
};

/** Tope de margen para productos regulados (Resolución 225). */
export const REGULATED_MAX_MARGIN_PCT = 30;

/** Frecuencia de revisión obligatoria de las fichas de costos. */
export const REVIEW_FREQUENCY_MONTHS = 6;

/** Ventanas de aviso (días) para vencimientos de fichas y documentos. */
export const ALERT_WINDOWS_DAYS = { notice: 30, warning: 15, urgent: 7 } as const;

export const ROUNDING_RULES = ['none', '0.01', '0.05', '0.10'] as const;
export type RoundingRule = (typeof ROUNDING_RULES)[number];

export const ROUNDING_RULE_LABELS: Record<RoundingRule, string> = {
  none: 'Sin redondeo (2 decimales)',
  '0.01': 'Redondear a 0.01 CUP',
  '0.05': 'Redondear a 0.05 CUP',
  '0.10': 'Redondear a 0.10 CUP',
};

export const DEFAULT_ROUNDING_RULE: RoundingRule = '0.05';

export const COST_ITEM_TYPES = [
  'material',
  'packaging',
  'labor_direct',
  'overhead',
  'distribution_sales',
  'tax_contribution',
  'other',
] as const;
export type CostItemType = (typeof COST_ITEM_TYPES)[number];

export const COST_ITEM_TYPE_LABELS: Record<CostItemType, string> = {
  material: 'Materiales',
  packaging: 'Envases y embalajes',
  labor_direct: 'Mano de obra directa',
  overhead: 'Costos indirectos (gastos generales)',
  distribution_sales: 'Distribución y ventas',
  tax_contribution: 'Tributos y contribuciones',
  other: 'Otros costos',
};

export type CostItemGroup = 'direct' | 'indirect' | 'tribute';

export const COST_ITEM_TYPE_GROUP: Record<CostItemType, CostItemGroup> = {
  material: 'direct',
  packaging: 'direct',
  labor_direct: 'direct',
  overhead: 'indirect',
  distribution_sales: 'indirect',
  tax_contribution: 'tribute',
  other: 'indirect',
};

export const COST_SHEET_STATUSES = ['draft', 'active', 'archived'] as const;
export type CostSheetStatus = (typeof COST_SHEET_STATUSES)[number];

export const COST_SHEET_STATUS_LABELS: Record<CostSheetStatus, string> = {
  draft: 'Borrador',
  active: 'Activa',
  archived: 'Archivada',
};

export const PRICE_MARGIN_TYPES = ['commercial', 'utility', 'regulated'] as const;
export type PriceMarginType = (typeof PRICE_MARGIN_TYPES)[number];

export const PRICE_MARGIN_TYPE_LABELS: Record<PriceMarginType, string> = {
  commercial: 'Margen comercial',
  utility: 'Utilidad',
  regulated: 'Regulado (tope 30 %)',
};

export const PRICE_RECORD_STATUSES = ['draft', 'active', 'superseded'] as const;
export type PriceRecordStatus = (typeof PRICE_RECORD_STATUSES)[number];

export const PRICE_RECORD_STATUS_LABELS: Record<PriceRecordStatus, string> = {
  draft: 'Borrador',
  active: 'Activo',
  superseded: 'Sustituido',
};

export const TAX_TYPE_CODES = ['social_security', 'labor_force_5pct', 'sales_tax', 'other'] as const;
export type TaxTypeCode = (typeof TAX_TYPE_CODES)[number];

export const TAX_TYPES: ReadonlyArray<{ code: TaxTypeCode; label: string; defaultRatePct: string }> = [
  {
    code: 'social_security',
    label: 'Contribución a la Seguridad Social',
    defaultRatePct: '0',
  },
  {
    code: 'labor_force_5pct',
    label: 'Impuesto por la Utilización de la Fuerza de Trabajo (5 %)',
    defaultRatePct: '5',
  },
  { code: 'sales_tax', label: 'Impuesto sobre ventas', defaultRatePct: '0' },
  { code: 'other', label: 'Otro tributo', defaultRatePct: '0' },
];

export const TAX_TYPE_LABELS: Record<TaxTypeCode, string> = {
  social_security: 'Seguridad Social',
  labor_force_5pct: 'Fuerza de Trabajo (5 %)',
  sales_tax: 'Impuesto sobre ventas',
  other: 'Otro tributo',
};

export const TAX_OBLIGATION_STATUSES = ['pending', 'paid'] as const;
export type TaxObligationStatus = (typeof TAX_OBLIGATION_STATUSES)[number];

export const TAX_OBLIGATION_STATUS_LABELS: Record<TaxObligationStatus, string> = {
  pending: 'Pendiente',
  paid: 'Pagado',
};

export const DOCUMENT_TYPES = [
  'license',
  'sanitary',
  'patent',
  'tax',
  'contract',
  'invoice',
  'cost_backup',
  'other',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  license: 'Licencia',
  sanitary: 'Permiso sanitario',
  patent: 'Patente',
  tax: 'Documento tributario',
  contract: 'Contrato',
  invoice: 'Factura',
  cost_backup: 'Comprobante de costos',
  other: 'Otro documento',
};

export const DOCUMENT_VISIBILITIES = ['private', 'admin', 'public_badge'] as const;
export type DocumentVisibility = (typeof DOCUMENT_VISIBILITIES)[number];

export const DOCUMENT_VISIBILITY_LABELS: Record<DocumentVisibility, string> = {
  private: 'Privado',
  admin: 'Privado y administración',
  public_badge: 'Badge público (sin archivo)',
};

export const DOCUMENT_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;
export type DocumentMimeType = (typeof DOCUMENT_MIME_TYPES)[number];

export const DOCUMENT_MIME_LABELS: Record<DocumentMimeType, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'Imagen JPEG',
  'image/png': 'Imagen PNG',
  'image/webp': 'Imagen WebP',
};

export const DOCUMENTS_MAX_BYTES = 15 * 1024 * 1024;

export const DOCUMENT_LINK_ENTITY_TYPES = ['cost_sheet', 'price_record', 'tax_obligation'] as const;
export type DocumentLinkEntityType = (typeof DOCUMENT_LINK_ENTITY_TYPES)[number];

export const DOCUMENT_LINK_ENTITY_LABELS: Record<DocumentLinkEntityType, string> = {
  cost_sheet: 'Ficha de costos',
  price_record: 'Registro de precio',
  tax_obligation: 'Obligación tributaria',
};

export const NORMATIVE = {
  costSheets: 'Resolución 148/2023',
  pricing: 'Decreto 181/2026; Resolución 210/2026',
  regulatedMargin: 'Resolución 225',
} as const;

export const DEFAULT_NORMATIVE_BASIS = NORMATIVE.pricing;
export const DEFAULT_COST_SHEET_REFERENCE = NORMATIVE.costSheets;

export const EXCHANGE_RATE_DEFAULT_URL = 'https://tasas.eltoque.com/v1/trmi';
export const EXCHANGE_RATE_DEFAULT_TTL_MINUTES = 60;
export const EXCHANGE_RATE_SOURCE_ELTOQUE = 'elTOQUE TRMI';
export const EXCHANGE_RATE_SOURCE_MANUAL = 'Manual';

export type ComplianceAlertLevel = 'ok' | 'notice' | 'warning' | 'urgent' | 'expired';

export const ALERT_LEVEL_LABELS: Record<ComplianceAlertLevel, string> = {
  ok: 'Vigente',
  notice: 'Vence en 30 días',
  warning: 'Vence en 15 días',
  urgent: 'Vence en 7 días',
  expired: 'Vencido',
};

export type ExpiryAlert = { days: number | null; level: ComplianceAlertLevel };

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const to = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return Number.NaN;
  return Math.round((to - from) / 86_400_000);
}

/**
 * Semáforo de vencimiento: vencido, urgente (<=7 días), aviso (<=15),
 * recordatorio (<=30) o vigente.
 */
export function expiryAlert(dateIso: string | null | undefined, today: string = todayIso()): ExpiryAlert {
  if (!dateIso) return { days: null, level: 'ok' };
  const days = daysBetween(today, dateIso);
  if (Number.isNaN(days)) return { days: null, level: 'ok' };
  if (days < 0) return { days, level: 'expired' };
  if (days <= ALERT_WINDOWS_DAYS.urgent) return { days, level: 'urgent' };
  if (days <= ALERT_WINDOWS_DAYS.warning) return { days, level: 'warning' };
  if (days <= ALERT_WINDOWS_DAYS.notice) return { days, level: 'notice' };
  return { days, level: 'ok' };
}

/** Suma meses a una fecha ISO (YYYY-MM-DD) ajustando al último día del mes. */
export function addMonthsToDate(dateIso: string, months: number): string {
  const [year, month, day] = dateIso.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return dateIso.slice(0, 10);
  const total = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(total / 12);
  const nextMonthIndex = ((total % 12) + 12) % 12;
  const daysInMonth = new Date(Date.UTC(nextYear, nextMonthIndex + 1, 0)).getUTCDate();
  const nextDay = Math.min(day, daysInMonth);
  const mm = String(nextMonthIndex + 1).padStart(2, '0');
  const dd = String(nextDay).padStart(2, '0');
  return `${nextYear}-${mm}-${dd}`;
}

export type CostSheetTemplate = {
  id: string;
  name: string;
  description: string;
  items: ReadonlyArray<{ type: CostItemType; name: string; unitMeasure: string }>;
};

export const COST_SHEET_TEMPLATES: ReadonlyArray<CostSheetTemplate> = [
  {
    id: 'gastronomia',
    name: 'Gastronomía',
    description: 'Alimentos y bebidas: materias primas, envases, mano de obra y gastos del local.',
    items: [
      { type: 'material', name: 'Materias primas', unitMeasure: 'kg' },
      { type: 'packaging', name: 'Envases y embalajes', unitMeasure: 'unidad' },
      { type: 'labor_direct', name: 'Mano de obra directa', unitMeasure: 'hora' },
      { type: 'overhead', name: 'Electricidad, agua y local', unitMeasure: 'mes' },
      { type: 'distribution_sales', name: 'Transporte y ventas', unitMeasure: 'servicio' },
      { type: 'tax_contribution', name: 'Contribución a la Seguridad Social', unitMeasure: 'mes' },
      { type: 'tax_contribution', name: 'Impuesto Fuerza de Trabajo (5 %)', unitMeasure: 'mes' },
    ],
  },
  {
    id: 'servicios',
    name: 'Servicios',
    description: 'Servicios profesionales o técnicos: insumos, mano de obra y gastos generales.',
    items: [
      { type: 'material', name: 'Insumos y materiales', unitMeasure: 'unidad' },
      { type: 'labor_direct', name: 'Mano de obra directa', unitMeasure: 'hora' },
      { type: 'overhead', name: 'Gastos del local y servicios', unitMeasure: 'mes' },
      { type: 'other', name: 'Otros gastos', unitMeasure: 'mes' },
      { type: 'tax_contribution', name: 'Impuesto Fuerza de Trabajo (5 %)', unitMeasure: 'mes' },
    ],
  },
  {
    id: 'comercio',
    name: 'Comercio',
    description: 'Compraventa de productos: costo de adquisición, empaque, transporte y tributos.',
    items: [
      { type: 'material', name: 'Compra de mercancía', unitMeasure: 'unidad' },
      { type: 'packaging', name: 'Empaque', unitMeasure: 'unidad' },
      { type: 'overhead', name: 'Gastos del local', unitMeasure: 'mes' },
      { type: 'distribution_sales', name: 'Transporte y distribución', unitMeasure: 'servicio' },
      { type: 'tax_contribution', name: 'Impuesto Fuerza de Trabajo (5 %)', unitMeasure: 'mes' },
    ],
  },
];
