import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  addMonthsToDate,
  CalcError,
  calculateCostSheet,
  calculateFinalPrice,
  calculateTaxAmount,
  expiryAlert,
  realMarginPct,
  REGULATED_MAX_MARGIN_PCT,
  todayIso,
} from '@buenprecio/shared';
import { buildApp } from '../src/app.js';
import { db } from '../src/db.js';
import { extractRatesFromPayload } from '../src/lib/exchange-rates.js';
import { hashPassword } from '../src/lib/password.js';
import {
  auditLogs,
  businessDocuments,
  businessItems,
  costSheets,
  taxObligations,
  users,
} from '../src/schema.js';
import { truncateAll } from './helpers.js';

const BASE = '/api/v1';

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterEach(async () => {
  await truncateAll(app);
});

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

function shiftIso(dateIso: string, days: number): string {
  const date = new Date(`${dateIso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function register(name: string, email: string) {
  const res = await app.inject({
    method: 'POST',
    url: `${BASE}/auth/register`,
    payload: { name, email, password: 'secreta123' },
  });
  return res.json() as { accessToken: string; user: { id: string } };
}

async function createAdmin() {
  const email = 'root@buenprecio.app';
  await db.insert(users).values({
    name: 'Root',
    email,
    passwordHash: await hashPassword('clave123'),
    role: 'administrador',
  });
  const login = await app.inject({
    method: 'POST',
    url: `${BASE}/auth/login`,
    payload: { email, password: 'clave123' },
  });
  return login.json() as { accessToken: string };
}

async function createProducer(name: string, email: string) {
  const { accessToken, user } = await register(name, email);
  await app.inject({
    method: 'POST',
    url: `${BASE}/me/producer-application`,
    headers: auth(accessToken),
  });
  const admin = await createAdmin();
  const list = await app.inject({
    method: 'GET',
    url: `${BASE}/admin/applications`,
    headers: auth(admin.accessToken),
  });
  const { id } = list.json().items[0];
  await app.inject({
    method: 'POST',
    url: `${BASE}/admin/applications/${id}/approve`,
    headers: auth(admin.accessToken),
  });
  const login = await app.inject({
    method: 'POST',
    url: `${BASE}/auth/login`,
    payload: { email, password: 'secreta123' },
  });
  return { ...(login.json() as { accessToken: string }), userId: user.id };
}

async function createBusiness(producerToken: string, name = 'Panadería Los Pinos') {
  const res = await app.inject({
    method: 'POST',
    url: `${BASE}/businesses`,
    headers: auth(producerToken),
    payload: { name, address: 'Calle 23 # 456, Vedado' },
  });
  expect(res.statusCode).toBe(201);
  return res.json().business.id as string;
}

const SAMPLE_ITEMS = [
  {
    type: 'material',
    name: 'Harina de trigo',
    unitMeasure: 'kg',
    quantity: '5',
    wastePct: '10',
    unitCostOriginal: '2',
    currencyOriginal: 'USD',
    exchangeRateSnapshot: '400',
    exchangeRateSource: 'Manual',
  },
  {
    type: 'labor_direct',
    name: 'Mano de obra directa',
    unitMeasure: 'hora',
    quantity: '2',
    unitCostOriginal: '150',
    currencyOriginal: 'CUP',
  },
  {
    type: 'tax_contribution',
    name: 'Impuesto Fuerza de Trabajo (5 %)',
    quantity: '1',
    unitCostOriginal: '50',
    currencyOriginal: 'CUP',
  },
];

function sheetPayload(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Pan sobado (ficha)',
    outputQuantity: '10',
    desiredMarginPct: '25',
    roundingRule: '0.05',
    items: SAMPLE_ITEMS,
    ...overrides,
  };
}

async function createActiveSheet(token: string, businessId: string, overrides: Record<string, unknown> = {}) {
  const created = await app.inject({
    method: 'POST',
    url: `${BASE}/businesses/${businessId}/cost-sheets`,
    headers: auth(token),
    payload: sheetPayload(overrides),
  });
  expect(created.statusCode).toBe(201);
  const sheet = created.json().costSheet;
  const activated = await app.inject({
    method: 'POST',
    url: `${BASE}/businesses/${businessId}/cost-sheets/${sheet.id}/activate`,
    headers: auth(token),
  });
  expect(activated.statusCode).toBe(200);
  return activated.json().costSheet as { id: string; unitCost: string; status: string };
}

async function createCatalogItem(token: string, businessId: string, regulated = true) {
  const res = await app.inject({
    method: 'POST',
    url: `${BASE}/businesses/${businessId}/items`,
    headers: auth(token),
    payload: {
      type: 'producto',
      name: 'Pan sobado',
      price: 100,
      unit: 'unidad',
      newCategoryName: 'Panadería',
      regulated,
    },
  });
  expect(res.statusCode).toBe(201);
  return res.json().item as { id: string; price: number; regulated: boolean };
}

describe('cálculos compartidos (Decimal)', () => {
  it('calcula la ficha: divisas con tasa snapshot, merma, tributos y redondeo', () => {
    const result = calculateCostSheet({
      outputQuantity: '10',
      desiredMarginPct: '25',
      roundingRule: '0.05',
      items: SAMPLE_ITEMS,
    });
    expect(result.items[0].unitCostCup).toBe('800.000000');
    expect(result.items[0].totalCost).toBe('4400.00');
    expect(result.totalDirectCost).toBe('4700.00');
    expect(result.totalIndirectCost).toBe('0.00');
    expect(result.totalTributes).toBe('50.00');
    expect(result.totalCost).toBe('4750.00');
    expect(result.unitCost).toBe('475.0000');
    // 475 × 1.25 = 593.75 ya múltiplo de 0.05
    expect(result.suggestedPrice).toBe('593.75');
  });

  it('redondea el precio sugerido a múltiplos de la regla configurada', () => {
    const base = {
      outputQuantity: '3',
      desiredMarginPct: '10',
      items: [{ type: 'material' as const, name: 'Tela', quantity: '1', unitCostOriginal: '10', currencyOriginal: 'CUP' as const }],
    };
    // costo unitario 3.3333; 3.3333 × 1.10 = 3.66663
    expect(calculateCostSheet({ ...base, roundingRule: 'none' }).suggestedPrice).toBe('3.67');
    expect(calculateCostSheet({ ...base, roundingRule: '0.01' }).suggestedPrice).toBe('3.67');
    expect(calculateCostSheet({ ...base, roundingRule: '0.05' }).suggestedPrice).toBe('3.65');
    expect(calculateCostSheet({ ...base, roundingRule: '0.10' }).suggestedPrice).toBe('3.70');
  });

  it('rechaza cantidades inválidas y tasas faltantes con código de error', () => {
    try {
      calculateCostSheet({ outputQuantity: '0', desiredMarginPct: '10', items: SAMPLE_ITEMS });
      throw new Error('debió fallar');
    } catch (error) {
      expect(error).toBeInstanceOf(CalcError);
      expect((error as CalcError).code).toBe('INVALID_OUTPUT_QUANTITY');
    }
    try {
      calculateCostSheet({
        outputQuantity: '10',
        desiredMarginPct: '10',
        items: [{ type: 'material', name: 'Importado', quantity: '1', unitCostOriginal: '5', currencyOriginal: 'EUR' }],
      });
      throw new Error('debió fallar');
    } catch (error) {
      expect(error).toBeInstanceOf(CalcError);
      expect((error as CalcError).code).toBe('MISSING_EXCHANGE_RATE');
    }
    expect(() => calculateCostSheet({ outputQuantity: '10', desiredMarginPct: '10', items: [] })).toThrow(CalcError);
  });

  it('calcula PVP con markup y evalúa el tope regulado del 30 % sobre el PVP redondeado', () => {
    const ok = calculateFinalPrice({
      unitCost: '475.0000',
      marginPct: '30',
      taxesPct: '0',
      roundingRule: '0.05',
      regulated: true,
    });
    expect(ok.finalPrice).toBe('617.50');
    expect(ok.realMarginPct).toBe('30.00');
    expect(ok.exceedsCap).toBe(false);
    expect(ok.capPct).toBe(30);

    const over = calculateFinalPrice({ unitCost: '475', marginPct: '31', marginType: 'regulated' });
    expect(over.exceedsCap).toBe(true);

    // El redondeo puede llevar el margen real por encima del 30 % aunque se declare 30 %.
    const rounding = calculateFinalPrice({
      unitCost: '0.79',
      marginPct: '30',
      roundingRule: '0.05',
      regulated: true,
    });
    expect(rounding.finalPrice).toBe('1.05');
    expect(Number(rounding.realMarginPct)).toBeGreaterThan(REGULATED_MAX_MARGIN_PCT);
    expect(rounding.exceedsCap).toBe(true);

    // Impuestos sobre ventas incluidos: PVP = costo × (1 + margen) × (1 + impuestos).
    const withTaxes = calculateFinalPrice({
      unitCost: '100',
      marginPct: '20',
      taxesPct: '10',
      roundingRule: '0.05',
    });
    expect(withTaxes.finalPrice).toBe('132.00');
    expect(withTaxes.realMarginPct).toBe('20.00');
    expect(withTaxes.exceedsCap).toBe(false);
    expect(withTaxes.capPct).toBeNull();
  });

  it('calcula margen real de catálogo e importe de tributos', () => {
    expect(realMarginPct({ unitCost: '475', catalogPrice: '617.5', taxesPct: '0' })).toBe('30.00');
    expect(realMarginPct({ unitCost: '100', catalogPrice: '132', taxesPct: '10' })).toBe('20.00');
    expect(calculateTaxAmount('1000', '5')).toBe('50.00');
    expect(calculateTaxAmount('333.33', '5')).toBe('16.67');
  });

  it('maneja fechas, revisiones semestrales y semáforo de vencimiento', () => {
    expect(addMonthsToDate('2026-08-31', 6)).toBe('2027-02-28');
    expect(addMonthsToDate('2026-01-15', 6)).toBe('2026-07-15');
    expect(expiryAlert(null)).toEqual({ days: null, level: 'ok' });
    expect(expiryAlert('2026-06-24', '2026-06-25')).toEqual({ days: -1, level: 'expired' });
    expect(expiryAlert('2026-07-01', '2026-06-25')).toEqual({ days: 6, level: 'urgent' });
    expect(expiryAlert('2026-07-05', '2026-06-25')).toEqual({ days: 10, level: 'warning' });
    expect(expiryAlert('2026-07-20', '2026-06-25')).toEqual({ days: 25, level: 'notice' });
    expect(expiryAlert('2026-09-01', '2026-06-25')).toEqual({ days: 68, level: 'ok' });
  });

  it('normaliza respuestas de elTOQUE TRMI a tasas por divisa', () => {
    const flat = extractRatesFromPayload({ date: '2026-06-25', USD: 400, MLC: 380.5, EUR: 435.25 });
    expect(flat).toEqual({ USD: '400.000000', MLC: '380.500000', EUR: '435.250000' });

    const nested = extractRatesFromPayload({
      rates: [
        { currency: 'usd', rate: '405,5' },
        { code: 'EUR', sell: 440 },
      ],
    });
    expect(nested).toEqual({ USD: '405.500000', EUR: '440.000000' });

    const objectShape = extractRatesFromPayload({ trmi: { USD: { value: 410 }, MLC: { value: -1 }, EUR: { value: 'abc' } } });
    expect(objectShape).toEqual({ USD: '410.000000' });
  });
});

describe('fichas de costos (API)', () => {
  it('crea borrador, edita, activa, revisa, versiona y archiva con trazabilidad', async () => {
    const producer = await createProducer('Luis', 'luis@ejemplo.com');
    const businessId = await createBusiness(producer.accessToken);

    const invalid = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/cost-sheets`,
      headers: auth(producer.accessToken),
      payload: sheetPayload({ outputQuantity: '0' }),
    });
    expect(invalid.statusCode).toBe(400);

    const missingRate = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/cost-sheets`,
      headers: auth(producer.accessToken),
      payload: sheetPayload({
        items: [{ type: 'material', name: 'Importado', quantity: '1', unitCostOriginal: '5', currencyOriginal: 'EUR' }],
      }),
    });
    expect(missingRate.statusCode).toBe(422);
    expect(missingRate.json().code).toBe('MISSING_EXCHANGE_RATE');

    const create = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/cost-sheets`,
      headers: auth(producer.accessToken),
      payload: sheetPayload(),
    });
    expect(create.statusCode).toBe(201);
    const sheet = create.json().costSheet;
    expect(sheet.status).toBe('draft');
    expect(sheet.version).toBe(1);
    expect(sheet.totalCost).toBe('4750.00');
    expect(sheet.unitCost).toBe('475.0000');
    expect(sheet.suggestedPrice).toBe('593.75');
    expect(sheet.items).toHaveLength(3);
    expect(sheet.items[0].exchangeRateSnapshot).toBe('400.000000');
    expect(sheet.reviewAlert.level).toBe('ok');

    const editDraft = await app.inject({
      method: 'PUT',
      url: `${BASE}/businesses/${businessId}/cost-sheets/${sheet.id}`,
      headers: auth(producer.accessToken),
      payload: sheetPayload({ desiredMarginPct: '30', notes: 'Actualizada antes de activar' }),
    });
    expect(editDraft.statusCode).toBe(200);
    expect(editDraft.json().costSheet.suggestedPrice).toBe('617.50');

    const today = todayIso();
    const activate = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/cost-sheets/${sheet.id}/activate`,
      headers: auth(producer.accessToken),
    });
    expect(activate.statusCode).toBe(200);
    const active = activate.json().costSheet;
    expect(active.status).toBe('active');
    expect(active.lastReviewDate).toBe(today);
    expect(active.nextReviewDate).toBe(addMonthsToDate(today, 6));

    const editActive = await app.inject({
      method: 'PUT',
      url: `${BASE}/businesses/${businessId}/cost-sheets/${sheet.id}`,
      headers: auth(producer.accessToken),
      payload: sheetPayload(),
    });
    expect(editActive.statusCode).toBe(409);
    expect(editActive.json().code).toBe('COST_SHEET_NOT_EDITABLE');

    const review = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/cost-sheets/${sheet.id}/review`,
      headers: auth(producer.accessToken),
      payload: { notes: 'Revisión semestral sin cambios de precios' },
    });
    expect(review.statusCode).toBe(200);
    expect(review.json().costSheet.lastReviewDate).toBe(today);
    expect(review.json().costSheet.nextReviewDate).toBe(addMonthsToDate(today, 6));

    const list = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/cost-sheets?status=active`,
      headers: auth(producer.accessToken),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().total).toBe(1);
    expect(list.json().items[0].reviewAlert.level).toBe('ok');

    const newVersion = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/cost-sheets/${sheet.id}/new-version`,
      headers: auth(producer.accessToken),
    });
    expect(newVersion.statusCode).toBe(201);
    const v2 = newVersion.json().costSheet;
    expect(v2.version).toBe(2);
    expect(v2.status).toBe('draft');
    expect(v2.lineageId).toBe(sheet.lineageId);
    expect(v2.items).toHaveLength(3);

    const reviewDraft = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/cost-sheets/${v2.id}/review`,
      headers: auth(producer.accessToken),
      payload: {},
    });
    expect(reviewDraft.statusCode).toBe(409);
    expect(reviewDraft.json().code).toBe('COST_SHEET_NOT_ACTIVE');

    const activateV2 = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/cost-sheets/${v2.id}/activate`,
      headers: auth(producer.accessToken),
    });
    expect(activateV2.statusCode).toBe(200);
    const v1After = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/cost-sheets/${sheet.id}`,
      headers: auth(producer.accessToken),
    });
    expect(v1After.json().costSheet.status).toBe('archived');

    const archive = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/cost-sheets/${v2.id}/archive`,
      headers: auth(producer.accessToken),
    });
    expect(archive.statusCode).toBe(200);
    expect(archive.json().costSheet.status).toBe('archived');

    const logs = await db.select().from(auditLogs).where(eq(auditLogs.businessId, businessId));
    const actions = logs.map((log) => log.action);
    expect(actions).toContain('cost_sheet.created');
    expect(actions).toContain('cost_sheet.updated');
    expect(actions).toContain('cost_sheet.activated');
    expect(actions).toContain('cost_sheet.reviewed');
    expect(actions).toContain('cost_sheet.versioned');
    expect(actions).toContain('cost_sheet.archived');
  });

  it('aísla los módulos por negocio y permite al administrador entrar', async () => {
    const p1 = await createProducer('Luis', 'luis@ejemplo.com');
    const p2 = await createProducer('Marta', 'marta@ejemplo.com');
    const b1 = await createBusiness(p1.accessToken, 'Negocio de Luis');
    const b2 = await createBusiness(p2.accessToken, 'Negocio de Marta');
    const sheet = await createActiveSheet(p1.accessToken, b1);

    const foreignRead = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${b1}/cost-sheets/${sheet.id}`,
      headers: auth(p2.accessToken),
    });
    expect(foreignRead.statusCode).toBe(403);

    const foreignCreate = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${b1}/cost-sheets`,
      headers: auth(p2.accessToken),
      payload: sheetPayload(),
    });
    expect(foreignCreate.statusCode).toBe(403);

    const foreignCompliance = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${b1}/compliance`,
      headers: auth(p2.accessToken),
    });
    expect(foreignCompliance.statusCode).toBe(403);

    const foreignList = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${b1}/cost-sheets`,
      headers: auth(p2.accessToken),
    });
    expect(foreignList.statusCode).toBe(403);

    const foreignItemLink = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${b2}/cost-sheets`,
      headers: auth(p2.accessToken),
      payload: sheetPayload({ itemId: (await createCatalogItem(p1.accessToken, b1, false)).id }),
    });
    expect(foreignItemLink.statusCode).toBe(400);

    const admin = await createAdmin();
    const adminRead = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${b1}/cost-sheets/${sheet.id}`,
      headers: auth(admin.accessToken),
    });
    expect(adminRead.statusCode).toBe(200);

    const adminCompliance = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${b2}/compliance`,
      headers: auth(admin.accessToken),
    });
    expect(adminCompliance.statusCode).toBe(200);
  });

  it('exporta PDF, CSV y expediente de inspección', async () => {
    const producer = await createProducer('Luis', 'luis@ejemplo.com');
    const businessId = await createBusiness(producer.accessToken);
    const sheet = await createActiveSheet(producer.accessToken, businessId);

    const pdf = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/cost-sheets/${sheet.id}/export?format=pdf`,
      headers: auth(producer.accessToken),
    });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.rawPayload.subarray(0, 5).toString('latin1')).toBe('%PDF-');

    const csv = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/cost-sheets/${sheet.id}/export?format=csv`,
      headers: auth(producer.accessToken),
    });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body.charCodeAt(0)).toBe(0xfeff);
    expect(csv.body).toContain('Ficha de costos y gastos');
    expect(csv.body).toContain('Harina de trigo');

    const pkg = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/cost-sheets/${sheet.id}/inspection-package.pdf`,
      headers: auth(producer.accessToken),
    });
    expect(pkg.statusCode).toBe(200);
    expect(pkg.rawPayload.subarray(0, 5).toString('latin1')).toBe('%PDF-');

    const draft = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/cost-sheets`,
      headers: auth(producer.accessToken),
      payload: sheetPayload({ name: 'Borrador' }),
    });
    const draftPkg = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/cost-sheets/${draft.json().costSheet.id}/inspection-package.pdf`,
      headers: auth(producer.accessToken),
    });
    expect(draftPkg.statusCode).toBe(409);
    expect(draftPkg.json().code).toBe('COST_SHEET_NOT_ACTIVE');
  });

  it('detecta fichas activas con revisión vencida o próxima a vencer', async () => {
    const producer = await createProducer('Luis', 'luis@ejemplo.com');
    const businessId = await createBusiness(producer.accessToken);
    const today = todayIso();
    const overdue = await createActiveSheet(producer.accessToken, businessId, { name: 'Vencida' });
    const dueSoon = await createActiveSheet(producer.accessToken, businessId, { name: 'Próxima' });
    const ok = await createActiveSheet(producer.accessToken, businessId, { name: 'Vigente' });
    const [overdueRow] = await db
      .update(costSheets)
      .set({ nextReviewDate: shiftIso(today, -1) })
      .where(eq(costSheets.id, overdue.id))
      .returning();
    expect(overdueRow.nextReviewDate).toBe(shiftIso(today, -1));
    await db
      .update(costSheets)
      .set({ nextReviewDate: shiftIso(today, 5) })
      .where(eq(costSheets.id, dueSoon.id));

    const alerts = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/cost-sheets/alerts`,
      headers: auth(producer.accessToken),
    });
    expect(alerts.statusCode).toBe(200);
    const body = alerts.json();
    expect(body.overdue.map((row: { id: string }) => row.id)).toEqual([overdue.id]);
    expect(body.dueSoon.map((row: { id: string }) => row.id)).toEqual([dueSoon.id]);
    expect(body.overdue[0].reviewAlert.level).toBe('expired');
    expect(body.dueSoon[0].reviewAlert.level).toBe('urgent');
    expect(ok.id).toBeTruthy();
  });
});

describe('formación de precios (API)', () => {
  it('exige ficha activa, respeta el tope regulado y aplica el precio al catálogo con snapshot', async () => {
    const producer = await createProducer('Luis', 'luis@ejemplo.com');
    const businessId = await createBusiness(producer.accessToken);
    const item = await createCatalogItem(producer.accessToken, businessId, true);
    expect(item.regulated).toBe(true);

    const draft = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/cost-sheets`,
      headers: auth(producer.accessToken),
      payload: sheetPayload(),
    });
    const draftId = draft.json().costSheet.id;
    const pricePayload = (overrides: Record<string, unknown> = {}) => ({
      itemId: item.id,
      costSheetId: draftId,
      marginPct: '30',
      marginType: 'regulated',
      taxesPct: '0',
      roundingRule: '0.05',
      normativeBasis: 'Resolución 225',
      ...overrides,
    });

    const fromDraft = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/price-records`,
      headers: auth(producer.accessToken),
      payload: pricePayload(),
    });
    expect(fromDraft.statusCode).toBe(409);
    expect(fromDraft.json().code).toBe('COST_SHEET_NOT_ACTIVE');

    const sheet = await createActiveSheet(producer.accessToken, businessId);
    const activePayload = (overrides: Record<string, unknown> = {}) => pricePayload({ costSheetId: sheet.id, ...overrides });

    const exceeded = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/price-records`,
      headers: auth(producer.accessToken),
      payload: activePayload({ marginPct: '31' }),
    });
    expect(exceeded.statusCode).toBe(422);
    expect(exceeded.json().code).toBe('REGULATED_MARGIN_EXCEEDED');

    const created = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/price-records`,
      headers: auth(producer.accessToken),
      payload: activePayload(),
    });
    expect(created.statusCode).toBe(201);
    const record = created.json().priceRecord;
    expect(record.baseCost).toBe('475.0000');
    expect(record.finalPrice).toBe('617.50');
    expect(record.status).toBe('active');
    expect(record.itemRegulated).toBe(true);
    expect(created.json().calculation.realMarginPct).toBe('30.00');

    const applied = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/price-records/${record.id}/apply-to-catalog`,
      headers: auth(producer.accessToken),
    });
    expect(applied.statusCode).toBe(200);
    expect(applied.json().item.price).toBe(617.5);
    expect(applied.json().priceRecord.appliedPrice).toBe('617.50');
    expect(applied.json().priceRecord.previousCatalogPrice).toBe('100.00');

    const editApplied = await app.inject({
      method: 'PUT',
      url: `${BASE}/businesses/${businessId}/price-records/${record.id}`,
      headers: auth(producer.accessToken),
      payload: activePayload({ marginPct: '20' }),
    });
    expect(editApplied.statusCode).toBe(409);
    expect(editApplied.json().code).toBe('PRICE_RECORD_APPLIED');

    const deleteApplied = await app.inject({
      method: 'DELETE',
      url: `${BASE}/businesses/${businessId}/price-records/${record.id}`,
      headers: auth(producer.accessToken),
    });
    expect(deleteApplied.statusCode).toBe(409);

    // Un nuevo registro del mismo producto sustituye al activo anterior.
    const second = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/price-records`,
      headers: auth(producer.accessToken),
      payload: activePayload({ marginPct: '20' }),
    });
    expect(second.statusCode).toBe(201);
    expect(second.json().priceRecord.finalPrice).toBe('570.00');
    const list = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/price-records?itemId=${item.id}`,
      headers: auth(producer.accessToken),
    });
    const statuses = Object.fromEntries(
      (list.json().items as Array<{ id: string; status: string }>).map((row) => [row.id, row.status]),
    );
    expect(statuses[record.id]).toBe('superseded');
    expect(statuses[second.json().priceRecord.id]).toBe('active');

    // Un producto no regulado puede superar el 30 %.
    const free = await createCatalogItem(producer.accessToken, businessId, false);
    const freeItem = free.id;
    const freeRecord = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/price-records`,
      headers: auth(producer.accessToken),
      payload: activePayload({ itemId: freeItem, marginPct: '80', marginType: 'commercial' }),
    });
    expect(freeRecord.statusCode).toBe(201);
    expect(freeRecord.json().priceRecord.itemRegulated).toBe(false);
    expect(freeRecord.json().calculation.exceedsCap).toBe(false);

    // Si el precio del catálogo se cambia a mano por encima del tope, la alerta lo detecta.
    await db.update(businessItems).set({ price: 900 }).where(eq(businessItems.id, item.id));
    const alerts = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/price-records/alerts`,
      headers: auth(producer.accessToken),
    });
    expect(alerts.statusCode).toBe(200);
    expect(alerts.json().regulatedBreaches).toHaveLength(1);
    expect(alerts.json().regulatedBreaches[0].itemName).toBe('Pan sobado');
    expect(Number(alerts.json().regulatedBreaches[0].catalogMarginPct)).toBeGreaterThan(30);

    const logs = await db.select().from(auditLogs).where(eq(auditLogs.businessId, businessId));
    expect(logs.map((log) => log.action)).toContain('price_record.applied');
  });
});

describe('tributos (API)', () => {
  it('registra obligaciones, calcula el importe, controla duplicados y vencimientos', async () => {
    const producer = await createProducer('Luis', 'luis@ejemplo.com');
    const businessId = await createBusiness(producer.accessToken);
    const today = todayIso();

    const create = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/tax-obligations`,
      headers: auth(producer.accessToken),
      payload: {
        taxType: 'labor_force_5pct',
        period: '2026-12',
        dueDate: shiftIso(today, -3),
        baseAmount: '1000',
        ratePct: '5',
        notes: 'Nómina de diciembre',
      },
    });
    expect(create.statusCode).toBe(201);
    const tax = create.json().taxObligation;
    expect(tax.amount).toBe('50.00');
    expect(tax.status).toBe('pending');
    expect(tax.dueAlert.level).toBe('expired');

    const duplicate = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/tax-obligations`,
      headers: auth(producer.accessToken),
      payload: { taxType: 'labor_force_5pct', period: '2026-12', baseAmount: '500', ratePct: '5' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().code).toBe('TAX_OBLIGATION_DUPLICATE');

    const soon = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/tax-obligations`,
      headers: auth(producer.accessToken),
      payload: {
        taxType: 'sales_tax',
        period: '2026-12',
        dueDate: shiftIso(today, 3),
        baseAmount: '2000',
        ratePct: '10',
      },
    });
    expect(soon.statusCode).toBe(201);
    expect(soon.json().taxObligation.amount).toBe('200.00');
    expect(soon.json().taxObligation.dueAlert.level).toBe('urgent');

    const paid = await app.inject({
      method: 'PUT',
      url: `${BASE}/businesses/${businessId}/tax-obligations/${tax.id}`,
      headers: auth(producer.accessToken),
      payload: { status: 'paid', baseAmount: '1200' },
    });
    expect(paid.statusCode).toBe(200);
    expect(paid.json().taxObligation.status).toBe('paid');
    expect(paid.json().taxObligation.amount).toBe('60.00');
    expect(paid.json().taxObligation.paidAt).toBeTruthy();
    expect(paid.json().taxObligation.dueAlert.level).toBe('ok');

    const alerts = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/tax-obligations/alerts`,
      headers: auth(producer.accessToken),
    });
    expect(alerts.json().overdue).toHaveLength(0);
    expect(alerts.json().dueSoon.map((row: { id: string }) => row.id)).toEqual([soon.json().taxObligation.id]);

    const invalid = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/tax-obligations`,
      headers: auth(producer.accessToken),
      payload: { taxType: 'sales_tax', period: '2026-13', baseAmount: '10', ratePct: '5' },
    });
    expect(invalid.statusCode).toBe(400);

    const remove = await app.inject({
      method: 'DELETE',
      url: `${BASE}/businesses/${businessId}/tax-obligations/${tax.id}`,
      headers: auth(producer.accessToken),
    });
    expect(remove.statusCode).toBe(204);
  });
});

describe('documentos y almacenamiento (API)', () => {
  function multipartBody(file: Buffer, filename: string, mime: string) {
    const boundary = '----buenpreciotestboundary';
    const head = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`,
    );
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    return { body: Buffer.concat([head, file, tail]), contentType: `multipart/form-data; boundary=${boundary}` };
  }

  it('sube, registra con checksum, vincula, descarga con firma y elimina', async () => {
    const producer = await createProducer('Luis', 'luis@ejemplo.com');
    const businessId = await createBusiness(producer.accessToken);
    const sheet = await createActiveSheet(producer.accessToken, businessId);
    const today = todayIso();

    // El entorno de test no tiene Blob configurado: debe usar el almacenamiento local.
    const targetRes = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/documents/upload-target`,
      headers: auth(producer.accessToken),
      payload: { fileName: 'licencia.pdf', fileSize: 1024, mimeType: 'application/pdf' },
    });
    expect(targetRes.statusCode).toBe(200);
    const target = targetRes.json();
    expect(target.storage).toBe('local');
    expect(target.method).toBe('POST');
    expect(target.fileKey.startsWith(`${businessId}/documentos/`)).toBe(true);

    // Un documento sin archivo subido no se puede registrar.
    const missing = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/documents`,
      headers: auth(producer.accessToken),
      payload: {
        docType: 'license',
        title: 'Licencia sanitaria',
        fileKey: target.fileKey,
        fileName: 'licencia.pdf',
        fileSize: 1024,
        mimeType: 'application/pdf',
        checksum: 'a'.repeat(64),
      },
    });
    expect(missing.statusCode).toBe(409);
    expect(missing.json().code).toBe('DOCUMENT_FILE_MISSING');

    const fileContent = Buffer.from('%PDF-1.4\n% documento de prueba Buen Precio\n');
    const mp = multipartBody(fileContent, 'licencia.pdf', 'application/pdf');
    const upload = await app.inject({
      method: 'POST',
      url: `${BASE}${target.uploadUrl}`,
      headers: { ...auth(producer.accessToken), 'content-type': mp.contentType },
      payload: mp.body,
    });
    expect(upload.statusCode).toBe(201);
    expect(upload.json().size).toBe(fileContent.length);

    const checksum = createHash('sha256').update(fileContent).digest('hex');
    const created = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/documents`,
      headers: auth(producer.accessToken),
      payload: {
        docType: 'license',
        title: 'Licencia sanitaria',
        docNumber: 'LS-2026-001',
        issuingAuthority: 'Ministerio de Salud Pública',
        issueDate: shiftIso(today, -100),
        expiryDate: shiftIso(today, 20),
        fileKey: target.fileKey,
        fileName: 'licencia.pdf',
        fileSize: fileContent.length,
        mimeType: 'application/pdf',
        checksum,
        visibility: 'private',
      },
    });
    expect(created.statusCode).toBe(201);
    const doc = created.json().document;
    expect(doc.checksum).toBe(checksum);
    expect(doc.expiryAlert.level).toBe('notice');

    const link = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/documents/${doc.id}/links`,
      headers: auth(producer.accessToken),
      payload: { entityType: 'cost_sheet', entityId: sheet.id },
    });
    expect(link.statusCode).toBe(201);
    expect(link.json().link.entityType).toBe('cost_sheet');
    const linkAgain = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/documents/${doc.id}/links`,
      headers: auth(producer.accessToken),
      payload: { entityType: 'cost_sheet', entityId: sheet.id },
    });
    expect(linkAgain.statusCode).toBe(201);
    expect(linkAgain.json().link.id).toBe(link.json().link.id);

    const list = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/documents?q=licencia`,
      headers: auth(producer.accessToken),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().total).toBe(1);
    expect(list.json().items[0].links).toHaveLength(1);

    const detail = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/documents/${doc.id}`,
      headers: auth(producer.accessToken),
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().document.links[0].name).toContain('Pan sobado');

    const download = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/documents/${doc.id}/download-url`,
      headers: auth(producer.accessToken),
    });
    expect(download.statusCode).toBe(200);
    const { url } = download.json();
    expect(url).toContain(`/api/v1/documents/${doc.id}/file`);
    expect(url).toContain('sig=');

    const file = await app.inject({ method: 'GET', url });
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toContain('application/pdf');
    expect(file.rawPayload.equals(fileContent)).toBe(true);

    const tamperedUrl = url.replace(/sig=([0-9a-f])/, (_match, first: string) => `sig=${first === '0' ? '1' : '0'}`);
    const tampered = await app.inject({ method: 'GET', url: tamperedUrl });
    expect(tampered.statusCode).toBe(403);

    const alerts = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/documents/alerts`,
      headers: auth(producer.accessToken),
    });
    expect(alerts.json().dueSoon.map((row: { id: string }) => row.id)).toEqual([doc.id]);

    const updated = await app.inject({
      method: 'PATCH',
      url: `${BASE}/businesses/${businessId}/documents/${doc.id}`,
      headers: auth(producer.accessToken),
      payload: { title: 'Licencia sanitaria renovada', expiryDate: shiftIso(today, 6) },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().document.expiryAlert.level).toBe('urgent');

    const unlink = await app.inject({
      method: 'DELETE',
      url: `${BASE}/businesses/${businessId}/documents/${doc.id}/links/${link.json().link.id}`,
      headers: auth(producer.accessToken),
    });
    expect(unlink.statusCode).toBe(204);

    const localPath = resolve(process.cwd(), 'uploads', 'documents', ...target.fileKey.split('/'));
    expect(existsSync(localPath)).toBe(true);

    const remove = await app.inject({
      method: 'DELETE',
      url: `${BASE}/businesses/${businessId}/documents/${doc.id}`,
      headers: auth(producer.accessToken),
    });
    expect(remove.statusCode).toBe(204);
    expect(existsSync(localPath)).toBe(false);

    const afterDelete = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/documents/${doc.id}/download-url`,
      headers: auth(producer.accessToken),
    });
    expect(afterDelete.statusCode).toBe(404);
  });
});

describe('tasas de cambio y cumplimiento (API)', () => {
  it('permite tasas manuales en caché y avisa cuando elTOQUE no está configurado', async () => {
    const producer = await createProducer('Luis', 'luis@ejemplo.com');
    const businessId = await createBusiness(producer.accessToken);

    const initial = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/exchange-rates`,
      headers: auth(producer.accessToken),
    });
    expect(initial.statusCode).toBe(200);
    expect(initial.json().base).toBe('CUP');
    expect(initial.json().rates).toEqual([]);

    const manual = await app.inject({
      method: 'PUT',
      url: `${BASE}/businesses/${businessId}/exchange-rates/manual`,
      headers: auth(producer.accessToken),
      payload: { currency: 'USD', rateCup: '425.5' },
    });
    expect(manual.statusCode).toBe(200);
    expect(manual.json().rate.currency).toBe('USD');
    expect(manual.json().rate.rateCup).toBe('425.500000');
    expect(manual.json().rate.source).toBe('Manual');

    await app.inject({
      method: 'PUT',
      url: `${BASE}/businesses/${businessId}/exchange-rates/manual`,
      headers: auth(producer.accessToken),
      payload: { currency: 'EUR', rateCup: '460' },
    });
    const latest = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/exchange-rates`,
      headers: auth(producer.accessToken),
    });
    const usd = latest.json().rates.find((rate: { currency: string }) => rate.currency === 'USD');
    expect(usd.rateCup).toBe('425.500000');

    const bad = await app.inject({
      method: 'PUT',
      url: `${BASE}/businesses/${businessId}/exchange-rates/manual`,
      headers: auth(producer.accessToken),
      payload: { currency: 'CUP', rateCup: '1' },
    });
    expect(bad.statusCode).toBe(400);

    const refresh = await app.inject({
      method: 'POST',
      url: `${BASE}/businesses/${businessId}/exchange-rates/refresh`,
      headers: auth(producer.accessToken),
    });
    // En test no hay ELTOQUE_API_TOKEN: respuesta controlada y las tasas manuales siguen disponibles.
    expect(refresh.statusCode).toBe(503);
    expect(refresh.json().code).toBe('EXCHANGE_RATES_NOT_CONFIGURED');
  });

  it('resume el cumplimiento del negocio y ordena las alertas', async () => {
    const producer = await createProducer('Luis', 'luis@ejemplo.com');
    const businessId = await createBusiness(producer.accessToken);
    const today = todayIso();
    const sheet = await createActiveSheet(producer.accessToken, businessId);
    await db
      .update(costSheets)
      .set({ nextReviewDate: shiftIso(today, -2) })
      .where(eq(costSheets.id, sheet.id));
    await db.insert(taxObligations).values({
      businessId,
      taxType: 'sales_tax',
      period: '2026-11',
      dueDate: shiftIso(today, 4),
      baseAmount: '1000.00',
      ratePct: '10.00',
      amount: '100.00',
    });
    await db.insert(businessDocuments).values({
        businessId,
        docType: 'license',
        title: 'Licencia vencida',
        fileKey: `${businessId}/documentos/licencia.pdf`,
        fileName: 'licencia.pdf',
        fileSize: 100,
        mimeType: 'application/pdf',
        checksum: 'b'.repeat(64),
        expiryDate: shiftIso(today, -10),
      });

    const res = await app.inject({
      method: 'GET',
      url: `${BASE}/businesses/${businessId}/compliance`,
      headers: auth(producer.accessToken),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.today).toBe(today);
    expect(body.summary.costSheets.active).toBe(1);
    expect(body.summary.costSheets.overdue).toBe(1);
    expect(body.summary.taxes.pending).toBe(1);
    expect(body.summary.taxes.dueSoon).toBe(1);
    expect(body.summary.documents.expired).toBe(1);
    const categories = body.alerts.map((alert: { category: string }) => alert.category);
    expect(categories).toContain('cost_sheets');
    expect(categories).toContain('taxes');
    expect(categories).toContain('documents');
    // Las alertas vencidas van primero (orden por fecha ascendente).
    expect(body.alerts[0].level).toBe('expired');
    expect(body.upcoming.sheets[0].id).toBe(sheet.id);
    expect(body.recentAudit.length).toBeGreaterThan(0);
  });
});
