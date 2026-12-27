import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, asc, count, desc, eq, gte, inArray, lt, lte, ne, or, type SQL } from 'drizzle-orm';
import {
  addMonthsToDate,
  calculateCostSheet,
  COST_SHEET_STATUSES,
  costSheetInputSchema,
  costSheetReviewSchema,
  DEFAULT_COST_SHEET_REFERENCE,
  DEFAULT_ROUNDING_RULE,
  expiryAlert,
  REVIEW_FREQUENCY_MONTHS,
  ROUNDING_RULES,
  todayIso,
  type CostSheetCalculation,
  type CostSheetStatus,
  type RoundingRule,
} from '@buenprecio/shared';
import { db } from '../db.js';
import { ownedBusiness } from '../lib/access.js';
import { recordAudit } from '../lib/audit.js';
import { buildCostSheetCsv } from '../lib/csv.js';
import { isUniqueViolation, sendError, sendProblem } from '../lib/errors.js';
import { calcInputFromPayload, itemInsertValues, respondCalcError } from '../lib/finance.js';
import { buildCostSheetPdf } from '../lib/pdf/cost-sheet-pdf.js';
import { buildInspectionPackagePdf, type InspectionDocument } from '../lib/pdf/inspection-package-pdf.js';
import { createRateLimit } from '../lib/rate-limit.js';
import { requireRole } from '../middleware/auth.js';
import {
  auditLogs,
  businessDocumentLinks,
  businessDocuments,
  businessItems,
  categories,
  costSheetItems,
  costSheets,
  priceFormationRecords,
  users,
  type Business,
  type CostSheet,
} from '../schema.js';

function addDaysIso(dateIso: string, days: number): string {
  const date = new Date(`${dateIso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function withReviewAlert(sheet: CostSheet) {
  return { ...sheet, reviewAlert: expiryAlert(sheet.nextReviewDate) };
}

function slugify(value: string): string {
  return (
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 40) || 'ficha'
  );
}

async function loadSheet(businessId: string, sheetId: string) {
  const sheet = await db.query.costSheets.findFirst({
    where: and(eq(costSheets.id, sheetId), eq(costSheets.businessId, businessId)),
  });
  if (!sheet) return null;
  const items = await db
    .select()
    .from(costSheetItems)
    .where(eq(costSheetItems.costSheetId, sheet.id))
    .orderBy(asc(costSheetItems.position));
  return { sheet, items };
}

async function ensureOwnedItem(businessId: string, itemId: string | null | undefined) {
  if (!itemId) return true;
  const item = await db.query.businessItems.findFirst({
    where: and(eq(businessItems.id, itemId), eq(businessItems.businessId, businessId)),
  });
  return Boolean(item);
}

function toRoundingRule(value: string | undefined): RoundingRule | undefined {
  return value && (ROUNDING_RULES as readonly string[]).includes(value) ? (value as RoundingRule) : undefined;
}

function calculateOrThrow(
  payload: Parameters<typeof calcInputFromPayload>[0],
  input: { outputQuantity: string; desiredMarginPct: string; roundingRule?: RoundingRule },
): CostSheetCalculation {
  return calculateCostSheet({
    items: calcInputFromPayload(payload),
    outputQuantity: input.outputQuantity,
    desiredMarginPct: input.desiredMarginPct,
    roundingRule: input.roundingRule,
  });
}

export async function costSheetRoutes(app: FastifyInstance) {
  const producerOrAdmin = { preHandler: requireRole('productor', 'administrador') };
  const exportLimiter = createRateLimit({ windowMs: 60_000, max: 30, keyPrefix: 'cost-export' });

  app.post('/businesses/:businessId/cost-sheets', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const parsed = costSheetInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, parsed.error.issues[0]?.message ?? 'Datos inválidos');
    }
    const data = parsed.data;
    if (!(await ensureOwnedItem(businessId, data.itemId))) {
      return sendError(reply, 400, 'El producto seleccionado no pertenece a este negocio');
    }
    let calculation: CostSheetCalculation;
    try {
      calculation = calculateOrThrow(data.items, data);
    } catch (error) {
      if (respondCalcError(reply, error)) return;
      throw error;
    }
    const calculationDate = data.calculationDate ?? todayIso();
    const frequency = data.reviewFrequencyMonths ?? REVIEW_FREQUENCY_MONTHS;
    const userId = request.currentUser!.id;

    const created = await db.transaction(async (tx) => {
      const [sheet] = await tx
        .insert(costSheets)
        .values({
          businessId,
          itemId: data.itemId ?? null,
          name: data.name,
          lineageId: randomUUID(),
          version: 1,
          status: 'draft',
          outputQuantity: data.outputQuantity,
          totalDirectCost: calculation.totalDirectCost,
          totalIndirectCost: calculation.totalIndirectCost,
          totalTributes: calculation.totalTributes,
          totalCost: calculation.totalCost,
          unitCost: calculation.unitCost,
          desiredMarginPct: data.desiredMarginPct,
          suggestedPrice: calculation.suggestedPrice,
          roundingRule: data.roundingRule ?? DEFAULT_ROUNDING_RULE,
          calculationDate,
          lastReviewDate: null,
          nextReviewDate: addMonthsToDate(calculationDate, frequency),
          reviewFrequencyMonths: frequency,
          normativeReference: data.normativeReference ?? DEFAULT_COST_SHEET_REFERENCE,
          notes: data.notes ?? null,
          createdBy: userId,
        })
        .returning();
      const items = await tx
        .insert(costSheetItems)
        .values(data.items.map((item, index) => itemInsertValues(sheet.id, index, item, calculation.items[index])))
        .returning();
      await recordAudit(tx, {
        businessId,
        userId,
        entityType: 'cost_sheet',
        entityId: sheet.id,
        action: 'cost_sheet.created',
        payload: { name: sheet.name, version: sheet.version, totalCost: sheet.totalCost, unitCost: sheet.unitCost },
      });
      return { sheet, items };
    });

    return reply.code(201).send({
      costSheet: { ...withReviewAlert(created.sheet), items: created.items },
    });
  });

  app.get('/businesses/:businessId/cost-sheets', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const query = request.query as {
      status?: string;
      itemId?: string;
      review?: string;
      page?: string;
      pageSize?: string;
    };
    const page = Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(query.pageSize ?? '50', 10) || 50));
    const today = todayIso();
    const conditions: SQL[] = [eq(costSheets.businessId, businessId)];
    if (query.status && (COST_SHEET_STATUSES as readonly string[]).includes(query.status)) {
      conditions.push(eq(costSheets.status, query.status as CostSheetStatus));
    }
    if (query.itemId) {
      conditions.push(eq(costSheets.itemId, query.itemId));
    }
    if (query.review === 'overdue') {
      conditions.push(lt(costSheets.nextReviewDate, today));
    } else if (query.review === 'due_soon') {
      conditions.push(gte(costSheets.nextReviewDate, today));
      conditions.push(lte(costSheets.nextReviewDate, addDaysIso(today, 30)));
    }
    const where = and(...conditions);

    const [rows, totalRows] = await Promise.all([
      db
        .select({ sheet: costSheets, itemName: businessItems.name })
        .from(costSheets)
        .leftJoin(businessItems, eq(costSheets.itemId, businessItems.id))
        .where(where)
        .orderBy(desc(costSheets.updatedAt))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      db.select({ value: count() }).from(costSheets).where(where),
    ]);

    const items = rows.map(({ sheet, itemName }) => ({
      ...withReviewAlert(sheet),
      itemName: itemName ?? null,
    }));
    return { items, total: totalRows[0]?.value ?? 0, page, pageSize };
  });

  app.get('/businesses/:businessId/cost-sheets/alerts', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const rows = await db
      .select({ sheet: costSheets, itemName: businessItems.name })
      .from(costSheets)
      .leftJoin(businessItems, eq(costSheets.itemId, businessItems.id))
      .where(and(eq(costSheets.businessId, businessId), eq(costSheets.status, 'active')))
      .orderBy(asc(costSheets.nextReviewDate));
    const today = todayIso();
    const withMeta = rows.map(({ sheet, itemName }) => ({
      ...withReviewAlert(sheet),
      itemName: itemName ?? null,
      reviewAlert: expiryAlert(sheet.nextReviewDate, today),
    }));
    return {
      today,
      overdue: withMeta.filter((row) => row.reviewAlert.level === 'expired'),
      dueSoon: withMeta.filter((row) => row.reviewAlert.level !== 'expired' && row.reviewAlert.level !== 'ok'),
    };
  });

  app.get('/businesses/:businessId/cost-sheets/:id', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const loaded = await loadSheet(businessId, id);
    if (!loaded) return sendError(reply, 404, 'Ficha de costos no encontrada');
    let itemName: string | null = null;
    if (loaded.sheet.itemId) {
      const item = await db.query.businessItems.findFirst({ where: eq(businessItems.id, loaded.sheet.itemId) });
      itemName = item?.name ?? null;
    }
    return { costSheet: { ...withReviewAlert(loaded.sheet), items: loaded.items, itemName } };
  });

  app.put('/businesses/:businessId/cost-sheets/:id', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const loaded = await loadSheet(businessId, id);
    if (!loaded) return sendError(reply, 404, 'Ficha de costos no encontrada');
    if (loaded.sheet.status !== 'draft') {
      return sendProblem(reply, 409, 'COST_SHEET_NOT_EDITABLE', 'Solo se pueden editar fichas en borrador');
    }
    const parsed = costSheetInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, parsed.error.issues[0]?.message ?? 'Datos inválidos');
    }
    const data = parsed.data;
    if (!(await ensureOwnedItem(businessId, data.itemId))) {
      return sendError(reply, 400, 'El producto seleccionado no pertenece a este negocio');
    }
    let calculation: CostSheetCalculation;
    try {
      calculation = calculateOrThrow(data.items, {
        outputQuantity: data.outputQuantity,
        desiredMarginPct: data.desiredMarginPct,
        roundingRule: data.roundingRule ?? toRoundingRule(loaded.sheet.roundingRule),
      });
    } catch (error) {
      if (respondCalcError(reply, error)) return;
      throw error;
    }
    const calculationDate = data.calculationDate ?? loaded.sheet.calculationDate;
    const frequency = data.reviewFrequencyMonths ?? loaded.sheet.reviewFrequencyMonths;
    const userId = request.currentUser!.id;

    const updated = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ status: costSheets.status })
        .from(costSheets)
        .where(eq(costSheets.id, loaded.sheet.id))
        .for('update');
      if (!locked || locked.status !== 'draft') {
        throw new SheetNotEditableError();
      }
      const [sheet] = await tx
        .update(costSheets)
        .set({
          itemId: data.itemId ?? null,
          name: data.name,
          outputQuantity: data.outputQuantity,
          totalDirectCost: calculation.totalDirectCost,
          totalIndirectCost: calculation.totalIndirectCost,
          totalTributes: calculation.totalTributes,
          totalCost: calculation.totalCost,
          unitCost: calculation.unitCost,
          desiredMarginPct: data.desiredMarginPct,
          suggestedPrice: calculation.suggestedPrice,
          roundingRule: data.roundingRule ?? loaded.sheet.roundingRule,
          calculationDate,
          nextReviewDate: addMonthsToDate(calculationDate, frequency),
          reviewFrequencyMonths: frequency,
          normativeReference: data.normativeReference ?? DEFAULT_COST_SHEET_REFERENCE,
          notes: data.notes ?? null,
          updatedAt: new Date(),
        })
        .where(eq(costSheets.id, loaded.sheet.id))
        .returning();
      await tx.delete(costSheetItems).where(eq(costSheetItems.costSheetId, loaded.sheet.id));
      const items = await tx
        .insert(costSheetItems)
        .values(data.items.map((item, index) => itemInsertValues(sheet.id, index, item, calculation.items[index])))
        .returning();
      await recordAudit(tx, {
        businessId,
        userId,
        entityType: 'cost_sheet',
        entityId: sheet.id,
        action: 'cost_sheet.updated',
        payload: { name: sheet.name, version: sheet.version, totalCost: sheet.totalCost },
      });
      return { sheet, items };
    }).catch((error: unknown) => {
      if (error instanceof SheetNotEditableError) {
        sendProblem(reply, 409, 'COST_SHEET_NOT_EDITABLE', 'Solo se pueden editar fichas en borrador');
        return null;
      }
      throw error;
    });

    if (!updated) return;
    return { costSheet: { ...withReviewAlert(updated.sheet), items: updated.items } };
  });

  app.post('/businesses/:businessId/cost-sheets/:id/new-version', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const loaded = await loadSheet(businessId, id);
    if (!loaded) return sendError(reply, 404, 'Ficha de costos no encontrada');
    const userId = request.currentUser!.id;
    const today = todayIso();

    const created = await db.transaction(async (tx) => {
      const [latest] = await tx
        .select({ version: costSheets.version })
        .from(costSheets)
        .where(eq(costSheets.lineageId, loaded.sheet.lineageId))
        .orderBy(desc(costSheets.version))
        .limit(1);
      const nextVersion = (latest?.version ?? loaded.sheet.version) + 1;
      const [sheet] = await tx
        .insert(costSheets)
        .values({
          businessId,
          itemId: loaded.sheet.itemId,
          name: loaded.sheet.name,
          lineageId: loaded.sheet.lineageId,
          version: nextVersion,
          status: 'draft',
          outputQuantity: loaded.sheet.outputQuantity,
          totalDirectCost: loaded.sheet.totalDirectCost,
          totalIndirectCost: loaded.sheet.totalIndirectCost,
          totalTributes: loaded.sheet.totalTributes,
          totalCost: loaded.sheet.totalCost,
          unitCost: loaded.sheet.unitCost,
          desiredMarginPct: loaded.sheet.desiredMarginPct,
          suggestedPrice: loaded.sheet.suggestedPrice,
          roundingRule: loaded.sheet.roundingRule,
          calculationDate: today,
          lastReviewDate: null,
          nextReviewDate: addMonthsToDate(today, loaded.sheet.reviewFrequencyMonths),
          reviewFrequencyMonths: loaded.sheet.reviewFrequencyMonths,
          normativeReference: loaded.sheet.normativeReference,
          notes: loaded.sheet.notes,
          createdBy: userId,
        })
        .returning();
      const items = loaded.items.length
        ? await tx
            .insert(costSheetItems)
            .values(
              loaded.items.map((item, index) => ({
                costSheetId: sheet.id,
                position: index,
                type: item.type,
                name: item.name,
                unitMeasure: item.unitMeasure,
                quantity: item.quantity,
                wastePct: item.wastePct,
                unitCostOriginal: item.unitCostOriginal,
                currencyOriginal: item.currencyOriginal,
                exchangeRateSnapshot: item.exchangeRateSnapshot,
                exchangeRateSource: item.exchangeRateSource,
                unitCostCup: item.unitCostCup,
                totalCost: item.totalCost,
                isTaxOrContribution: item.isTaxOrContribution,
                taxRate: item.taxRate,
                supplierNotes: item.supplierNotes,
              })),
            )
            .returning()
        : [];
      await recordAudit(tx, {
        businessId,
        userId,
        entityType: 'cost_sheet',
        entityId: sheet.id,
        action: 'cost_sheet.versioned',
        payload: { previousVersion: loaded.sheet.version, version: nextVersion, sourceSheetId: loaded.sheet.id },
      });
      return { sheet, items };
    });

    return reply.code(201).send({
      costSheet: { ...withReviewAlert(created.sheet), items: created.items },
    });
  });

  app.post('/businesses/:businessId/cost-sheets/:id/activate', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const loaded = await loadSheet(businessId, id);
    if (!loaded) return sendError(reply, 404, 'Ficha de costos no encontrada');
    if (loaded.sheet.status === 'active') {
      return { costSheet: { ...withReviewAlert(loaded.sheet), items: loaded.items } };
    }
    const userId = request.currentUser!.id;
    const today = todayIso();

    try {
      const updated = await db.transaction(async (tx) => {
        const now = new Date();
        await tx
          .update(costSheets)
          .set({ status: 'archived', updatedAt: now })
          .where(
            and(
              eq(costSheets.lineageId, loaded.sheet.lineageId),
              eq(costSheets.status, 'active'),
              ne(costSheets.id, loaded.sheet.id),
            ),
          );
        const [sheet] = await tx
          .update(costSheets)
          .set({
            status: 'active',
            lastReviewDate: today,
            nextReviewDate: addMonthsToDate(today, loaded.sheet.reviewFrequencyMonths),
            updatedAt: now,
          })
          .where(eq(costSheets.id, loaded.sheet.id))
          .returning();
        await recordAudit(tx, {
          businessId,
          userId,
          entityType: 'cost_sheet',
          entityId: sheet.id,
          action: 'cost_sheet.activated',
          payload: { version: sheet.version, nextReviewDate: sheet.nextReviewDate },
        });
        return sheet;
      });
      return { costSheet: { ...withReviewAlert(updated), items: loaded.items } };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return sendProblem(reply, 409, 'COST_SHEET_CONFLICT', 'Otra versión de esta ficha se activó al mismo tiempo');
      }
      throw error;
    }
  });

  app.post('/businesses/:businessId/cost-sheets/:id/archive', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const loaded = await loadSheet(businessId, id);
    if (!loaded) return sendError(reply, 404, 'Ficha de costos no encontrada');
    if (loaded.sheet.status === 'archived') {
      return { costSheet: { ...withReviewAlert(loaded.sheet), items: loaded.items } };
    }
    const userId = request.currentUser!.id;
    const sheet = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(costSheets)
        .set({ status: 'archived', updatedAt: new Date() })
        .where(eq(costSheets.id, loaded.sheet.id))
        .returning();
      await recordAudit(tx, {
        businessId,
        userId,
        entityType: 'cost_sheet',
        entityId: row.id,
        action: 'cost_sheet.archived',
        payload: { version: row.version },
      });
      return row;
    });
    return { costSheet: { ...withReviewAlert(sheet), items: loaded.items } };
  });

  app.post('/businesses/:businessId/cost-sheets/:id/review', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const loaded = await loadSheet(businessId, id);
    if (!loaded) return sendError(reply, 404, 'Ficha de costos no encontrada');
    if (loaded.sheet.status !== 'active') {
      return sendProblem(reply, 409, 'COST_SHEET_NOT_ACTIVE', 'Solo se puede registrar la revisión de una ficha activa');
    }
    const parsed = costSheetReviewSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, parsed.error.issues[0]?.message ?? 'Datos inválidos');
    }
    const reviewDate = parsed.data.reviewDate ?? todayIso();
    const nextReviewDate = addMonthsToDate(reviewDate, loaded.sheet.reviewFrequencyMonths);
    const userId = request.currentUser!.id;
    const sheet = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(costSheets)
        .set({ lastReviewDate: reviewDate, nextReviewDate, updatedAt: new Date() })
        .where(eq(costSheets.id, loaded.sheet.id))
        .returning();
      await recordAudit(tx, {
        businessId,
        userId,
        entityType: 'cost_sheet',
        entityId: row.id,
        action: 'cost_sheet.reviewed',
        payload: { reviewDate, nextReviewDate, notes: parsed.data.notes ?? null },
      });
      return row;
    });
    return { costSheet: { ...withReviewAlert(sheet), items: loaded.items } };
  });

  app.get(
    '/businesses/:businessId/cost-sheets/:id/export',
    { preHandler: [requireRole('productor', 'administrador'), exportLimiter] },
    async (request, reply) => {
      const { businessId, id } = request.params as { businessId: string; id: string };
      const business: Business | null = await ownedBusiness(request, reply, businessId);
      if (!business) return;
      const format = String((request.query as { format?: string }).format ?? 'pdf').toLowerCase();
      if (format !== 'pdf' && format !== 'csv') {
        return sendError(reply, 400, 'Formato no soportado (usa pdf o csv)');
      }
      const loaded = await loadSheet(businessId, id);
      if (!loaded) return sendError(reply, 404, 'Ficha de costos no encontrada');
      const item = loaded.sheet.itemId
        ? await db.query.businessItems.findFirst({ where: eq(businessItems.id, loaded.sheet.itemId) })
        : undefined;
      const baseName = `ficha-costos-${slugify(loaded.sheet.name)}-v${loaded.sheet.version}`;

      await recordAudit(db, {
        businessId,
        userId: request.currentUser!.id,
        entityType: 'cost_sheet',
        entityId: loaded.sheet.id,
        action: 'cost_sheet.exported',
        payload: { format },
      });

      if (format === 'csv') {
        const csv = buildCostSheetCsv(loaded.sheet, loaded.items, item?.name ?? null);
        return reply
          .header('content-type', 'text/csv; charset=utf-8')
          .header('content-disposition', `attachment; filename="${baseName}.csv"`)
          .send(csv);
      }
      const bytes = await buildCostSheetPdf({
        business,
        sheet: loaded.sheet,
        items: loaded.items,
        itemName: item?.name ?? null,
        generatedBy: request.currentUser!.name,
      });
      return reply
        .header('content-type', 'application/pdf')
        .header('content-disposition', `attachment; filename="${baseName}.pdf"`)
        .send(Buffer.from(bytes));
    },
  );

  app.get(
    '/businesses/:businessId/cost-sheets/:id/inspection-package.pdf',
    { preHandler: [requireRole('productor', 'administrador'), exportLimiter] },
    async (request, reply) => {
      const { businessId, id } = request.params as { businessId: string; id: string };
      const business: Business | null = await ownedBusiness(request, reply, businessId);
      if (!business) return;
      const loaded = await loadSheet(businessId, id);
      if (!loaded) return sendError(reply, 404, 'Ficha de costos no encontrada');
      if (loaded.sheet.status !== 'active') {
        return sendProblem(
          reply,
          409,
          'COST_SHEET_NOT_ACTIVE',
          'El expediente de inspección se genera a partir de una ficha de costos activa',
        );
      }
      const [category, owner, priceRows, auditRows] = await Promise.all([
        business.categoryId
          ? db.query.categories.findFirst({ where: eq(categories.id, business.categoryId) })
          : Promise.resolve(undefined),
        db.query.users.findFirst({ where: eq(users.id, business.ownerId) }),
        db
          .select({ record: priceFormationRecords, itemName: businessItems.name })
          .from(priceFormationRecords)
          .leftJoin(businessItems, eq(priceFormationRecords.itemId, businessItems.id))
          .where(eq(priceFormationRecords.costSheetId, loaded.sheet.id))
          .orderBy(asc(priceFormationRecords.createdAt)),
        db
          .select({ log: auditLogs, userName: users.name })
          .from(auditLogs)
          .leftJoin(users, eq(auditLogs.userId, users.id))
          .where(eq(auditLogs.businessId, businessId))
          .orderBy(desc(auditLogs.createdAt))
          .limit(30),
      ]);
      const priceRecords = priceRows.map((row) => ({ ...row.record, itemName: row.itemName ?? null }));
      const priceIds = priceRecords.map((record) => record.id);
      const linkCondition = priceIds.length
        ? or(
            and(eq(businessDocumentLinks.entityType, 'cost_sheet'), eq(businessDocumentLinks.entityId, loaded.sheet.id)),
            and(eq(businessDocumentLinks.entityType, 'price_record'), inArray(businessDocumentLinks.entityId, priceIds)),
          )
        : and(
            eq(businessDocumentLinks.entityType, 'cost_sheet'),
            eq(businessDocumentLinks.entityId, loaded.sheet.id),
          );
      const links = await db
        .select()
        .from(businessDocumentLinks)
        .where(and(eq(businessDocumentLinks.businessId, businessId), linkCondition));
      const docIds = [...new Set(links.map((link) => link.documentId))];
      const docRows = docIds.length
        ? await db.select().from(businessDocuments).where(inArray(businessDocuments.id, docIds))
        : [];
      const priceById = new Map(priceRecords.map((record) => [record.id, record]));
      const documents: InspectionDocument[] = docIds.flatMap((docId) => {
        const doc = docRows.find((row) => row.id === docId);
        if (!doc) return [];
        const linkedTo = links
          .filter((link) => link.documentId === docId)
          .map((link) => {
            if (link.entityType === 'cost_sheet') return `Ficha: ${loaded.sheet.name} (v${loaded.sheet.version})`;
            const record = priceById.get(link.entityId);
            if (!record) return 'Registro de precio';
            return `Precio: ${record.itemName ?? record.normativeBasis} · ${record.finalPrice} CUP`;
          })
          .join('; ');
        return [
          {
            title: doc.title,
            docType: doc.docType,
            docNumber: doc.docNumber,
            issuingAuthority: doc.issuingAuthority,
            issueDate: doc.issueDate,
            expiryDate: doc.expiryDate,
            visibility: doc.visibility,
            linkedTo: linkedTo || 'Ficha de costos',
          },
        ];
      });

      await recordAudit(db, {
        businessId,
        userId: request.currentUser!.id,
        entityType: 'cost_sheet',
        entityId: loaded.sheet.id,
        action: 'inspection_package.generated',
        payload: {
          sheetId: loaded.sheet.id,
          version: loaded.sheet.version,
          priceRecords: priceRecords.length,
          documents: documents.length,
        },
      });

      const bytes = await buildInspectionPackagePdf({
        business: {
          name: business.name,
          address: business.address,
          phone: business.phone,
          email: business.email,
          categoryName: category?.name ?? null,
          ownerName: owner?.name ?? null,
        },
        sheet: loaded.sheet,
        items: loaded.items,
        priceRecords,
        documents,
        auditLogs: auditRows.map((row) => ({
          action: row.log.action,
          entityType: row.log.entityType,
          createdAt: row.log.createdAt,
          userName: row.userName ?? null,
        })),
        generatedBy: request.currentUser!.name,
      });
      const baseName = `expediente-inspeccion-${slugify(loaded.sheet.name)}-v${loaded.sheet.version}`;
      return reply
        .header('content-type', 'application/pdf')
        .header('content-disposition', `attachment; filename="${baseName}.pdf"`)
        .send(Buffer.from(bytes));
    },
  );
}

class SheetNotEditableError extends Error {}
