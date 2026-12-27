import { createHash, randomUUID } from 'node:crypto';
import { put } from '@vercel/blob';
import {
  addMonthsToDate,
  calculateCostSheet,
  calculateFinalPrice,
  calculateTaxAmount,
  DEFAULT_COST_SHEET_REFERENCE,
  DEFAULT_NORMATIVE_BASIS,
  DEFAULT_ROUNDING_RULE,
  EXCHANGE_RATE_SOURCE_MANUAL,
  REVIEW_FREQUENCY_MONTHS,
  todayIso,
  type CostItemType,
  type CostSheetItemPayload,
  type CurrencyCode,
  type DocumentLinkEntityType,
  type DocumentType,
  type DocumentVisibility,
  type PriceMarginType,
  type RoundingRule,
  type TaxTypeCode,
} from '@buenprecio/shared';
import { sql } from 'drizzle-orm';
import { db } from '../db.js';
import { calcInputFromPayload, itemInsertValues } from '../lib/finance.js';
import { createPdfBuilder } from '../lib/pdf/builder.js';
import { documentStorageKind, saveLocalDocument } from '../lib/storage/documents.js';
import {
  auditLogs,
  businessDocumentLinks,
  businessDocuments,
  costSheetItems,
  costSheets,
  exchangeRates,
  priceFormationRecords,
  taxObligations,
} from '../schema.js';

export type DemoFinanceContext = {
  businessIdBySlug: Map<string, string>;
  businessNameBySlug: Map<string, string>;
  itemIdByKey: Map<string, string>;
  userIdByKey: Map<string, string>;
  regulatedItemKeys: Set<string>;
};

export type DemoFinanceResult = {
  costSheets: number;
  priceRecords: number;
  taxObligations: number;
  documents: number;
  documentLinks: number;
  auditLogs: number;
  exchangeRates: number;
  skippedDocuments: number;
};

type DemoCostItem = {
  type: CostItemType;
  name: string;
  unitMeasure: string | null;
  quantity: string;
  wastePct?: string;
  unitCostOriginal: string;
  currencyOriginal: CurrencyCode;
  exchangeRateSnapshot?: string;
  exchangeRateSource?: string;
  taxRate?: string;
  supplierNotes?: string;
};

type DemoSheet = {
  key: string;
  business: string;
  itemName: string | null;
  name: string;
  status: 'draft' | 'active' | 'archived';
  outputQuantity: string;
  desiredMarginPct: string;
  roundingRule?: RoundingRule;
  calculationDate: string;
  lastReviewDate?: string | null;
  reviewFrequencyMonths?: number;
  normativeReference?: string;
  notes?: string;
  createdAtDaysAgo: number;
  updatedAtDaysAgo: number;
  activatedDaysAgo?: number;
  items: DemoCostItem[];
};

type DemoPriceRecord = {
  key: string;
  business: string;
  sheetKey: string;
  itemName: string;
  marginPct: string;
  marginType: PriceMarginType;
  taxesPct?: string;
  roundingRule?: RoundingRule;
  status: 'active' | 'superseded';
  effectiveFrom: string;
  effectiveTo?: string | null;
  justification?: string | null;
  normativeBasis?: string;
  appliedDaysAgo?: number;
  previousCatalogPrice?: string;
  createdAtDaysAgo: number;
};

type DemoTaxObligation = {
  key: string;
  business: string;
  costSheetKey?: string | null;
  taxType: TaxTypeCode;
  period: string;
  dueDate: string | null;
  baseAmount: string;
  ratePct: string;
  status: 'pending' | 'paid';
  paidAtDaysAgo?: number;
  notes?: string | null;
  createdAtDaysAgo: number;
};

type DemoDocumentLink = {
  entityType: DocumentLinkEntityType;
  key: string;
};

type DemoDocument = {
  key: string;
  business: string;
  docType: DocumentType;
  title: string;
  docNumber?: string | null;
  issuingAuthority?: string | null;
  issueDate?: string | null;
  expiryDate?: string | null;
  fileName: string;
  visibility?: DocumentVisibility;
  description: string;
  createdAtDaysAgo: number;
  links: DemoDocumentLink[];
};

type AuditSeed = {
  business: string;
  action: string;
  entityType: string;
  entityId: string | null;
  payload: Record<string, unknown>;
  daysAgo: number;
};

const DEMO_PASSWORD_OWNER = 'maria';

function isoOffset(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function periodOffset(months: number): string {
  const now = new Date();
  const total = now.getUTCFullYear() * 12 + now.getUTCMonth() + months;
  const year = Math.floor(total / 12);
  const month = (((total % 12) + 12) % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function requireMap<K, V>(map: Map<K, V>, key: K, label: string): V {
  const value = map.get(key);
  if (value === undefined) {
    throw new Error(`No se encontró ${label}: ${String(key)}`);
  }
  return value;
}

function toPayload(item: DemoCostItem): CostSheetItemPayload {
  return {
    type: item.type,
    name: item.name,
    unitMeasure: item.unitMeasure,
    quantity: item.quantity,
    wastePct: item.wastePct ?? '0',
    unitCostOriginal: item.unitCostOriginal,
    currencyOriginal: item.currencyOriginal,
    exchangeRateSnapshot: item.exchangeRateSnapshot ?? null,
    exchangeRateSource: item.exchangeRateSource ?? null,
    isTaxOrContribution: item.type === 'tax_contribution',
    taxRate: item.taxRate ?? null,
    supplierNotes: item.supplierNotes ?? null,
  };
}

function buildSheets(): DemoSheet[] {
  return [
    // ---------------------------------------------------------------------
    // Bodega La Esquina
    // ---------------------------------------------------------------------
    {
      key: 'bodega_arroz',
      business: 'bodega-la-esquina',
      itemName: 'Arroz grano largo',
      name: 'Ficha de costos · Arroz grano largo (1 kg)',
      status: 'active',
      outputQuantity: '100',
      desiredMarginPct: '10',
      roundingRule: '0.05',
      calculationDate: isoOffset(-40),
      lastReviewDate: isoOffset(-40),
      notes: 'Ficha de la canasta básica; costo por kilogramo con merma del 2 %.',
      createdAtDaysAgo: 41,
      updatedAtDaysAgo: 40,
      activatedDaysAgo: 40,
      items: [
        {
          type: 'material',
          name: 'Arroz a granel',
          unitMeasure: 'kg',
          quantity: '102',
          unitCostOriginal: '28',
          currencyOriginal: 'CUP',
          supplierNotes: 'Compra mayorista; incluye 2 kg de merma.',
        },
        {
          type: 'packaging',
          name: 'Bolsa de 1 kg',
          unitMeasure: 'unidad',
          quantity: '100',
          unitCostOriginal: '0.80',
          currencyOriginal: 'CUP',
        },
        {
          type: 'labor_direct',
          name: 'Mano de obra (dependiente)',
          unitMeasure: 'hora',
          quantity: '6',
          unitCostOriginal: '60',
          currencyOriginal: 'CUP',
        },
        {
          type: 'overhead',
          name: 'Electricidad, agua y local',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '400',
          currencyOriginal: 'CUP',
        },
        {
          type: 'distribution_sales',
          name: 'Transporte desde almacén',
          unitMeasure: 'servicio',
          quantity: '1',
          unitCostOriginal: '180',
          currencyOriginal: 'CUP',
        },
        {
          type: 'tax_contribution',
          name: 'Impuesto Fuerza de Trabajo (5 %)',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '150',
          currencyOriginal: 'CUP',
          taxRate: '5',
        },
      ],
    },
    {
      key: 'bodega_cafe',
      business: 'bodega-la-esquina',
      itemName: 'Café molido 250 g',
      name: 'Ficha de costos · Café molido 250 g',
      status: 'active',
      outputQuantity: '40',
      desiredMarginPct: '28',
      roundingRule: '0.05',
      calculationDate: isoOffset(-20),
      lastReviewDate: isoOffset(-20),
      notes: 'Incluye café importado en USD con tasa manual de 410 CUP/USD.',
      createdAtDaysAgo: 21,
      updatedAtDaysAgo: 20,
      activatedDaysAgo: 20,
      items: [
        {
          type: 'material',
          name: 'Café en grano (importado)',
          unitMeasure: 'kg',
          quantity: '11',
          wastePct: '0',
          unitCostOriginal: '1.20',
          currencyOriginal: 'USD',
          exchangeRateSnapshot: '410',
          exchangeRateSource: 'Manual',
          supplierNotes: 'Factura en USD; tasa manual registrada el mismo día de la compra.',
        },
        {
          type: 'packaging',
          name: 'Bolsa doypack 250 g',
          unitMeasure: 'unidad',
          quantity: '40',
          unitCostOriginal: '14',
          currencyOriginal: 'CUP',
        },
        {
          type: 'labor_direct',
          name: 'Tostado y molienda',
          unitMeasure: 'hora',
          quantity: '6',
          unitCostOriginal: '90',
          currencyOriginal: 'CUP',
        },
        {
          type: 'overhead',
          name: 'Electricidad, agua y local',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '500',
          currencyOriginal: 'CUP',
        },
        {
          type: 'distribution_sales',
          name: 'Transporte y distribución',
          unitMeasure: 'servicio',
          quantity: '1',
          unitCostOriginal: '220',
          currencyOriginal: 'CUP',
        },
        {
          type: 'tax_contribution',
          name: 'Impuesto Fuerza de Trabajo (5 %)',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '600',
          currencyOriginal: 'CUP',
          taxRate: '5',
        },
      ],
    },
    {
      key: 'bodega_aceite',
      business: 'bodega-la-esquina',
      itemName: 'Aceite de girasol',
      name: 'Ficha de costos · Aceite de girasol 1 L',
      status: 'active',
      outputQuantity: '60',
      desiredMarginPct: '25',
      roundingRule: '0.05',
      calculationDate: isoOffset(-200),
      lastReviewDate: isoOffset(-200),
      notes: 'Revisión semestral pendiente: la ficha quedó vencida para mostrar las alertas de cumplimiento.',
      createdAtDaysAgo: 201,
      updatedAtDaysAgo: 200,
      activatedDaysAgo: 200,
      items: [
        {
          type: 'material',
          name: 'Aceite a granel',
          unitMeasure: 'litro',
          quantity: '63',
          unitCostOriginal: '190',
          currencyOriginal: 'CUP',
        },
        {
          type: 'packaging',
          name: 'Botella PET 1 L y tapa',
          unitMeasure: 'unidad',
          quantity: '60',
          unitCostOriginal: '22',
          currencyOriginal: 'CUP',
        },
        {
          type: 'labor_direct',
          name: 'Envasado y etiquetado',
          unitMeasure: 'hora',
          quantity: '4',
          unitCostOriginal: '70',
          currencyOriginal: 'CUP',
        },
        {
          type: 'overhead',
          name: 'Electricidad, agua y local',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '600',
          currencyOriginal: 'CUP',
        },
        {
          type: 'distribution_sales',
          name: 'Transporte',
          unitMeasure: 'servicio',
          quantity: '1',
          unitCostOriginal: '350',
          currencyOriginal: 'CUP',
        },
        {
          type: 'tax_contribution',
          name: 'Impuesto Fuerza de Trabajo (5 %)',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '500',
          currencyOriginal: 'CUP',
          taxRate: '5',
        },
      ],
    },
    {
      key: 'bodega_refresco',
      business: 'bodega-la-esquina',
      itemName: 'Refresco TuKola 1.5 L',
      name: 'Ficha de costos · Refresco TuKola 1.5 L',
      status: 'active',
      outputQuantity: '120',
      desiredMarginPct: '50',
      roundingRule: '0.05',
      calculationDate: isoOffset(-30),
      lastReviewDate: isoOffset(-30),
      notes: 'Ficha activa con precio aplicado al catálogo el mes pasado.',
      createdAtDaysAgo: 61,
      updatedAtDaysAgo: 10,
      activatedDaysAgo: 30,
      items: [
        {
          type: 'material',
          name: 'Jarabe y concentrado',
          unitMeasure: 'unidad',
          quantity: '120',
          unitCostOriginal: '72',
          currencyOriginal: 'CUP',
        },
        {
          type: 'packaging',
          name: 'Botella PET 1.5 L y tapa',
          unitMeasure: 'unidad',
          quantity: '122',
          unitCostOriginal: '18',
          currencyOriginal: 'CUP',
        },
        {
          type: 'labor_direct',
          name: 'Embotellado',
          unitMeasure: 'hora',
          quantity: '5',
          unitCostOriginal: '80',
          currencyOriginal: 'CUP',
        },
        {
          type: 'overhead',
          name: 'Electricidad, agua y local',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '1800',
          currencyOriginal: 'CUP',
        },
        {
          type: 'distribution_sales',
          name: 'Transporte y ventas',
          unitMeasure: 'servicio',
          quantity: '1',
          unitCostOriginal: '900',
          currencyOriginal: 'CUP',
        },
        {
          type: 'tax_contribution',
          name: 'Impuesto Fuerza de Trabajo (5 %)',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '464',
          currencyOriginal: 'CUP',
          taxRate: '5',
        },
      ],
    },
    {
      key: 'bodega_agua',
      business: 'bodega-la-esquina',
      itemName: 'Agua mineral 500 ml',
      name: 'Ficha de costos · Agua mineral 500 ml',
      status: 'archived',
      outputQuantity: '200',
      desiredMarginPct: '30',
      roundingRule: '0.05',
      calculationDate: isoOffset(-180),
      lastReviewDate: isoOffset(-180),
      notes: 'Versión archivada tras cambiar de proveedor de botellas.',
      createdAtDaysAgo: 180,
      updatedAtDaysAgo: 120,
      items: [
        {
          type: 'material',
          name: 'Agua tratada y mineralizada',
          unitMeasure: 'litro',
          quantity: '105',
          unitCostOriginal: '18',
          currencyOriginal: 'CUP',
        },
        {
          type: 'packaging',
          name: 'Botella 500 ml y tapa',
          unitMeasure: 'unidad',
          quantity: '204',
          unitCostOriginal: '12',
          currencyOriginal: 'CUP',
        },
        {
          type: 'labor_direct',
          name: 'Embotellado',
          unitMeasure: 'hora',
          quantity: '4',
          unitCostOriginal: '70',
          currencyOriginal: 'CUP',
        },
        {
          type: 'overhead',
          name: 'Electricidad, agua y local',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '700',
          currencyOriginal: 'CUP',
        },
        {
          type: 'distribution_sales',
          name: 'Transporte',
          unitMeasure: 'servicio',
          quantity: '1',
          unitCostOriginal: '200',
          currencyOriginal: 'CUP',
        },
        {
          type: 'tax_contribution',
          name: 'Tributos y contribuciones',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '250',
          currencyOriginal: 'CUP',
        },
      ],
    },
    {
      key: 'bodega_draft',
      business: 'bodega-la-esquina',
      itemName: null,
      name: 'Borrador · Canasta básica mensual',
      status: 'draft',
      outputQuantity: '1',
      desiredMarginPct: '20',
      roundingRule: '0.05',
      calculationDate: todayIso(),
      lastReviewDate: null,
      notes: 'Borrador para estimar el costo del surtido básico del mes.',
      createdAtDaysAgo: 1,
      updatedAtDaysAgo: 1,
      items: [
        {
          type: 'material',
          name: 'Compra de mercancía (surtido)',
          unitMeasure: 'unidad',
          quantity: '1',
          unitCostOriginal: '28500',
          currencyOriginal: 'CUP',
        },
        {
          type: 'overhead',
          name: 'Gastos del local',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '4200',
          currencyOriginal: 'CUP',
        },
        {
          type: 'distribution_sales',
          name: 'Transporte',
          unitMeasure: 'servicio',
          quantity: '1',
          unitCostOriginal: '1300',
          currencyOriginal: 'CUP',
        },
        {
          type: 'tax_contribution',
          name: 'Impuesto Fuerza de Trabajo (5 %)',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '1850',
          currencyOriginal: 'CUP',
          taxRate: '5',
        },
      ],
    },

    // ---------------------------------------------------------------------
    // Panadería El Trigal
    // ---------------------------------------------------------------------
    {
      key: 'pan_flauta',
      business: 'panaderia-el-trigal',
      itemName: 'Pan de flauta',
      name: 'Ficha de costos · Pan de flauta',
      status: 'active',
      outputQuantity: '200',
      desiredMarginPct: '20',
      roundingRule: '0.05',
      calculationDate: isoOffset(-155),
      lastReviewDate: isoOffset(-155),
      notes: 'Producto regulado: margen dentro del tope del 30 %. Revisión semestral próxima a vencer.',
      createdAtDaysAgo: 156,
      updatedAtDaysAgo: 155,
      activatedDaysAgo: 155,
      items: [
        {
          type: 'material',
          name: 'Harina de trigo',
          unitMeasure: 'kg',
          quantity: '45',
          unitCostOriginal: '28',
          currencyOriginal: 'CUP',
        },
        {
          type: 'material',
          name: 'Levadura y sal',
          unitMeasure: 'kg',
          quantity: '3',
          unitCostOriginal: '100',
          currencyOriginal: 'CUP',
        },
        {
          type: 'packaging',
          name: 'Bolsa de papel',
          unitMeasure: 'unidad',
          quantity: '200',
          unitCostOriginal: '0.80',
          currencyOriginal: 'CUP',
        },
        {
          type: 'labor_direct',
          name: 'Panadero',
          unitMeasure: 'hora',
          quantity: '14',
          unitCostOriginal: '90',
          currencyOriginal: 'CUP',
        },
        {
          type: 'overhead',
          name: 'Electricidad, agua y horno',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '700',
          currencyOriginal: 'CUP',
        },
        {
          type: 'distribution_sales',
          name: 'Transporte y ventas',
          unitMeasure: 'servicio',
          quantity: '1',
          unitCostOriginal: '120',
          currencyOriginal: 'CUP',
        },
        {
          type: 'tax_contribution',
          name: 'Impuesto Fuerza de Trabajo (5 %)',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '300',
          currencyOriginal: 'CUP',
          taxRate: '5',
        },
      ],
    },
    {
      key: 'pan_molde',
      business: 'panaderia-el-trigal',
      itemName: 'Pan de molde integral',
      name: 'Ficha de costos · Pan de molde integral',
      status: 'active',
      outputQuantity: '60',
      desiredMarginPct: '35',
      roundingRule: '0.05',
      calculationDate: isoOffset(-60),
      lastReviewDate: isoOffset(-60),
      notes: 'Producto de venta libre; margen comercial del 35 %.',
      createdAtDaysAgo: 61,
      updatedAtDaysAgo: 60,
      activatedDaysAgo: 60,
      items: [
        {
          type: 'material',
          name: 'Harina integral',
          unitMeasure: 'kg',
          quantity: '18',
          unitCostOriginal: '32',
          currencyOriginal: 'CUP',
        },
        {
          type: 'material',
          name: 'Mantequilla y azúcar',
          unitMeasure: 'kg',
          quantity: '4',
          unitCostOriginal: '140',
          currencyOriginal: 'CUP',
        },
        {
          type: 'packaging',
          name: 'Bolsa y etiqueta',
          unitMeasure: 'unidad',
          quantity: '60',
          unitCostOriginal: '3',
          currencyOriginal: 'CUP',
        },
        {
          type: 'labor_direct',
          name: 'Panadero',
          unitMeasure: 'hora',
          quantity: '10',
          unitCostOriginal: '90',
          currencyOriginal: 'CUP',
        },
        {
          type: 'overhead',
          name: 'Electricidad, agua y horno',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '1900',
          currencyOriginal: 'CUP',
        },
        {
          type: 'distribution_sales',
          name: 'Transporte y ventas',
          unitMeasure: 'servicio',
          quantity: '1',
          unitCostOriginal: '380',
          currencyOriginal: 'CUP',
        },
        {
          type: 'tax_contribution',
          name: 'Contribución a la Seguridad Social',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '904',
          currencyOriginal: 'CUP',
        },
      ],
    },
    {
      key: 'pan_draft',
      business: 'panaderia-el-trigal',
      itemName: null,
      name: 'Borrador · Torta de cumpleaños por encargo',
      status: 'draft',
      outputQuantity: '1',
      desiredMarginPct: '40',
      roundingRule: '0.05',
      calculationDate: todayIso(),
      lastReviewDate: null,
      notes: 'Borrador para cotizar una torta personalizada de 1 kg.',
      createdAtDaysAgo: 2,
      updatedAtDaysAgo: 1,
      items: [
        {
          type: 'material',
          name: 'Materias primas (harina, huevos, azúcar, crema)',
          unitMeasure: 'unidad',
          quantity: '1',
          unitCostOriginal: '380',
          currencyOriginal: 'CUP',
        },
        {
          type: 'packaging',
          name: 'Caja y presentación',
          unitMeasure: 'unidad',
          quantity: '1',
          unitCostOriginal: '45',
          currencyOriginal: 'CUP',
        },
        {
          type: 'labor_direct',
          name: 'Decoración',
          unitMeasure: 'hora',
          quantity: '2',
          unitCostOriginal: '90',
          currencyOriginal: 'CUP',
        },
        {
          type: 'overhead',
          name: 'Electricidad y horno',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '120',
          currencyOriginal: 'CUP',
        },
        {
          type: 'tax_contribution',
          name: 'Impuesto Fuerza de Trabajo (5 %)',
          unitMeasure: 'mes',
          quantity: '1',
          unitCostOriginal: '35',
          currencyOriginal: 'CUP',
          taxRate: '5',
        },
      ],
    },
  ];
}

function buildPriceRecords(): DemoPriceRecord[] {
  return [
    {
      key: 'rec_arroz',
      business: 'bodega-la-esquina',
      sheetKey: 'bodega_arroz',
      itemName: 'Arroz grano largo',
      marginPct: '10',
      marginType: 'regulated',
      taxesPct: '0',
      roundingRule: '0.05',
      status: 'active',
      effectiveFrom: isoOffset(-35),
      justification: 'Precio sugerido dentro del margen regulado del 30 %.',
      normativeBasis: 'Resolución 225 (productos regulados)',
      createdAtDaysAgo: 35,
    },
    {
      key: 'rec_cafe',
      business: 'bodega-la-esquina',
      sheetKey: 'bodega_cafe',
      itemName: 'Café molido 250 g',
      marginPct: '28',
      marginType: 'regulated',
      taxesPct: '0',
      roundingRule: '0.05',
      status: 'active',
      effectiveFrom: isoOffset(-15),
      justification: 'Ajuste para alinear el PVP al tope del 30 % en producto regulado.',
      normativeBasis: 'Resolución 225 (productos regulados)',
      createdAtDaysAgo: 15,
    },
    {
      key: 'rec_refresco_anterior',
      business: 'bodega-la-esquina',
      sheetKey: 'bodega_refresco',
      itemName: 'Refresco TuKola 1.5 L',
      marginPct: '40',
      marginType: 'commercial',
      taxesPct: '0',
      roundingRule: '0.05',
      status: 'superseded',
      effectiveFrom: isoOffset(-60),
      effectiveTo: isoOffset(-10),
      justification: 'Margen comercial anterior a la subida de costo del concentrado.',
      createdAtDaysAgo: 60,
    },
    {
      key: 'rec_refresco',
      business: 'bodega-la-esquina',
      sheetKey: 'bodega_refresco',
      itemName: 'Refresco TuKola 1.5 L',
      marginPct: '50',
      marginType: 'commercial',
      taxesPct: '0',
      roundingRule: '0.05',
      status: 'active',
      effectiveFrom: isoOffset(-10),
      justification: 'Actualización por incremento del costo del concentrado.',
      appliedDaysAgo: 10,
      previousCatalogPrice: '168.00',
      createdAtDaysAgo: 10,
    },
    {
      key: 'rec_pan_flauta',
      business: 'panaderia-el-trigal',
      sheetKey: 'pan_flauta',
      itemName: 'Pan de flauta',
      marginPct: '20',
      marginType: 'regulated',
      taxesPct: '0',
      roundingRule: '0.05',
      status: 'active',
      effectiveFrom: isoOffset(-150),
      justification: 'Pan regulado; margen del 20 % por debajo del tope.',
      normativeBasis: 'Resolución 225 (productos regulados)',
      createdAtDaysAgo: 150,
    },
    {
      key: 'rec_pan_molde',
      business: 'panaderia-el-trigal',
      sheetKey: 'pan_molde',
      itemName: 'Pan de molde integral',
      marginPct: '35',
      marginType: 'commercial',
      taxesPct: '0',
      roundingRule: '0.05',
      status: 'active',
      effectiveFrom: isoOffset(-55),
      justification: 'Margen comercial del 35 % para producto de venta libre.',
      createdAtDaysAgo: 55,
    },
  ];
}

function buildTaxObligations(): DemoTaxObligation[] {
  return [
    {
      key: 'tax_bodega_labor_prev',
      business: 'bodega-la-esquina',
      taxType: 'labor_force_5pct',
      period: periodOffset(-1),
      dueDate: isoOffset(-10),
      baseAmount: '12000',
      ratePct: '5',
      status: 'pending',
      notes: 'Nómina de dependientes del mes anterior.',
      createdAtDaysAgo: 40,
    },
    {
      key: 'tax_bodega_sales_curr',
      business: 'bodega-la-esquina',
      taxType: 'sales_tax',
      period: periodOffset(0),
      dueDate: isoOffset(12),
      baseAmount: '45000',
      ratePct: '10',
      status: 'pending',
      notes: 'Declaración mensual del Impuesto sobre ventas.',
      createdAtDaysAgo: 20,
    },
    {
      key: 'tax_bodega_labor_paid',
      business: 'bodega-la-esquina',
      taxType: 'labor_force_5pct',
      period: periodOffset(-2),
      dueDate: isoOffset(-40),
      baseAmount: '11000',
      ratePct: '5',
      status: 'paid',
      paidAtDaysAgo: 38,
      notes: 'Pagado en el Banco Metropolitano.',
      createdAtDaysAgo: 70,
    },
    {
      key: 'tax_bodega_social_ok',
      business: 'bodega-la-esquina',
      taxType: 'social_security',
      period: periodOffset(0),
      dueDate: isoOffset(60),
      baseAmount: '8000',
      ratePct: '20',
      status: 'pending',
      notes: 'Contribución a la Seguridad Social del trimestre en curso.',
      createdAtDaysAgo: 15,
    },
    {
      key: 'tax_pan_sales_curr',
      business: 'panaderia-el-trigal',
      taxType: 'sales_tax',
      period: periodOffset(0),
      dueDate: isoOffset(22),
      baseAmount: '32000',
      ratePct: '10',
      status: 'pending',
      notes: 'Declaración mensual del Impuesto sobre ventas.',
      createdAtDaysAgo: 18,
    },
    {
      key: 'tax_pan_labor_prev',
      business: 'panaderia-el-trigal',
      taxType: 'labor_force_5pct',
      period: periodOffset(-1),
      dueDate: isoOffset(5),
      baseAmount: '14000',
      ratePct: '5',
      status: 'pending',
      notes: 'Nómina del mes anterior; vencimiento próximo.',
      createdAtDaysAgo: 12,
    },
    {
      key: 'tax_pan_social_paid',
      business: 'panaderia-el-trigal',
      taxType: 'social_security',
      period: periodOffset(-1),
      dueDate: isoOffset(-25),
      baseAmount: '9000',
      ratePct: '20',
      status: 'paid',
      paidAtDaysAgo: 30,
      notes: 'Pagado según planilla de la ONAT.',
      createdAtDaysAgo: 55,
    },
  ];
}

function buildDocuments(): DemoDocument[] {
  return [
    {
      key: 'doc_bodega_license',
      business: 'bodega-la-esquina',
      docType: 'license',
      title: 'Licencia de funcionamiento del punto de venta',
      docNumber: '2024-CP-0187',
      issuingAuthority: 'Gobierno Provincial de La Habana',
      issueDate: isoOffset(-400),
      expiryDate: isoOffset(20),
      fileName: 'licencia-funcionamiento-bodega.pdf',
      visibility: 'admin',
      description: 'Licencia vigente para la venta minorista de alimentos y abarrotes en el establecimiento.',
      createdAtDaysAgo: 90,
      links: [
        { entityType: 'cost_sheet', key: 'bodega_arroz' },
        { entityType: 'price_record', key: 'rec_refresco' },
      ],
    },
    {
      key: 'doc_bodega_sanitary',
      business: 'bodega-la-esquina',
      docType: 'sanitary',
      title: 'Certificado sanitario del punto de venta',
      docNumber: 'SAN-2026-0342',
      issuingAuthority: 'Dirección Municipal de Higiene y Epidemiología',
      issueDate: isoOffset(-330),
      expiryDate: isoOffset(-5),
      fileName: 'certificado-sanitario-bodega.pdf',
      visibility: 'private',
      description: 'Certificado de higiene de manipuladores y local; requiere renovación inmediata.',
      createdAtDaysAgo: 30,
      links: [{ entityType: 'cost_sheet', key: 'bodega_cafe' }],
    },
    {
      key: 'doc_bodega_invoice',
      business: 'bodega-la-esquina',
      docType: 'cost_backup',
      title: 'Factura de compra de arroz (lote del mes anterior)',
      docNumber: 'F-004512',
      issuingAuthority: 'Empresa Mayorista de Alimentos',
      issueDate: isoOffset(-35),
      expiryDate: null,
      fileName: 'factura-compra-arroz.pdf',
      visibility: 'private',
      description: 'Respaldo de compra de arroz a granel utilizado en la ficha de costos del arroz.',
      createdAtDaysAgo: 34,
      links: [{ entityType: 'cost_sheet', key: 'bodega_arroz' }],
    },
    {
      key: 'doc_bodega_tax_receipt',
      business: 'bodega-la-esquina',
      docType: 'tax',
      title: 'Comprobante de pago de la Fuerza de Trabajo',
      docNumber: 'BAN-2026-7781',
      issuingAuthority: 'Banco Metropolitano',
      issueDate: isoOffset(-38),
      expiryDate: null,
      fileName: 'comprobante-pago-fuerza-trabajo.pdf',
      visibility: 'admin',
      description: 'Evidencia del pago del impuesto por la utilización de la fuerza de trabajo.',
      createdAtDaysAgo: 38,
      links: [{ entityType: 'tax_obligation', key: 'tax_bodega_labor_paid' }],
    },
    {
      key: 'doc_pan_sanitary',
      business: 'panaderia-el-trigal',
      docType: 'sanitary',
      title: 'Licencia sanitaria de elaboración de alimentos',
      docNumber: 'SAN-PAN-2025-091',
      issuingAuthority: 'Ministerio de Salud Pública',
      issueDate: isoOffset(-300),
      expiryDate: isoOffset(120),
      fileName: 'licencia-sanitaria-panaderia.pdf',
      visibility: 'admin',
      description: 'Autorización sanitaria para la elaboración y venta de pan y dulces.',
      createdAtDaysAgo: 45,
      links: [{ entityType: 'cost_sheet', key: 'pan_flauta' }],
    },
    {
      key: 'doc_pan_flour_contract',
      business: 'panaderia-el-trigal',
      docType: 'contract',
      title: 'Contrato de suministro de harina',
      docNumber: 'CON-2026-014',
      issuingAuthority: 'Molinos de la Habana',
      issueDate: isoOffset(-60),
      expiryDate: isoOffset(45),
      fileName: 'contrato-suministro-harina.pdf',
      visibility: 'private',
      description: 'Contrato anual de suministro de harina de trigo e integral.',
      createdAtDaysAgo: 60,
      links: [
        { entityType: 'cost_sheet', key: 'pan_flauta' },
        { entityType: 'cost_sheet', key: 'pan_molde' },
      ],
    },
    {
      key: 'doc_pan_rnt',
      business: 'panaderia-el-trigal',
      docType: 'other',
      title: 'Certificado de inscripción en el Registro Nacional Tributario',
      docNumber: 'RNT-2025-3320',
      issuingAuthority: 'ONAT',
      issueDate: isoOffset(-370),
      expiryDate: null,
      fileName: 'certificado-rnt-panaderia.pdf',
      visibility: 'private',
      description: 'Inscripción vigente en el Registro Nacional Tributario.',
      createdAtDaysAgo: 120,
      links: [{ entityType: 'tax_obligation', key: 'tax_pan_sales_curr' }],
    },
  ];
}

async function buildSeedDocumentPdf(
  input: DemoDocument,
  businessName: string,
): Promise<Uint8Array> {
  const pdf = await createPdfBuilder('Buen Precio · Expediente del negocio');
  pdf.addTitle(input.title);
  pdf.addSubtitle(businessName);
  pdf.addHeading('Datos del documento');
  pdf.addKeyValue('Número', input.docNumber ?? '—');
  pdf.addKeyValue('Autoridad emisora', input.issuingAuthority ?? '—');
  pdf.addKeyValue('Fecha de emisión', input.issueDate ?? '—');
  pdf.addKeyValue('Fecha de vencimiento', input.expiryDate ?? 'Sin vencimiento');
  pdf.addHeading('Descripción');
  pdf.addParagraph(input.description);
  pdf.addSpacer(8);
  pdf.addParagraph(
    'Documento de ejemplo generado por el seed de datos demo de Buen Precio. No tiene validez legal.',
    { muted: true, size: 8 },
  );
  return pdf.toBytes();
}

async function storeDocumentFile(businessId: string, bytes: Uint8Array): Promise<string | null> {
  let kind: 'blob' | 'local';
  try {
    kind = documentStorageKind();
  } catch {
    return null;
  }
  const fileKey = `${businessId}/documentos/${randomUUID()}.pdf`;
  if (kind === 'blob') {
    await put(fileKey, Buffer.from(bytes), {
      access: 'private',
      contentType: 'application/pdf',
      addRandomSuffix: false,
    });
  } else {
    await saveLocalDocument(fileKey, Buffer.from(bytes));
  }
  return fileKey;
}

/**
 * Carga datos demo de costos, precios, tributos y documentos para los negocios
 * de María. Es idempotente porque el seed principal borra antes los usuarios
 * demo (y con ellos, en cascada, sus negocios y todo el módulo financiero).
 */
export async function seedDemoFinance(ctx: DemoFinanceContext): Promise<DemoFinanceResult> {
  const userId = requireMap(ctx.userIdByKey, DEMO_PASSWORD_OWNER, 'usuaria demo');

  // Tasas de cambio manuales de referencia (globales, cacheadas por moneda).
  // Se reemplazan las del seed anterior para que ejecutar el seed varias veces
  // no acumule filas duplicadas.
  await db.delete(exchangeRates).where(sql`${exchangeRates.rawPayload} @> '{"demo": true}'::jsonb`);
  await db.insert(exchangeRates).values(
    [
      { currency: 'USD' as const, rateCup: '410.000000' },
      { currency: 'MLC' as const, rateCup: '305.000000' },
      { currency: 'EUR' as const, rateCup: '465.000000' },
    ].map((rate) => ({
      source: EXCHANGE_RATE_SOURCE_MANUAL,
      currency: rate.currency,
      rateCup: rate.rateCup,
      fetchedAt: new Date(),
      rawPayload: { manual: true, demo: true },
    })),
  );

  const auditSeeds: AuditSeed[] = [
    {
      business: 'bodega-la-esquina',
      action: 'exchange_rates.manual',
      entityType: 'exchange_rate',
      entityId: null,
      payload: { currency: 'USD', rateCup: '410.000000' },
      daysAgo: 20,
    },
  ];

  const sheetIdByKey = new Map<string, string>();
  const sheetUnitCostByKey = new Map<string, string>();
  const priceRecordIdByKey = new Map<string, string>();
  const taxIdByKey = new Map<string, string>();
  const result: DemoFinanceResult = {
    costSheets: 0,
    priceRecords: 0,
    taxObligations: 0,
    documents: 0,
    documentLinks: 0,
    auditLogs: 0,
    exchangeRates: 3,
    skippedDocuments: 0,
  };

  for (const spec of buildSheets()) {
    const businessId = requireMap(ctx.businessIdBySlug, spec.business, 'negocio demo');
    const itemKey = spec.itemName ? `${spec.business}|${spec.itemName}` : null;
    const itemId = itemKey ? requireMap(ctx.itemIdByKey, itemKey, 'ítem demo') : null;
    const payloads = spec.items.map(toPayload);
    const calculation = calculateCostSheet({
      items: calcInputFromPayload(payloads),
      outputQuantity: spec.outputQuantity,
      desiredMarginPct: spec.desiredMarginPct,
      roundingRule: spec.roundingRule,
    });
    const frequency = spec.reviewFrequencyMonths ?? REVIEW_FREQUENCY_MONTHS;
    const [sheet] = await db
      .insert(costSheets)
      .values({
        businessId,
        itemId,
        name: spec.name,
        lineageId: randomUUID(),
        version: 1,
        status: spec.status,
        outputQuantity: spec.outputQuantity,
        totalDirectCost: calculation.totalDirectCost,
        totalIndirectCost: calculation.totalIndirectCost,
        totalTributes: calculation.totalTributes,
        totalCost: calculation.totalCost,
        unitCost: calculation.unitCost,
        desiredMarginPct: spec.desiredMarginPct,
        suggestedPrice: calculation.suggestedPrice,
        roundingRule: spec.roundingRule ?? DEFAULT_ROUNDING_RULE,
        calculationDate: spec.calculationDate,
        lastReviewDate: spec.lastReviewDate ?? null,
        nextReviewDate: addMonthsToDate(spec.calculationDate, frequency),
        reviewFrequencyMonths: frequency,
        normativeReference: spec.normativeReference ?? DEFAULT_COST_SHEET_REFERENCE,
        notes: spec.notes ?? null,
        createdBy: userId,
        createdAt: daysAgo(spec.createdAtDaysAgo),
        updatedAt: daysAgo(spec.updatedAtDaysAgo),
      })
      .returning();
    await db
      .insert(costSheetItems)
      .values(payloads.map((payload, index) => itemInsertValues(sheet.id, index, payload, calculation.items[index])));
    sheetIdByKey.set(spec.key, sheet.id);
    sheetUnitCostByKey.set(spec.key, sheet.unitCost);
    result.costSheets += 1;

    auditSeeds.push({
      business: spec.business,
      action: 'cost_sheet.created',
      entityType: 'cost_sheet',
      entityId: sheet.id,
      payload: { name: sheet.name, version: sheet.version, totalCost: sheet.totalCost, unitCost: sheet.unitCost },
      daysAgo: spec.createdAtDaysAgo,
    });
    if (spec.status === 'active') {
      auditSeeds.push({
        business: spec.business,
        action: 'cost_sheet.activated',
        entityType: 'cost_sheet',
        entityId: sheet.id,
        payload: { version: sheet.version, nextReviewDate: sheet.nextReviewDate },
        daysAgo: spec.activatedDaysAgo ?? spec.updatedAtDaysAgo,
      });
    }
    if (spec.status === 'archived') {
      auditSeeds.push({
        business: spec.business,
        action: 'cost_sheet.archived',
        entityType: 'cost_sheet',
        entityId: sheet.id,
        payload: { version: sheet.version },
        daysAgo: spec.updatedAtDaysAgo,
      });
    }
  }

  for (const spec of buildPriceRecords()) {
    const businessId = requireMap(ctx.businessIdBySlug, spec.business, 'negocio demo');
    const itemId = requireMap(
      ctx.itemIdByKey,
      `${spec.business}|${spec.itemName}`,
      'ítem de registro de precio',
    );
    const costSheetId = requireMap(sheetIdByKey, spec.sheetKey, 'ficha de costos demo');
    const unitCost = requireMap(sheetUnitCostByKey, spec.sheetKey, 'costo unitario demo');
    const roundingRule = spec.roundingRule ?? DEFAULT_ROUNDING_RULE;
    const calculation = calculateFinalPrice({
      unitCost,
      marginPct: spec.marginPct,
      marginType: spec.marginType,
      taxesPct: spec.taxesPct ?? '0',
      roundingRule,
      regulated: ctx.regulatedItemKeys.has(`${spec.business}|${spec.itemName}`),
    });
    if (calculation.exceedsCap) {
      throw new Error(`El registro de precio demo "${spec.key}" supera el tope de margen regulado`);
    }
    const effectiveTo = spec.effectiveTo ?? null;
    const [record] = await db
      .insert(priceFormationRecords)
      .values({
        businessId,
        itemId,
        costSheetId,
        baseCost: calculation.baseCost,
        marginPct: calculation.declaredMarginPct,
        marginType: spec.marginType,
        taxesPct: spec.taxesPct ?? '0',
        finalPrice: calculation.finalPrice,
        roundingRule,
        normativeBasis: spec.normativeBasis ?? DEFAULT_NORMATIVE_BASIS,
        exchangeRateSnapshot: null,
        effectiveFrom: spec.effectiveFrom,
        effectiveTo,
        status: spec.status,
        justification: spec.justification ?? null,
        appliedAt: spec.appliedDaysAgo != null ? daysAgo(spec.appliedDaysAgo) : null,
        appliedPrice: spec.appliedDaysAgo != null ? calculation.finalPrice : null,
        previousCatalogPrice: spec.previousCatalogPrice ?? null,
        createdBy: userId,
        createdAt: daysAgo(spec.createdAtDaysAgo),
        updatedAt: daysAgo(spec.appliedDaysAgo ?? spec.createdAtDaysAgo),
      })
      .returning();
    priceRecordIdByKey.set(spec.key, record.id);
    result.priceRecords += 1;

    auditSeeds.push({
      business: spec.business,
      action: 'price_record.created',
      entityType: 'price_record',
      entityId: record.id,
      payload: {
        itemId: record.itemId,
        costSheetId: record.costSheetId,
        finalPrice: record.finalPrice,
        marginPct: record.marginPct,
        marginType: record.marginType,
        regulated: calculation.isRegulated,
      },
      daysAgo: spec.createdAtDaysAgo,
    });
    if (spec.appliedDaysAgo != null) {
      auditSeeds.push({
        business: spec.business,
        action: 'price_record.applied',
        entityType: 'price_record',
        entityId: record.id,
        payload: {
          itemId: record.itemId,
          appliedPrice: record.appliedPrice,
          previousCatalogPrice: record.previousCatalogPrice,
        },
        daysAgo: spec.appliedDaysAgo,
      });
    }
  }

  for (const spec of buildTaxObligations()) {
    const businessId = requireMap(ctx.businessIdBySlug, spec.business, 'negocio demo');
    const costSheetId = spec.costSheetKey
      ? requireMap(sheetIdByKey, spec.costSheetKey, 'ficha de tributo demo')
      : null;
    const amount = calculateTaxAmount(spec.baseAmount, spec.ratePct);
    const updatedDaysAgo = spec.paidAtDaysAgo ?? spec.createdAtDaysAgo;
    const [row] = await db
      .insert(taxObligations)
      .values({
        businessId,
        costSheetId,
        taxType: spec.taxType,
        period: spec.period,
        dueDate: spec.dueDate,
        baseAmount: spec.baseAmount,
        ratePct: spec.ratePct,
        amount,
        status: spec.status,
        paidAt: spec.paidAtDaysAgo != null ? daysAgo(spec.paidAtDaysAgo) : null,
        notes: spec.notes ?? null,
        createdBy: userId,
        createdAt: daysAgo(spec.createdAtDaysAgo),
        updatedAt: daysAgo(updatedDaysAgo),
      })
      .returning();
    taxIdByKey.set(spec.key, row.id);
    result.taxObligations += 1;

    auditSeeds.push({
      business: spec.business,
      action: 'tax_obligation.created',
      entityType: 'tax_obligation',
      entityId: row.id,
      payload: { taxType: row.taxType, period: row.period, amount: row.amount, ratePct: row.ratePct },
      daysAgo: spec.createdAtDaysAgo,
    });
    if (spec.status === 'paid' && spec.paidAtDaysAgo != null) {
      auditSeeds.push({
        business: spec.business,
        action: 'tax_obligation.updated',
        entityType: 'tax_obligation',
        entityId: row.id,
        payload: { taxType: row.taxType, period: row.period, status: 'paid', paidAt: row.paidAt?.toISOString() },
        daysAgo: spec.paidAtDaysAgo,
      });
    }
  }

  for (const spec of buildDocuments()) {
    const businessId = requireMap(ctx.businessIdBySlug, spec.business, 'negocio demo');
    const businessName = requireMap(ctx.businessNameBySlug, spec.business, 'nombre de negocio demo');
    const bytes = await buildSeedDocumentPdf(spec, businessName);
    let fileKey: string | null;
    try {
      fileKey = await storeDocumentFile(businessId, bytes);
    } catch (error) {
      process.stdout.write(
        `  Aviso: no se pudo guardar el documento demo "${spec.title}": ${
          error instanceof Error ? error.message : String(error)
        }\n`,
      );
      fileKey = null;
    }
    if (!fileKey) {
      result.skippedDocuments += 1;
      continue;
    }
    const checksum = createHash('sha256').update(bytes).digest('hex');
    const createdAt = daysAgo(spec.createdAtDaysAgo);
    const [doc] = await db
      .insert(businessDocuments)
      .values({
        businessId,
        docType: spec.docType,
        title: spec.title,
        docNumber: spec.docNumber ?? null,
        issuingAuthority: spec.issuingAuthority ?? null,
        issueDate: spec.issueDate ?? null,
        expiryDate: spec.expiryDate ?? null,
        fileKey,
        fileName: spec.fileName,
        fileSize: bytes.length,
        mimeType: 'application/pdf',
        checksum,
        visibility: spec.visibility ?? 'private',
        uploadedBy: userId,
        createdAt,
        updatedAt: createdAt,
      })
      .returning();
    result.documents += 1;
    auditSeeds.push({
      business: spec.business,
      action: 'document.created',
      entityType: 'document',
      entityId: doc.id,
      payload: { docType: doc.docType, title: doc.title, fileName: doc.fileName, checksum: doc.checksum },
      daysAgo: spec.createdAtDaysAgo,
    });

    for (const link of spec.links) {
      let entityId: string | undefined;
      if (link.entityType === 'cost_sheet') entityId = sheetIdByKey.get(link.key);
      else if (link.entityType === 'price_record') entityId = priceRecordIdByKey.get(link.key);
      else entityId = taxIdByKey.get(link.key);
      if (!entityId) continue;
      const linkDaysAgo = Math.max(spec.createdAtDaysAgo - 1, 0);
      const [row] = await db
        .insert(businessDocumentLinks)
        .values({
          documentId: doc.id,
          businessId,
          entityType: link.entityType,
          entityId,
          createdAt: daysAgo(linkDaysAgo),
        })
        .returning();
      result.documentLinks += 1;
      auditSeeds.push({
        business: spec.business,
        action: 'document.linked',
        entityType: 'document',
        entityId: doc.id,
        payload: { linkId: row.id, entityType: row.entityType, entityId: row.entityId },
        daysAgo: linkDaysAgo,
      });
    }
  }

  if (auditSeeds.length > 0) {
    const values = auditSeeds.map((entry) => ({
      businessId: requireMap(ctx.businessIdBySlug, entry.business, 'negocio de auditoría demo'),
      userId,
      entityType: entry.entityType,
      entityId: entry.entityId,
      action: entry.action,
      payload: entry.payload,
      createdAt: daysAgo(entry.daysAgo),
    }));
    await db.insert(auditLogs).values(values);
    result.auditLogs = values.length;
  }

  return result;
}
