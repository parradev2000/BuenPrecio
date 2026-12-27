import type { FastifyInstance } from 'fastify';
import { and, desc, eq, ne } from 'drizzle-orm';
import {
  calculateFinalPrice,
  DEFAULT_NORMATIVE_BASIS,
  DEFAULT_ROUNDING_RULE,
  priceRecordInputSchema,
  realMarginPct,
  REGULATED_MAX_MARGIN_PCT,
  ROUNDING_RULES,
  todayIso,
  type PriceCalculation,
  type RoundingRule,
} from '@buenprecio/shared';
import { db } from '../db.js';
import { ownedBusiness } from '../lib/access.js';
import { recordAudit } from '../lib/audit.js';
import { sendError, sendProblem } from '../lib/errors.js';
import { respondCalcError } from '../lib/finance.js';
import { requireRole } from '../middleware/auth.js';
import {
  businessItems,
  costSheets,
  priceFormationRecords,
  type BusinessItem,
  type CostSheet,
  type PriceFormationRecord,
} from '../schema.js';
import type { PriceRecordPayload } from '@buenprecio/shared';

function toRoundingRule(value: string | undefined): RoundingRule | undefined {
  return value && (ROUNDING_RULES as readonly string[]).includes(value) ? (value as RoundingRule) : undefined;
}

function computePrice(
  payload: Pick<PriceRecordPayload, 'marginPct' | 'marginType' | 'taxesPct' | 'roundingRule'>,
  unitCost: string,
  regulated: boolean,
): PriceCalculation {
  return calculateFinalPrice({
    unitCost,
    marginPct: payload.marginPct,
    marginType: payload.marginType,
    taxesPct: payload.taxesPct ?? '0',
    roundingRule: payload.roundingRule,
    regulated,
  });
}

function regulatedMessage(calc: PriceCalculation): string {
  return (
    `El margen declarado (${calc.declaredMarginPct} %) o el margen real del PVP redondeado (${calc.realMarginPct} %) ` +
    `supera el tope del ${REGULATED_MAX_MARGIN_PCT} % para productos regulados`
  );
}

/** Margen real del precio de catálogo frente al costo de la ficha (con impuestos). */
function catalogMargin(item: BusinessItem | null | undefined, record: PriceFormationRecord) {
  if (!item) return null;
  return realMarginPct({
    unitCost: record.baseCost,
    catalogPrice: item.price,
    taxesPct: record.taxesPct,
  });
}

function withDerived(record: PriceFormationRecord, item: BusinessItem | null | undefined, sheet?: CostSheet | null) {
  const margin = catalogMargin(item, record);
  const exceedsCap =
    item?.regulated === true && margin !== null && Number(margin) > REGULATED_MAX_MARGIN_PCT + 0.0001;
  return {
    ...record,
    itemName: item?.name ?? null,
    itemPrice: item?.price ?? null,
    itemRegulated: item?.regulated ?? false,
    sheetName: sheet?.name ?? null,
    sheetVersion: sheet?.version ?? null,
    sheetStatus: sheet?.status ?? null,
    catalogMarginPct: margin,
    exceedsCap,
  };
}

export async function priceRecordRoutes(app: FastifyInstance) {
  const producerOrAdmin = { preHandler: requireRole('productor', 'administrador') };

  app.post('/businesses/:businessId/price-records', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const parsed = priceRecordInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, parsed.error.issues[0]?.message ?? 'Datos inválidos');
    }
    const data = parsed.data;
    const sheet = await db.query.costSheets.findFirst({
      where: and(eq(costSheets.id, data.costSheetId), eq(costSheets.businessId, businessId)),
    });
    if (!sheet) return sendError(reply, 404, 'Ficha de costos no encontrada');
    if (sheet.status !== 'active') {
      return sendProblem(
        reply,
        409,
        'COST_SHEET_NOT_ACTIVE',
        'Solo se puede formar el precio a partir de una ficha de costos activa',
      );
    }
    let item: BusinessItem | undefined;
    if (data.itemId) {
      item = await db.query.businessItems.findFirst({
        where: and(eq(businessItems.id, data.itemId), eq(businessItems.businessId, businessId)),
      });
      if (!item) return sendError(reply, 400, 'El producto seleccionado no pertenece a este negocio');
    }
    let calculation: PriceCalculation;
    try {
      calculation = computePrice(
        { ...data, roundingRule: data.roundingRule ?? toRoundingRule(sheet.roundingRule) },
        sheet.unitCost,
        item?.regulated === true,
      );
    } catch (error) {
      if (respondCalcError(reply, error)) return;
      throw error;
    }
    if (calculation.exceedsCap) {
      return sendProblem(reply, 422, 'REGULATED_MARGIN_EXCEEDED', regulatedMessage(calculation));
    }
    const userId = request.currentUser!.id;
    const effectiveFrom = data.effectiveFrom ?? todayIso();

    const created = await db.transaction(async (tx) => {
      if (item) {
        await tx
          .update(priceFormationRecords)
          .set({ status: 'superseded', updatedAt: new Date() })
          .where(
            and(
              eq(priceFormationRecords.businessId, businessId),
              eq(priceFormationRecords.itemId, item.id),
              eq(priceFormationRecords.status, 'active'),
            ),
          );
      }
      const [record] = await tx
        .insert(priceFormationRecords)
        .values({
          businessId,
          itemId: item?.id ?? null,
          costSheetId: sheet.id,
          baseCost: calculation.baseCost,
          marginPct: calculation.declaredMarginPct,
          marginType: data.marginType,
          taxesPct: data.taxesPct ?? '0',
          finalPrice: calculation.finalPrice,
          roundingRule: data.roundingRule ?? toRoundingRule(sheet.roundingRule) ?? DEFAULT_ROUNDING_RULE,
          normativeBasis: data.normativeBasis || DEFAULT_NORMATIVE_BASIS,
          exchangeRateSnapshot: null,
          effectiveFrom,
          effectiveTo: data.effectiveTo ?? null,
          status: 'active',
          justification: data.justification ?? null,
          createdBy: userId,
        })
        .returning();
      await recordAudit(tx, {
        businessId,
        userId,
        entityType: 'price_record',
        entityId: record.id,
        action: 'price_record.created',
        payload: {
          itemId: record.itemId,
          costSheetId: record.costSheetId,
          finalPrice: record.finalPrice,
          marginPct: record.marginPct,
          marginType: record.marginType,
          regulated: calculation.isRegulated,
        },
      });
      return record;
    });

    return reply.code(201).send({ priceRecord: withDerived(created, item, sheet), calculation });
  });

  app.get('/businesses/:businessId/price-records', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const query = request.query as { itemId?: string; status?: string; costSheetId?: string; regulated?: string };
    const conditions = [eq(priceFormationRecords.businessId, businessId)];
    if (query.itemId) conditions.push(eq(priceFormationRecords.itemId, query.itemId));
    if (query.status && ['draft', 'active', 'superseded'].includes(query.status)) {
      conditions.push(eq(priceFormationRecords.status, query.status as 'draft' | 'active' | 'superseded'));
    }
    if (query.costSheetId) conditions.push(eq(priceFormationRecords.costSheetId, query.costSheetId));

    const rows = await db
      .select({
        record: priceFormationRecords,
        item: businessItems,
        sheet: costSheets,
      })
      .from(priceFormationRecords)
      .leftJoin(businessItems, eq(priceFormationRecords.itemId, businessItems.id))
      .leftJoin(costSheets, eq(priceFormationRecords.costSheetId, costSheets.id))
      .where(and(...conditions))
      .orderBy(desc(priceFormationRecords.createdAt));

    let items = rows.map((row) => withDerived(row.record, row.item, row.sheet));
    if (query.regulated === 'true') items = items.filter((row) => row.itemRegulated);
    return { items, total: items.length };
  });

  app.get('/businesses/:businessId/price-records/alerts', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const rows = await db
      .select({
        record: priceFormationRecords,
        item: businessItems,
        sheet: costSheets,
      })
      .from(priceFormationRecords)
      .innerJoin(businessItems, eq(priceFormationRecords.itemId, businessItems.id))
      .leftJoin(costSheets, eq(priceFormationRecords.costSheetId, costSheets.id))
      .where(and(eq(priceFormationRecords.businessId, businessId), eq(priceFormationRecords.status, 'active')));
    const derived = rows.map((row) => withDerived(row.record, row.item, row.sheet));
    const regulatedBreaches = derived.filter((row) => row.exceedsCap);
    const staleRecords = derived.filter((row) => row.sheetStatus !== 'active');
    return { regulatedBreaches, staleRecords };
  });

  app.get('/businesses/:businessId/price-records/:id', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const record = await db.query.priceFormationRecords.findFirst({
      where: and(eq(priceFormationRecords.id, id), eq(priceFormationRecords.businessId, businessId)),
    });
    if (!record) return sendError(reply, 404, 'Registro de precio no encontrado');
    const [item, sheet] = await Promise.all([
      record.itemId
        ? db.query.businessItems.findFirst({ where: eq(businessItems.id, record.itemId) })
        : Promise.resolve(undefined),
      db.query.costSheets.findFirst({ where: eq(costSheets.id, record.costSheetId) }),
    ]);
    return { priceRecord: withDerived(record, item, sheet) };
  });

  app.put('/businesses/:businessId/price-records/:id', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const existing = await db.query.priceFormationRecords.findFirst({
      where: and(eq(priceFormationRecords.id, id), eq(priceFormationRecords.businessId, businessId)),
    });
    if (!existing) return sendError(reply, 404, 'Registro de precio no encontrado');
    if (existing.appliedAt) {
      return sendProblem(
        reply,
        409,
        'PRICE_RECORD_APPLIED',
        'Un registro ya aplicado al catálogo no se puede editar; crea uno nuevo',
      );
    }
    if (existing.status === 'superseded') {
      return sendProblem(reply, 409, 'PRICE_RECORD_SUPERSEDED', 'Un registro sustituido no se puede editar');
    }
    const parsed = priceRecordInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, parsed.error.issues[0]?.message ?? 'Datos inválidos');
    }
    const data = parsed.data;
    const sheet = await db.query.costSheets.findFirst({
      where: and(eq(costSheets.id, data.costSheetId), eq(costSheets.businessId, businessId)),
    });
    if (!sheet) return sendError(reply, 404, 'Ficha de costos no encontrada');
    if (sheet.status !== 'active') {
      return sendProblem(reply, 409, 'COST_SHEET_NOT_ACTIVE', 'Solo se puede usar una ficha de costos activa');
    }
    let item: BusinessItem | undefined;
    if (data.itemId) {
      item = await db.query.businessItems.findFirst({
        where: and(eq(businessItems.id, data.itemId), eq(businessItems.businessId, businessId)),
      });
      if (!item) return sendError(reply, 400, 'El producto seleccionado no pertenece a este negocio');
    }
    let calculation: PriceCalculation;
    try {
      calculation = computePrice(
        { ...data, roundingRule: data.roundingRule ?? toRoundingRule(sheet.roundingRule) },
        sheet.unitCost,
        item?.regulated === true,
      );
    } catch (error) {
      if (respondCalcError(reply, error)) return;
      throw error;
    }
    if (calculation.exceedsCap) {
      return sendProblem(reply, 422, 'REGULATED_MARGIN_EXCEEDED', regulatedMessage(calculation));
    }
    const userId = request.currentUser!.id;
    const updated = await db.transaction(async (tx) => {
      if (data.itemId && data.itemId !== existing.itemId) {
        await tx
          .update(priceFormationRecords)
          .set({ status: 'superseded', updatedAt: new Date() })
          .where(
            and(
              eq(priceFormationRecords.businessId, businessId),
              eq(priceFormationRecords.itemId, data.itemId),
              eq(priceFormationRecords.status, 'active'),
              ne(priceFormationRecords.id, existing.id),
            ),
          );
      }
      const [record] = await tx
        .update(priceFormationRecords)
        .set({
          itemId: item?.id ?? null,
          costSheetId: sheet.id,
          baseCost: calculation.baseCost,
          marginPct: calculation.declaredMarginPct,
          marginType: data.marginType,
          taxesPct: data.taxesPct ?? '0',
          finalPrice: calculation.finalPrice,
          roundingRule: data.roundingRule ?? toRoundingRule(sheet.roundingRule) ?? existing.roundingRule,
          normativeBasis: data.normativeBasis || existing.normativeBasis,
          effectiveFrom: data.effectiveFrom ?? existing.effectiveFrom,
          effectiveTo: data.effectiveTo ?? null,
          justification: data.justification ?? null,
          updatedAt: new Date(),
        })
        .where(eq(priceFormationRecords.id, existing.id))
        .returning();
      await recordAudit(tx, {
        businessId,
        userId,
        entityType: 'price_record',
        entityId: record.id,
        action: 'price_record.updated',
        payload: { finalPrice: record.finalPrice, marginPct: record.marginPct, itemId: record.itemId },
      });
      return record;
    });
    return { priceRecord: withDerived(updated, item, sheet), calculation };
  });

  app.post('/businesses/:businessId/price-records/:id/apply-to-catalog', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const record = await db.query.priceFormationRecords.findFirst({
      where: and(eq(priceFormationRecords.id, id), eq(priceFormationRecords.businessId, businessId)),
    });
    if (!record) return sendError(reply, 404, 'Registro de precio no encontrado');
    if (record.status !== 'active') {
      return sendProblem(
        reply,
        409,
        'PRICE_RECORD_NOT_ACTIVE',
        'Solo se puede aplicar al catálogo un registro de precio activo',
      );
    }
    if (!record.itemId) {
      return sendProblem(reply, 409, 'PRICE_RECORD_WITHOUT_ITEM', 'Vincula el registro a un producto del catálogo');
    }
    const item = await db.query.businessItems.findFirst({
      where: and(eq(businessItems.id, record.itemId), eq(businessItems.businessId, businessId)),
    });
    if (!item) return sendError(reply, 404, 'Producto del catálogo no encontrado');
    const sheet = await db.query.costSheets.findFirst({ where: eq(costSheets.id, record.costSheetId) });
    if (!sheet || sheet.status !== 'active') {
      return sendProblem(
        reply,
        409,
        'COST_SHEET_NOT_ACTIVE',
        'La ficha de costos asociada ya no está activa; activa una versión vigente antes de aplicar el precio',
      );
    }
    const margin = realMarginPct({
      unitCost: record.baseCost,
      catalogPrice: record.finalPrice,
      taxesPct: record.taxesPct,
    });
    if (item.regulated && Number(margin) > REGULATED_MAX_MARGIN_PCT + 0.0001) {
      return sendProblem(
        reply,
        422,
        'REGULATED_MARGIN_EXCEEDED',
        `El precio final representa un margen real de ${margin} %, por encima del tope del ${REGULATED_MAX_MARGIN_PCT} % para productos regulados`,
      );
    }
    const userId = request.currentUser!.id;
    const previousCatalogPrice = item.price;
    const finalPriceNumber = Number(record.finalPrice);
    const result = await db.transaction(async (tx) => {
      const [updatedItem] = await tx
        .update(businessItems)
        .set({ price: finalPriceNumber, updatedAt: new Date() })
        .where(eq(businessItems.id, item.id))
        .returning();
      const [updatedRecord] = await tx
        .update(priceFormationRecords)
        .set({
          appliedAt: new Date(),
          appliedPrice: record.finalPrice,
          previousCatalogPrice: previousCatalogPrice.toFixed(2),
          updatedAt: new Date(),
        })
        .where(eq(priceFormationRecords.id, record.id))
        .returning();
      await recordAudit(tx, {
        businessId,
        userId,
        entityType: 'price_record',
        entityId: record.id,
        action: 'price_record.applied',
        payload: {
          itemId: item.id,
          costSheetId: sheet.id,
          previousCatalogPrice,
          appliedPrice: record.finalPrice,
          marginPct: record.marginPct,
          regulated: item.regulated,
        },
      });
      return { updatedItem, updatedRecord };
    });
    return {
      priceRecord: withDerived(result.updatedRecord, result.updatedItem, sheet),
      item: result.updatedItem,
    };
  });

  app.delete('/businesses/:businessId/price-records/:id', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const record = await db.query.priceFormationRecords.findFirst({
      where: and(eq(priceFormationRecords.id, id), eq(priceFormationRecords.businessId, businessId)),
    });
    if (!record) return sendError(reply, 404, 'Registro de precio no encontrado');
    if (record.appliedAt) {
      return sendProblem(
        reply,
        409,
        'PRICE_RECORD_APPLIED',
        'No se puede eliminar un registro que ya fue aplicado al catálogo',
      );
    }
    await db.transaction(async (tx) => {
      await tx.delete(priceFormationRecords).where(eq(priceFormationRecords.id, record.id));
      await recordAudit(tx, {
        businessId,
        userId: request.currentUser!.id,
        entityType: 'price_record',
        entityId: record.id,
        action: 'price_record.deleted',
        payload: { itemId: record.itemId, finalPrice: record.finalPrice, costSheetId: record.costSheetId },
      });
    });
    return reply.code(204).send();
  });
}
