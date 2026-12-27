import type { FastifyInstance } from 'fastify';
import { and, desc, eq, ne } from 'drizzle-orm';
import {
  ALERT_WINDOWS_DAYS,
  expiryAlert,
  realMarginPct,
  REGULATED_MAX_MARGIN_PCT,
  todayIso,
} from '@buenprecio/shared';
import { db } from '../db.js';
import { ownedBusiness } from '../lib/access.js';
import { requireRole } from '../middleware/auth.js';
import {
  auditLogs,
  businessDocuments,
  businessItems,
  costSheets,
  priceFormationRecords,
  taxObligations,
  users,
} from '../schema.js';

function addDaysIso(dateIso: string, days: number): string {
  const date = new Date(`${dateIso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Resumen de cumplimiento del negocio. Los vencimientos se derivan en lectura. */
export async function complianceRoutes(app: FastifyInstance) {
  const producerOrAdmin = { preHandler: requireRole('productor', 'administrador') };

  app.get('/businesses/:businessId/compliance', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const today = todayIso();
    const threshold = addDaysIso(today, ALERT_WINDOWS_DAYS.notice);

    const [sheets, records, taxes, documents, auditRows] = await Promise.all([
      db
        .select({ sheet: costSheets, itemName: businessItems.name })
        .from(costSheets)
        .leftJoin(businessItems, eq(costSheets.itemId, businessItems.id))
        .where(and(eq(costSheets.businessId, businessId), ne(costSheets.status, 'archived'))),
      db
        .select({ record: priceFormationRecords, item: businessItems, sheetStatus: costSheets.status })
        .from(priceFormationRecords)
        .leftJoin(businessItems, eq(priceFormationRecords.itemId, businessItems.id))
        .leftJoin(costSheets, eq(priceFormationRecords.costSheetId, costSheets.id))
        .where(eq(priceFormationRecords.businessId, businessId)),
      db.select().from(taxObligations).where(eq(taxObligations.businessId, businessId)),
      db.select().from(businessDocuments).where(eq(businessDocuments.businessId, businessId)),
      db
        .select({ log: auditLogs, userName: users.name })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.userId, users.id))
        .where(eq(auditLogs.businessId, businessId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(12),
    ]);

    const activeSheets = sheets.filter((row) => row.sheet.status === 'active');
    const draftSheets = sheets.filter((row) => row.sheet.status === 'draft');
    const sheetItems = activeSheets.map((row) => ({
      ...row.sheet,
      itemName: row.itemName ?? null,
      reviewAlert: expiryAlert(row.sheet.nextReviewDate, today),
    }));
    const sheetsOverdue = sheetItems.filter((row) => row.reviewAlert.level === 'expired');
    const sheetsDueSoon = sheetItems.filter(
      (row) => row.reviewAlert.level !== 'expired' && row.reviewAlert.level !== 'ok',
    );

    const activeRecords = records.filter((row) => row.record.status === 'active');
    const regulatedBreaches = activeRecords.filter((row) => {
      if (!row.item?.regulated) return false;
      const margin = realMarginPct({
        unitCost: row.record.baseCost,
        catalogPrice: row.item.price,
        taxesPct: row.record.taxesPct,
      });
      return Number(margin) > REGULATED_MAX_MARGIN_PCT + 0.0001;
    });
    const staleRecords = activeRecords.filter((row) => row.sheetStatus !== 'active');

    const pendingTaxes = taxes
      .filter((row) => row.status === 'pending')
      .map((row) => ({ ...row, dueAlert: expiryAlert(row.dueDate, today) }))
      .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
    const taxesOverdue = pendingTaxes.filter((row) => row.dueAlert.level === 'expired');
    const taxesDueSoon = pendingTaxes.filter(
      (row) => row.dueAlert.level !== 'expired' && row.dueAlert.level !== 'ok',
    );

    const docsWithAlert = documents.map((row) => ({ ...row, expiryAlert: expiryAlert(row.expiryDate, today) }));
    const docsExpired = docsWithAlert.filter((row) => row.expiryAlert.level === 'expired');
    const docsDueSoon = docsWithAlert.filter(
      (row) => row.expiryAlert.level !== 'expired' && row.expiryAlert.level !== 'ok',
    );
    const docsNext30 = documents.filter((row) => row.expiryDate && row.expiryDate <= threshold);

    const pendingCount = pendingTaxes.length;
    const summary = {
      today,
      costSheets: {
        active: activeSheets.length,
        drafts: draftSheets.length,
        overdue: sheetsOverdue.length,
        dueSoon: sheetsDueSoon.length,
      },
      priceRecords: {
        active: activeRecords.length,
        regulatedBreaches: regulatedBreaches.length,
        stale: staleRecords.length,
      },
      taxes: {
        pending: pendingCount,
        overdue: taxesOverdue.length,
        dueSoon: taxesDueSoon.length,
      },
      documents: {
        total: documents.length,
        expired: docsExpired.length,
        dueSoon: docsDueSoon.length,
      },
    };

    const alerts = [
      ...sheetsOverdue.map((row) => ({
        id: `sheet-${row.id}`,
        category: 'cost_sheets' as const,
        level: row.reviewAlert.level,
        title: `Revisión vencida: ${row.name}`,
        detail: `La revisión semestral venció el ${row.nextReviewDate}`,
        date: row.nextReviewDate,
        entityId: row.id,
        href: 'costos',
      })),
      ...sheetsDueSoon.map((row) => ({
        id: `sheet-${row.id}`,
        category: 'cost_sheets' as const,
        level: row.reviewAlert.level,
        title: `Revisión próxima: ${row.name}`,
        detail: `Revisión programada para el ${row.nextReviewDate}`,
        date: row.nextReviewDate,
        entityId: row.id,
        href: 'costos',
      })),
      ...taxesOverdue.map((row) => ({
        id: `tax-${row.id}`,
        category: 'taxes' as const,
        level: row.dueAlert.level,
        title: `Tributo vencido: ${row.taxType} ${row.period}`,
        detail: `Vencimiento el ${row.dueDate ?? 'sin fecha'}`,
        date: row.dueDate,
        entityId: row.id,
        href: 'tributos',
      })),
      ...taxesDueSoon.map((row) => ({
        id: `tax-${row.id}`,
        category: 'taxes' as const,
        level: row.dueAlert.level,
        title: `Tributo próximo: ${row.taxType} ${row.period}`,
        detail: `Vencimiento el ${row.dueDate ?? 'sin fecha'}`,
        date: row.dueDate,
        entityId: row.id,
        href: 'tributos',
      })),
      ...docsExpired.map((row) => ({
        id: `doc-${row.id}`,
        category: 'documents' as const,
        level: row.expiryAlert.level,
        title: `Documento vencido: ${row.title}`,
        detail: `Venció el ${row.expiryDate}`,
        date: row.expiryDate,
        entityId: row.id,
        href: 'documentos',
      })),
      ...docsDueSoon.map((row) => ({
        id: `doc-${row.id}`,
        category: 'documents' as const,
        level: row.expiryAlert.level,
        title: `Documento próximo a vencer: ${row.title}`,
        detail: `Vence el ${row.expiryDate}`,
        date: row.expiryDate,
        entityId: row.id,
        href: 'documentos',
      })),
      ...regulatedBreaches.map((row) => ({
        id: `price-${row.record.id}`,
        category: 'priceRecords' as const,
        level: 'urgent' as const,
        title: `Margen sobre el tope: ${row.item?.name ?? 'Producto'}`,
        detail: `Producto regulado con precio de catálogo por encima del ${REGULATED_MAX_MARGIN_PCT} % de margen`,
        date: today,
        entityId: row.record.id,
        href: 'precios',
      })),
    ].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));

    return {
      today,
      summary,
      alerts,
      upcoming: {
        sheets: [...sheetsOverdue, ...sheetsDueSoon].map((row) => ({
          id: row.id,
          name: row.name,
          itemName: row.itemName,
          nextReviewDate: row.nextReviewDate,
          level: row.reviewAlert.level,
          days: row.reviewAlert.days,
        })),
        taxes: pendingTaxes
          .filter((row) => row.dueAlert.level !== 'ok')
          .map((row) => ({
            id: row.id,
            taxType: row.taxType,
            period: row.period,
            dueDate: row.dueDate,
            amount: row.amount,
            level: row.dueAlert.level,
            days: row.dueAlert.days,
          })),
        documents: [...docsExpired, ...docsDueSoon].map((row) => ({
          id: row.id,
          title: row.title,
          docType: row.docType,
          expiryDate: row.expiryDate,
          level: row.expiryAlert.level,
          days: row.expiryAlert.days,
        })),
        documentsNext30: docsNext30.length,
      },
      recentAudit: auditRows.map((row) => ({
        id: row.log.id,
        action: row.log.action,
        entityType: row.log.entityType,
        entityId: row.log.entityId,
        payload: row.log.payload,
        createdAt: row.log.createdAt,
        userName: row.userName ?? null,
      })),
    };
  });
}
