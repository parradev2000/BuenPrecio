import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq } from 'drizzle-orm';
import {
  calculateTaxAmount,
  expiryAlert,
  TAX_OBLIGATION_STATUSES,
  TAX_TYPE_CODES,
  taxObligationInputSchema,
  taxObligationUpdateSchema,
  todayIso,
  type TaxTypeCode,
} from '@buenprecio/shared';
import { db } from '../db.js';
import { ownedBusiness } from '../lib/access.js';
import { recordAudit } from '../lib/audit.js';
import { isUniqueViolation, sendError, sendProblem } from '../lib/errors.js';
import { respondCalcError } from '../lib/finance.js';
import { requireRole } from '../middleware/auth.js';
import { costSheets, taxObligations, type TaxObligation } from '../schema.js';

function withAlert(row: TaxObligation, today = todayIso()) {
  return {
    ...row,
    dueAlert: row.status === 'paid' ? { days: null, level: 'ok' as const } : expiryAlert(row.dueDate, today),
  };
}

export async function taxRoutes(app: FastifyInstance) {
  const producerOrAdmin = { preHandler: requireRole('productor', 'administrador') };

  app.post('/businesses/:businessId/tax-obligations', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const parsed = taxObligationInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, parsed.error.issues[0]?.message ?? 'Datos inválidos');
    }
    const data = parsed.data;
    if (data.costSheetId) {
      const sheet = await db.query.costSheets.findFirst({
        where: and(eq(costSheets.id, data.costSheetId), eq(costSheets.businessId, businessId)),
      });
      if (!sheet) return sendError(reply, 400, 'La ficha de costos no pertenece a este negocio');
    }
    let amount: string;
    try {
      amount = calculateTaxAmount(data.baseAmount, data.ratePct);
    } catch (error) {
      if (respondCalcError(reply, error)) return;
      throw error;
    }
    try {
      const created = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(taxObligations)
          .values({
            businessId,
            costSheetId: data.costSheetId ?? null,
            taxType: data.taxType,
            period: data.period,
            dueDate: data.dueDate ?? null,
            baseAmount: data.baseAmount,
            ratePct: data.ratePct,
            amount,
            status: 'pending',
            notes: data.notes ?? null,
            createdBy: request.currentUser!.id,
          })
          .returning();
        await recordAudit(tx, {
          businessId,
          userId: request.currentUser!.id,
          entityType: 'tax_obligation',
          entityId: row.id,
          action: 'tax_obligation.created',
          payload: { taxType: row.taxType, period: row.period, amount: row.amount, ratePct: row.ratePct },
        });
        return row;
      });
      return reply.code(201).send({ taxObligation: withAlert(created) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return sendProblem(
          reply,
          409,
          'TAX_OBLIGATION_DUPLICATE',
          'Ya existe una obligación tributaria de ese tipo para el período indicado',
        );
      }
      throw error;
    }
  });

  app.get('/businesses/:businessId/tax-obligations', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const query = request.query as { status?: string; taxType?: string; year?: string };
    const conditions = [eq(taxObligations.businessId, businessId)];
    if (query.status && (TAX_OBLIGATION_STATUSES as readonly string[]).includes(query.status)) {
      conditions.push(eq(taxObligations.status, query.status as 'pending' | 'paid'));
    }
    if (query.taxType && (TAX_TYPE_CODES as readonly string[]).includes(query.taxType)) {
      conditions.push(eq(taxObligations.taxType, query.taxType as TaxTypeCode));
    }
    const rows = await db
      .select()
      .from(taxObligations)
      .where(and(...conditions))
      .orderBy(desc(taxObligations.period), asc(taxObligations.taxType));
    const today = todayIso();
    let items = rows.map((row) => withAlert(row, today));
    if (query.year && /^\d{4}$/.test(query.year)) {
      items = items.filter((row) => row.period.startsWith(`${query.year}-`));
    }
    return { items, total: items.length };
  });

  app.get('/businesses/:businessId/tax-obligations/alerts', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const rows = await db
      .select()
      .from(taxObligations)
      .where(and(eq(taxObligations.businessId, businessId), eq(taxObligations.status, 'pending')))
      .orderBy(asc(taxObligations.dueDate));
    const today = todayIso();
    const items = rows.map((row) => withAlert(row, today));
    return {
      today,
      overdue: items.filter((row) => row.dueAlert.level === 'expired'),
      dueSoon: items.filter((row) => row.dueAlert.level !== 'expired' && row.dueAlert.level !== 'ok'),
    };
  });

  app.put('/businesses/:businessId/tax-obligations/:id', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const existing = await db.query.taxObligations.findFirst({
      where: and(eq(taxObligations.id, id), eq(taxObligations.businessId, businessId)),
    });
    if (!existing) return sendError(reply, 404, 'Obligación tributaria no encontrada');
    const parsed = taxObligationUpdateSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, parsed.error.issues[0]?.message ?? 'Datos inválidos');
    }
    const data = parsed.data;
    if (Object.keys(data).length === 0) {
      return sendError(reply, 400, 'No hay campos para actualizar');
    }
    if (data.costSheetId) {
      const sheet = await db.query.costSheets.findFirst({
        where: and(eq(costSheets.id, data.costSheetId), eq(costSheets.businessId, businessId)),
      });
      if (!sheet) return sendError(reply, 400, 'La ficha de costos no pertenece a este negocio');
    }
    const baseAmount = data.baseAmount ?? existing.baseAmount;
    const ratePct = data.ratePct ?? existing.ratePct;
    let amount = existing.amount;
    if (data.baseAmount !== undefined || data.ratePct !== undefined) {
      try {
        amount = calculateTaxAmount(baseAmount, ratePct);
      } catch (error) {
        if (respondCalcError(reply, error)) return;
        throw error;
      }
    }
    const status = data.status ?? existing.status;
    const paidAt = status === 'paid' ? existing.paidAt ?? new Date() : null;
    try {
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(taxObligations)
          .set({
            costSheetId: data.costSheetId !== undefined ? data.costSheetId : existing.costSheetId,
            taxType: data.taxType ?? existing.taxType,
            period: data.period ?? existing.period,
            dueDate: data.dueDate !== undefined ? data.dueDate : existing.dueDate,
            baseAmount,
            ratePct,
            amount,
            status,
            paidAt,
            notes: data.notes !== undefined ? data.notes : existing.notes,
            updatedAt: new Date(),
          })
          .where(eq(taxObligations.id, existing.id))
          .returning();
        await recordAudit(tx, {
          businessId,
          userId: request.currentUser!.id,
          entityType: 'tax_obligation',
          entityId: row.id,
          action: 'tax_obligation.updated',
          payload: { status: row.status, amount: row.amount, previousStatus: existing.status, taxType: row.taxType, period: row.period },
        });
        return row;
      });
      return { taxObligation: withAlert(updated) };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return sendProblem(
          reply,
          409,
          'TAX_OBLIGATION_DUPLICATE',
          'Ya existe una obligación tributaria de ese tipo para el período indicado',
        );
      }
      throw error;
    }
  });

  app.delete('/businesses/:businessId/tax-obligations/:id', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const existing = await db.query.taxObligations.findFirst({
      where: and(eq(taxObligations.id, id), eq(taxObligations.businessId, businessId)),
    });
    if (!existing) return sendError(reply, 404, 'Obligación tributaria no encontrada');
    await db.transaction(async (tx) => {
      await tx.delete(taxObligations).where(eq(taxObligations.id, existing.id));
      await recordAudit(tx, {
        businessId,
        userId: request.currentUser!.id,
        entityType: 'tax_obligation',
        entityId: existing.id,
        action: 'tax_obligation.deleted',
        payload: { taxType: existing.taxType, period: existing.period, amount: existing.amount },
      });
    });
    return reply.code(204).send();
  });
}
