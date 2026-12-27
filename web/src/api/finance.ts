import type {
  ComplianceAlertLevel,
  CostItemType,
  CostSheetStatus,
  CurrencyCode,
  DocumentLinkEntityType,
  DocumentMimeType,
  DocumentType,
  DocumentVisibility,
  PriceCalculation,
  PriceMarginType,
  PriceRecordStatus,
  RoundingRule,
  TaxObligationStatus,
  TaxTypeCode,
} from '@buenprecio/shared';
import { API_BASE } from '@buenprecio/shared';
import { api, ApiError, downloadFromApi, triggerDownload } from './client';
import type { Business, BusinessItem } from './types';

// ---------------------------------------------------------------------------
// Tipos de respuesta del módulo de costos, precios, tributos y documentos
// ---------------------------------------------------------------------------

export type AlertInfo = { days: number | null; level: ComplianceAlertLevel };

export type BusinessOverview = Business & { items: BusinessItem[]; phones: string[] };

/** Contexto que el layout del módulo comparte con sus páginas hijas. */
export type BusinessFinanceOutletContext = {
  business: BusinessOverview;
  reloadBusiness: () => Promise<void>;
};

export type CostSheetItem = {
  id: string;
  costSheetId: string;
  position: number;
  type: CostItemType;
  name: string;
  unitMeasure: string | null;
  quantity: string;
  wastePct: string;
  unitCostOriginal: string;
  currencyOriginal: CurrencyCode;
  exchangeRateSnapshot: string;
  exchangeRateSource: string | null;
  unitCostCup: string;
  totalCost: string;
  isTaxOrContribution: boolean;
  taxRate: string | null;
  supplierNotes: string | null;
};

export type CostSheet = {
  id: string;
  businessId: string;
  itemId: string | null;
  name: string;
  lineageId: string;
  version: number;
  status: CostSheetStatus;
  outputQuantity: string;
  totalDirectCost: string;
  totalIndirectCost: string;
  totalTributes: string;
  totalCost: string;
  unitCost: string;
  desiredMarginPct: string;
  suggestedPrice: string;
  roundingRule: RoundingRule;
  calculationDate: string;
  lastReviewDate: string | null;
  nextReviewDate: string;
  reviewFrequencyMonths: number;
  normativeReference: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  reviewAlert: AlertInfo;
};

export type CostSheetWithItems = CostSheet & { items: CostSheetItem[]; itemName?: string | null };
export type CostSheetListItem = CostSheet & { itemName: string | null };

export type CostSheetItemInput = {
  type: CostItemType;
  name: string;
  unitMeasure?: string | null;
  quantity: string;
  wastePct?: string | null;
  unitCostOriginal: string;
  currencyOriginal: CurrencyCode;
  exchangeRateSnapshot?: string | null;
  exchangeRateSource?: string | null;
  isTaxOrContribution?: boolean;
  taxRate?: string | null;
  supplierNotes?: string | null;
};

export type CostSheetInput = {
  itemId?: string | null;
  name: string;
  outputQuantity: string;
  desiredMarginPct: string;
  roundingRule?: RoundingRule;
  calculationDate?: string;
  reviewFrequencyMonths?: number;
  normativeReference?: string | null;
  notes?: string | null;
  items: CostSheetItemInput[];
};

export type RateSnapshot = {
  currency: CurrencyCode;
  rateCup: string;
  source: string;
  fetchedAt: string;
};

export type ExchangeRatesResponse = {
  base: 'CUP';
  rates: RateSnapshot[];
  ttlMinutes: number;
  sourceConfigured: boolean;
  manualAllowed: boolean;
};

export type PriceRecord = {
  id: string;
  businessId: string;
  itemId: string | null;
  costSheetId: string;
  baseCost: string;
  marginPct: string;
  marginType: PriceMarginType;
  taxesPct: string;
  finalPrice: string;
  roundingRule: RoundingRule;
  normativeBasis: string;
  exchangeRateSnapshot: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: PriceRecordStatus;
  justification: string | null;
  appliedAt: string | null;
  appliedPrice: string | null;
  previousCatalogPrice: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  itemName: string | null;
  itemPrice: number | null;
  itemRegulated: boolean;
  sheetName: string | null;
  sheetVersion: number | null;
  sheetStatus: CostSheetStatus | null;
  catalogMarginPct: string | null;
  exceedsCap: boolean;
};

export type PriceRecordInput = {
  itemId?: string | null;
  costSheetId: string;
  marginPct: string;
  marginType: PriceMarginType;
  taxesPct?: string | null;
  roundingRule?: RoundingRule;
  normativeBasis: string;
  effectiveFrom?: string;
  effectiveTo?: string | null;
  justification?: string | null;
};

export type TaxObligation = {
  id: string;
  businessId: string;
  costSheetId: string | null;
  taxType: TaxTypeCode;
  period: string;
  dueDate: string | null;
  baseAmount: string;
  ratePct: string;
  amount: string;
  status: TaxObligationStatus;
  paidAt: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  dueAlert: AlertInfo;
};

export type TaxObligationInput = {
  costSheetId?: string | null;
  taxType: TaxTypeCode;
  period: string;
  dueDate?: string | null;
  baseAmount: string;
  ratePct: string;
  notes?: string | null;
};

export type DocumentLink = {
  id: string;
  entityType: DocumentLinkEntityType;
  entityId: string;
  entityLabel?: string;
  label?: string;
  name?: string | null;
};

export type BusinessDocument = {
  id: string;
  businessId: string;
  docType: DocumentType;
  title: string;
  docNumber: string | null;
  issuingAuthority: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  fileKey: string;
  fileName: string;
  fileSize: number;
  mimeType: DocumentMimeType;
  checksum: string;
  visibility: DocumentVisibility;
  uploadedBy: string | null;
  createdAt: string;
  updatedAt: string;
  expiryAlert: AlertInfo;
  links?: DocumentLink[];
};

export type UploadTarget = {
  storage: 'blob' | 'local';
  fileKey: string;
  uploadUrl: string;
  method: 'PUT' | 'POST';
  headers: Record<string, string>;
  expiresAt: string;
};

export type DocumentInput = {
  docType: DocumentType;
  title: string;
  docNumber?: string | null;
  issuingAuthority?: string | null;
  issueDate?: string | null;
  expiryDate?: string | null;
  fileKey: string;
  fileName: string;
  fileSize: number;
  mimeType: DocumentMimeType;
  checksum: string;
  visibility?: DocumentVisibility;
};

export type ComplianceResponse = {
  today: string;
  summary: {
    costSheets: { active: number; drafts: number; overdue: number; dueSoon: number };
    priceRecords: { active: number; regulatedBreaches: number; stale: number };
    taxes: { pending: number; overdue: number; dueSoon: number };
    documents: { total: number; expired: number; dueSoon: number };
  };
  alerts: Array<{
    id: string;
    category: 'cost_sheets' | 'taxes' | 'documents' | 'priceRecords';
    level: ComplianceAlertLevel;
    title: string;
    detail: string;
    date: string | null;
    entityId: string;
    href: string;
  }>;
  upcoming: {
    sheets: Array<{
      id: string;
      name: string;
      itemName: string | null;
      nextReviewDate: string;
      level: ComplianceAlertLevel;
      days: number | null;
    }>;
    taxes: Array<{
      id: string;
      taxType: string;
      period: string;
      dueDate: string | null;
      amount: string;
      level: ComplianceAlertLevel;
      days: number | null;
    }>;
    documents: Array<{
      id: string;
      title: string;
      docType: string;
      expiryDate: string | null;
      level: ComplianceAlertLevel;
      days: number | null;
    }>;
    documentsNext30: number;
  };
  recentAudit: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    payload: unknown;
    createdAt: string;
    userName: string | null;
  }>;
};

// ---------------------------------------------------------------------------
// Clientes del módulo
// ---------------------------------------------------------------------------

const base = (businessId: string) => `/businesses/${businessId}`;

function toQuery(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export function getBusinessOverview(businessId: string) {
  return api<{ business: BusinessOverview }>(base(businessId), { auth: true });
}

export function getCompliance(businessId: string) {
  return api<ComplianceResponse>(`${base(businessId)}/compliance`, { auth: true });
}

// Fichas de costos -----------------------------------------------------------

export function listCostSheets(
  businessId: string,
  query: { status?: string; itemId?: string; review?: string; page?: number; pageSize?: number } = {},
) {
  return api<{ items: CostSheetListItem[]; total: number; page: number; pageSize: number }>(
    `${base(businessId)}/cost-sheets${toQuery({
      status: query.status,
      itemId: query.itemId,
      review: query.review,
      page: query.page ? String(query.page) : undefined,
      pageSize: query.pageSize ? String(query.pageSize) : undefined,
    })}`,
    { auth: true },
  );
}

export function getCostSheetAlerts(businessId: string) {
  return api<{ today: string; overdue: CostSheetListItem[]; dueSoon: CostSheetListItem[] }>(
    `${base(businessId)}/cost-sheets/alerts`,
    { auth: true },
  );
}

export function getCostSheet(businessId: string, id: string) {
  return api<{ costSheet: CostSheetWithItems }>(`${base(businessId)}/cost-sheets/${id}`, { auth: true });
}

export function createCostSheet(businessId: string, payload: CostSheetInput) {
  return api<{ costSheet: CostSheetWithItems }>(`${base(businessId)}/cost-sheets`, {
    method: 'POST',
    body: payload,
    auth: true,
  });
}

export function updateCostSheet(businessId: string, id: string, payload: CostSheetInput) {
  return api<{ costSheet: CostSheetWithItems }>(`${base(businessId)}/cost-sheets/${id}`, {
    method: 'PUT',
    body: payload,
    auth: true,
  });
}

export function activateCostSheet(businessId: string, id: string) {
  return api<{ costSheet: CostSheetWithItems }>(`${base(businessId)}/cost-sheets/${id}/activate`, {
    method: 'POST',
    auth: true,
  });
}

export function archiveCostSheet(businessId: string, id: string) {
  return api<{ costSheet: CostSheetWithItems }>(`${base(businessId)}/cost-sheets/${id}/archive`, {
    method: 'POST',
    auth: true,
  });
}

export function reviewCostSheet(businessId: string, id: string, payload: { reviewDate?: string; notes?: string | null }) {
  return api<{ costSheet: CostSheetWithItems }>(`${base(businessId)}/cost-sheets/${id}/review`, {
    method: 'POST',
    body: payload,
    auth: true,
  });
}

export function newCostSheetVersion(businessId: string, id: string) {
  return api<{ costSheet: CostSheetWithItems }>(`${base(businessId)}/cost-sheets/${id}/new-version`, {
    method: 'POST',
    auth: true,
  });
}

export function downloadCostSheetExport(businessId: string, id: string, format: 'pdf' | 'csv', fallbackName: string) {
  return downloadFromApi(
    `${base(businessId)}/cost-sheets/${id}/export?format=${format}`,
    `${fallbackName}.${format}`,
  );
}

export function downloadInspectionPackage(businessId: string, id: string, fallbackName: string) {
  return downloadFromApi(`${base(businessId)}/cost-sheets/${id}/inspection-package.pdf`, `${fallbackName}.pdf`);
}

// Tasas de cambio ------------------------------------------------------------

export function getExchangeRates(businessId: string) {
  return api<ExchangeRatesResponse>(`${base(businessId)}/exchange-rates`, { auth: true });
}

export function refreshExchangeRates(businessId: string) {
  return api<ExchangeRatesResponse>(`${base(businessId)}/exchange-rates/refresh`, { method: 'POST', auth: true });
}

export function setManualExchangeRate(businessId: string, currency: 'USD' | 'MLC' | 'EUR', rateCup: string) {
  return api<ExchangeRatesResponse & { rate: RateSnapshot }>(`${base(businessId)}/exchange-rates/manual`, {
    method: 'PUT',
    body: { currency, rateCup },
    auth: true,
  });
}

// Registros de precio --------------------------------------------------------

export function listPriceRecords(
  businessId: string,
  query: { itemId?: string; status?: string; costSheetId?: string; regulated?: string } = {},
) {
  return api<{ items: PriceRecord[]; total: number }>(`${base(businessId)}/price-records${toQuery(query)}`, {
    auth: true,
  });
}

export function getPriceRecordAlerts(businessId: string) {
  return api<{ regulatedBreaches: PriceRecord[]; staleRecords: PriceRecord[] }>(
    `${base(businessId)}/price-records/alerts`,
    { auth: true },
  );
}

export function createPriceRecord(businessId: string, payload: PriceRecordInput) {
  return api<{ priceRecord: PriceRecord; calculation: PriceCalculation }>(`${base(businessId)}/price-records`, {
    method: 'POST',
    body: payload,
    auth: true,
  });
}

export function updatePriceRecord(businessId: string, id: string, payload: PriceRecordInput) {
  return api<{ priceRecord: PriceRecord; calculation: PriceCalculation }>(`${base(businessId)}/price-records/${id}`, {
    method: 'PUT',
    body: payload,
    auth: true,
  });
}

export function applyPriceRecord(businessId: string, id: string) {
  return api<{ priceRecord: PriceRecord; item: BusinessItem }>(
    `${base(businessId)}/price-records/${id}/apply-to-catalog`,
    { method: 'POST', auth: true },
  );
}

export function deletePriceRecord(businessId: string, id: string) {
  return api<null>(`${base(businessId)}/price-records/${id}`, { method: 'DELETE', auth: true });
}

// Tributos -------------------------------------------------------------------

export function listTaxObligations(
  businessId: string,
  query: { status?: string; taxType?: string; year?: string } = {},
) {
  return api<{ items: TaxObligation[]; total: number }>(
    `${base(businessId)}/tax-obligations${toQuery(query)}`,
    { auth: true },
  );
}

export function getTaxAlerts(businessId: string) {
  return api<{ today: string; overdue: TaxObligation[]; dueSoon: TaxObligation[] }>(
    `${base(businessId)}/tax-obligations/alerts`,
    { auth: true },
  );
}

export function createTaxObligation(businessId: string, payload: TaxObligationInput) {
  return api<{ taxObligation: TaxObligation }>(`${base(businessId)}/tax-obligations`, {
    method: 'POST',
    body: payload,
    auth: true,
  });
}

export function updateTaxObligation(
  businessId: string,
  id: string,
  payload: Partial<TaxObligationInput> & { status?: TaxObligationStatus },
) {
  return api<{ taxObligation: TaxObligation }>(`${base(businessId)}/tax-obligations/${id}`, {
    method: 'PUT',
    body: payload,
    auth: true,
  });
}

export function deleteTaxObligation(businessId: string, id: string) {
  return api<null>(`${base(businessId)}/tax-obligations/${id}`, { method: 'DELETE', auth: true });
}

// Documentos -----------------------------------------------------------------

export function requestDocumentUploadTarget(
  businessId: string,
  payload: { fileName: string; fileSize: number; mimeType: DocumentMimeType },
) {
  return api<UploadTarget>(`${base(businessId)}/documents/upload-target`, {
    method: 'POST',
    body: payload,
    auth: true,
  });
}

/** Sube el archivo al destino indicado por el API (Blob privado con PUT firmado o subida local multipart). */
export async function uploadDocumentFile(target: UploadTarget, file: File): Promise<void> {
  if (target.storage === 'blob') {
    const res = await fetch(target.uploadUrl, {
      method: target.method,
      headers: target.headers,
      body: file,
    });
    if (!res.ok) {
      throw new ApiError(res.status, 'No se pudo subir el archivo al almacenamiento externo');
    }
    return;
  }
  const form = new FormData();
  form.append('file', file);
  await api(target.uploadUrl, { method: 'POST', body: form, auth: true });
}

export function listDocuments(
  businessId: string,
  query: { docType?: string; q?: string; expiry?: string } = {},
) {
  return api<{ items: BusinessDocument[]; total: number }>(
    `${base(businessId)}/documents${toQuery(query)}`,
    { auth: true },
  );
}

export function getDocumentAlerts(businessId: string) {
  return api<{ today: string; expired: BusinessDocument[]; dueSoon: BusinessDocument[] }>(
    `${base(businessId)}/documents/alerts`,
    { auth: true },
  );
}

export function getDocument(businessId: string, id: string) {
  return api<{ document: BusinessDocument & { links: DocumentLink[] } }>(
    `${base(businessId)}/documents/${id}`,
    { auth: true },
  );
}

export function createDocument(businessId: string, payload: DocumentInput) {
  return api<{ document: BusinessDocument }>(`${base(businessId)}/documents`, {
    method: 'POST',
    body: payload,
    auth: true,
  });
}

export function updateDocument(
  businessId: string,
  id: string,
  payload: Partial<
    Pick<
      DocumentInput,
      'docType' | 'title' | 'docNumber' | 'issuingAuthority' | 'issueDate' | 'expiryDate' | 'visibility'
    >
  >,
) {
  return api<{ document: BusinessDocument }>(`${base(businessId)}/documents/${id}`, {
    method: 'PATCH',
    body: payload,
    auth: true,
  });
}

export function deleteDocument(businessId: string, id: string) {
  return api<null>(`${base(businessId)}/documents/${id}`, { method: 'DELETE', auth: true });
}

export function addDocumentLink(businessId: string, documentId: string, payload: { entityType: DocumentLinkEntityType; entityId: string }) {
  return api<{ link: DocumentLink }>(`${base(businessId)}/documents/${documentId}/links`, {
    method: 'POST',
    body: payload,
    auth: true,
  });
}

export function removeDocumentLink(businessId: string, documentId: string, linkId: string) {
  return api<null>(`${base(businessId)}/documents/${documentId}/links/${linkId}`, { method: 'DELETE', auth: true });
}

/** Descarga el archivo de un documento usando un enlace firmado de corta duración. */
export async function downloadDocument(businessId: string, doc: Pick<BusinessDocument, 'id' | 'fileName'>): Promise<void> {
  const target = await api<{ url: string; expiresAt: string }>(
    `${base(businessId)}/documents/${doc.id}/download-url`,
    { method: 'POST', auth: true },
  );
  const url = /^https?:\/\//i.test(target.url)
    ? target.url
    : target.url.startsWith(API_BASE)
      ? target.url
      : API_BASE + target.url;
  const res = await fetch(url);
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    const message = (data as { message?: string } | null)?.message ?? 'No se pudo descargar el archivo';
    throw new ApiError(res.status, message);
  }
  triggerDownload(await res.blob(), doc.fileName);
}
