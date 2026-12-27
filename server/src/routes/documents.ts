import type { FastifyInstance } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import {
  DOCUMENT_LINK_ENTITY_LABELS,
  DOCUMENT_MIME_TYPES,
  DOCUMENTS_MAX_BYTES,
  documentCreateSchema,
  documentLinkSchema,
  documentUpdateSchema,
  documentUploadRequestSchema,
  expiryAlert,
  todayIso,
  type DocumentLinkEntityType,
  type DocumentMimeType,
} from '@buenprecio/shared';
import { db } from '../db.js';
import { ownedBusiness } from '../lib/access.js';
import { recordAudit } from '../lib/audit.js';
import { sendError, sendProblem } from '../lib/errors.js';
import {
  buildDocumentFileKey,
  createDownloadTarget,
  createUploadTarget,
  deleteDocumentObject,
  documentObjectExists,
  documentStorageKind,
  isValidDocumentKey,
  readLocalDocument,
  saveLocalDocument,
  verifyLocalDownloadSignature,
} from '../lib/storage/documents.js';
import { createRateLimit } from '../lib/rate-limit.js';
import { requireRole } from '../middleware/auth.js';
import {
  businessDocumentLinks,
  businessDocuments,
  costSheets,
  priceFormationRecords,
  taxObligations,
  type BusinessDocument,
} from '../schema.js';

const ALLOWED_MIME = new Set<string>(DOCUMENT_MIME_TYPES);

function withAlert(row: BusinessDocument, today = todayIso()) {
  return { ...row, expiryAlert: expiryAlert(row.expiryDate, today) };
}

async function resolveLinkLabel(
  entityType: string,
  entityId: string,
): Promise<{ label: string; name: string | null }> {
  const label =
    DOCUMENT_LINK_ENTITY_LABELS[entityType as keyof typeof DOCUMENT_LINK_ENTITY_LABELS] ?? entityType;
  try {
    if (entityType === 'cost_sheet') {
      const row = await db.query.costSheets.findFirst({ where: eq(costSheets.id, entityId) });
      return { label, name: row ? `${row.name} (v${row.version})` : null };
    }
    if (entityType === 'price_record') {
      const row = await db.query.priceFormationRecords.findFirst({ where: eq(priceFormationRecords.id, entityId) });
      return { label, name: row ? `${row.normativeBasis} · ${row.finalPrice} CUP` : null };
    }
    if (entityType === 'tax_obligation') {
      const row = await db.query.taxObligations.findFirst({ where: eq(taxObligations.id, entityId) });
      return { label, name: row ? `${row.taxType} ${row.period} · ${row.amount} CUP` : null };
    }
  } catch {
    return { label, name: null };
  }
  return { label, name: null };
}

async function entityBelongsToBusiness(
  entityType: DocumentLinkEntityType,
  entityId: string,
  businessId: string,
): Promise<boolean> {
  if (entityType === 'cost_sheet') {
    const row = await db.query.costSheets.findFirst({
      where: and(eq(costSheets.id, entityId), eq(costSheets.businessId, businessId)),
    });
    return Boolean(row);
  }
  if (entityType === 'price_record') {
    const row = await db.query.priceFormationRecords.findFirst({
      where: and(eq(priceFormationRecords.id, entityId), eq(priceFormationRecords.businessId, businessId)),
    });
    return Boolean(row);
  }
  if (entityType === 'tax_obligation') {
    const row = await db.query.taxObligations.findFirst({
      where: and(eq(taxObligations.id, entityId), eq(taxObligations.businessId, businessId)),
    });
    return Boolean(row);
  }
  return false;
}

function safeFileName(name: string): string {
  return name.replace(/[\r\n"\\/]/g, '_').slice(0, 120) || 'documento';
}

export async function documentRoutes(app: FastifyInstance) {
  const producerOrAdmin = { preHandler: requireRole('productor', 'administrador') };
  const uploadLimiter = createRateLimit({ windowMs: 60_000, max: 60, keyPrefix: 'doc-upload' });
  const downloadLimiter = createRateLimit({ windowMs: 60_000, max: 120, keyPrefix: 'doc-download' });

  app.post(
    '/businesses/:businessId/documents/upload-target',
    { preHandler: [requireRole('productor', 'administrador'), uploadLimiter] },
    async (request, reply) => {
      const { businessId } = request.params as { businessId: string };
      const business = await ownedBusiness(request, reply, businessId);
      if (!business) return;
      const parsed = documentUploadRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendError(reply, 400, parsed.error.issues[0]?.message ?? 'Datos inválidos');
      }
      let target;
      try {
        target = await createUploadTarget(businessId, parsed.data);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Almacenamiento no disponible';
        if (message.includes('no está configurado')) return sendError(reply, 503, message);
        throw error;
      }
      return { ...target, method: target.method, storage: target.storage };
    },
  );

  // Subida directa en desarrollo local (en Vercel Blob el navegador sube con URL prefirmada PUT).
  app.post(
    '/businesses/:businessId/documents/local-upload',
    { preHandler: [requireRole('productor', 'administrador'), uploadLimiter] },
    async (request, reply) => {
      const { businessId } = request.params as { businessId: string };
      const business = await ownedBusiness(request, reply, businessId);
      if (!business) return;
      const { fileKey } = request.query as { fileKey?: string };
      if (!fileKey || !isValidDocumentKey(businessId, fileKey)) {
        return sendError(reply, 400, 'Clave de archivo inválida');
      }
      let kind: string;
      try {
        kind = documentStorageKind();
      } catch {
        return sendError(reply, 503, 'El almacenamiento de documentos no está configurado en este entorno');
      }
      if (kind !== 'local') {
        return sendError(reply, 400, 'En este entorno la subida se realiza directamente al almacenamiento externo');
      }
      if (!request.isMultipart()) {
        return sendError(reply, 400, 'Se requiere un archivo multipart');
      }
      let part;
      try {
        part = await request.file({ limits: { fileSize: DOCUMENTS_MAX_BYTES, files: 1 } });
      } catch {
        return sendError(reply, 413, 'El archivo supera el tamaño máximo (15 MB)');
      }
      if (!part) return sendError(reply, 400, 'Se requiere un archivo');
      if (!ALLOWED_MIME.has(part.mimetype)) {
        return sendError(reply, 400, 'Solo se permiten PDF, JPEG, PNG o WebP');
      }
      const expectedExt = buildDocumentFileKey(businessId, part.mimetype as DocumentMimeType).split('.').pop();
      if (expectedExt && !fileKey.toLowerCase().endsWith(`.${expectedExt}`)) {
        return sendError(reply, 400, 'La extensión no coincide con el tipo de archivo');
      }
      let buffer: Buffer;
      try {
        buffer = await part.toBuffer();
      } catch {
        return sendError(reply, 413, 'El archivo supera el tamaño máximo (15 MB)');
      }
      if (part.file.truncated) {
        return sendError(reply, 413, 'El archivo supera el tamaño máximo (15 MB)');
      }
      if (buffer.length === 0) return sendError(reply, 400, 'El archivo está vacío');
      await saveLocalDocument(fileKey, buffer);
      return reply.code(201).send({ fileKey, size: buffer.length, storage: 'local' });
    },
  );

  app.post('/businesses/:businessId/documents', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const parsed = documentCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, parsed.error.issues[0]?.message ?? 'Datos inválidos');
    }
    const data = parsed.data;
    if (!isValidDocumentKey(businessId, data.fileKey)) {
      return sendError(reply, 400, 'El archivo no corresponde a este negocio');
    }
    let exists: boolean;
    try {
      exists = await documentObjectExists(businessId, data.fileKey);
    } catch {
      exists = false;
    }
    if (!exists) {
      return sendProblem(
        reply,
        409,
        'DOCUMENT_FILE_MISSING',
        'No se encontró el archivo subido al almacenamiento. Vuelve a intentar la subida.',
      );
    }
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(businessDocuments)
        .values({
          businessId,
          docType: data.docType,
          title: data.title,
          docNumber: data.docNumber ?? null,
          issuingAuthority: data.issuingAuthority ?? null,
          issueDate: data.issueDate ?? null,
          expiryDate: data.expiryDate ?? null,
          fileKey: data.fileKey,
          fileName: data.fileName,
          fileSize: data.fileSize,
          mimeType: data.mimeType,
          checksum: data.checksum.toLowerCase(),
          visibility: data.visibility ?? 'private',
          uploadedBy: request.currentUser!.id,
        })
        .returning();
      await recordAudit(tx, {
        businessId,
        userId: request.currentUser!.id,
        entityType: 'document',
        entityId: row.id,
        action: 'document.created',
        payload: { docType: row.docType, title: row.title, fileName: row.fileName, checksum: row.checksum },
      });
      return row;
    });
    return reply.code(201).send({ document: withAlert(created) });
  });

  app.get('/businesses/:businessId/documents', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const query = request.query as { docType?: string; q?: string; expiry?: string };
    const conditions = [eq(businessDocuments.businessId, businessId)];
    if (query.docType) {
      conditions.push(eq(businessDocuments.docType, query.docType as BusinessDocument['docType']));
    }
    const rows = await db
      .select()
      .from(businessDocuments)
      .where(and(...conditions))
      .orderBy(desc(businessDocuments.createdAt));
    const links = await db
      .select()
      .from(businessDocumentLinks)
      .where(eq(businessDocumentLinks.businessId, businessId));
    const linksByDoc = new Map<string, Array<{ id: string; entityType: string; entityId: string }>>();
    for (const link of links) {
      const list = linksByDoc.get(link.documentId) ?? [];
      list.push({ id: link.id, entityType: link.entityType, entityId: link.entityId });
      linksByDoc.set(link.documentId, list);
    }
    const today = todayIso();
    const q = query.q?.trim().toLowerCase();
    let items = rows.map((row) => ({
      ...withAlert(row, today),
      links: linksByDoc.get(row.id) ?? [],
    }));
    if (q) {
      items = items.filter(
        (row) =>
          row.title.toLowerCase().includes(q) ||
          row.fileName.toLowerCase().includes(q) ||
          (row.docNumber ?? '').toLowerCase().includes(q) ||
          (row.issuingAuthority ?? '').toLowerCase().includes(q),
      );
    }
    if (query.expiry === 'expired') items = items.filter((row) => row.expiryAlert.level === 'expired');
    else if (query.expiry === 'due_soon') {
      items = items.filter((row) => row.expiryAlert.level !== 'expired' && row.expiryAlert.level !== 'ok');
    }
    return { items, total: items.length };
  });

  app.get('/businesses/:businessId/documents/alerts', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const rows = await db.select().from(businessDocuments).where(eq(businessDocuments.businessId, businessId));
    const today = todayIso();
    const items = rows.map((row) => withAlert(row, today));
    return {
      today,
      expired: items.filter((row) => row.expiryAlert.level === 'expired'),
      dueSoon: items.filter((row) => row.expiryAlert.level !== 'expired' && row.expiryAlert.level !== 'ok'),
    };
  });

  app.get('/businesses/:businessId/documents/:id', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const doc = await db.query.businessDocuments.findFirst({
      where: and(eq(businessDocuments.id, id), eq(businessDocuments.businessId, businessId)),
    });
    if (!doc) return sendError(reply, 404, 'Documento no encontrado');
    const links = await db
      .select()
      .from(businessDocumentLinks)
      .where(eq(businessDocumentLinks.documentId, doc.id));
    const enriched = await Promise.all(
      links.map(async (link) => ({
        ...link,
        ...(await resolveLinkLabel(link.entityType, link.entityId)),
      })),
    );
    return { document: { ...withAlert(doc), links: enriched } };
  });

  app.patch('/businesses/:businessId/documents/:id', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const existing = await db.query.businessDocuments.findFirst({
      where: and(eq(businessDocuments.id, id), eq(businessDocuments.businessId, businessId)),
    });
    if (!existing) return sendError(reply, 404, 'Documento no encontrado');
    const parsed = documentUpdateSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, parsed.error.issues[0]?.message ?? 'Datos inválidos');
    }
    const data = parsed.data;
    if (Object.keys(data).length === 0) return sendError(reply, 400, 'No hay campos para actualizar');
    const issueDate = data.issueDate !== undefined ? data.issueDate : existing.issueDate;
    const expiryDate = data.expiryDate !== undefined ? data.expiryDate : existing.expiryDate;
    if (issueDate && expiryDate && expiryDate < issueDate) {
      return sendError(reply, 400, 'La fecha de vencimiento no puede ser anterior a la fecha de emisión');
    }
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(businessDocuments)
        .set({
          docType: data.docType ?? existing.docType,
          title: data.title ?? existing.title,
          docNumber: data.docNumber !== undefined ? data.docNumber : existing.docNumber,
          issuingAuthority:
            data.issuingAuthority !== undefined ? data.issuingAuthority : existing.issuingAuthority,
          issueDate,
          expiryDate,
          visibility: data.visibility ?? existing.visibility,
          updatedAt: new Date(),
        })
        .where(eq(businessDocuments.id, existing.id))
        .returning();
      await recordAudit(tx, {
        businessId,
        userId: request.currentUser!.id,
        entityType: 'document',
        entityId: row.id,
        action: 'document.updated',
        payload: { title: row.title, docType: row.docType, expiryDate: row.expiryDate, visibility: row.visibility },
      });
      return row;
    });
    return { document: withAlert(updated) };
  });

  app.delete('/businesses/:businessId/documents/:id', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const existing = await db.query.businessDocuments.findFirst({
      where: and(eq(businessDocuments.id, id), eq(businessDocuments.businessId, businessId)),
    });
    if (!existing) return sendError(reply, 404, 'Documento no encontrado');
    await db.transaction(async (tx) => {
      await tx.delete(businessDocuments).where(eq(businessDocuments.id, existing.id));
      await recordAudit(tx, {
        businessId,
        userId: request.currentUser!.id,
        entityType: 'document',
        entityId: existing.id,
        action: 'document.deleted',
        payload: { title: existing.title, fileName: existing.fileName },
      });
    });
    await deleteDocumentObject(existing.fileKey);
    return reply.code(204).send();
  });

  app.post('/businesses/:businessId/documents/:id/links', producerOrAdmin, async (request, reply) => {
    const { businessId, id } = request.params as { businessId: string; id: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const doc = await db.query.businessDocuments.findFirst({
      where: and(eq(businessDocuments.id, id), eq(businessDocuments.businessId, businessId)),
    });
    if (!doc) return sendError(reply, 404, 'Documento no encontrado');
    const parsed = documentLinkSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, parsed.error.issues[0]?.message ?? 'Datos inválidos');
    }
    const data = parsed.data;
    if (!(await entityBelongsToBusiness(data.entityType, data.entityId, businessId))) {
      return sendError(reply, 400, 'El registro que intentas vincular no pertenece a este negocio');
    }
    const link = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(businessDocumentLinks)
        .values({
          documentId: doc.id,
          businessId,
          entityType: data.entityType,
          entityId: data.entityId,
        })
        .onConflictDoNothing()
        .returning();
      if (row) {
        await recordAudit(tx, {
          businessId,
          userId: request.currentUser!.id,
          entityType: 'document',
          entityId: doc.id,
          action: 'document.linked',
          payload: { linkId: row.id, entityType: data.entityType, entityId: data.entityId },
        });
      }
      return (
        row ??
        (await tx.query.businessDocumentLinks.findFirst({
          where: and(
            eq(businessDocumentLinks.documentId, doc.id),
            eq(businessDocumentLinks.entityType, data.entityType),
            eq(businessDocumentLinks.entityId, data.entityId),
          ),
        }))
      );
    });
    return reply.code(201).send({
      link: link
        ? { ...link, ...(await resolveLinkLabel(link.entityType, link.entityId)) }
        : null,
    });
  });

  app.delete('/businesses/:businessId/documents/:id/links/:linkId', producerOrAdmin, async (request, reply) => {
    const { businessId, id, linkId } = request.params as { businessId: string; id: string; linkId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const doc = await db.query.businessDocuments.findFirst({
      where: and(eq(businessDocuments.id, id), eq(businessDocuments.businessId, businessId)),
    });
    if (!doc) return sendError(reply, 404, 'Documento no encontrado');
    const link = await db.query.businessDocumentLinks.findFirst({
      where: and(eq(businessDocumentLinks.id, linkId), eq(businessDocumentLinks.documentId, doc.id)),
    });
    if (!link) return sendError(reply, 404, 'Vínculo no encontrado');
    await db.transaction(async (tx) => {
      await tx.delete(businessDocumentLinks).where(eq(businessDocumentLinks.id, link.id));
      await recordAudit(tx, {
        businessId,
        userId: request.currentUser!.id,
        entityType: 'document',
        entityId: doc.id,
        action: 'document.unlinked',
        payload: { linkId: link.id, entityType: link.entityType, entityId: link.entityId },
      });
    });
    return reply.code(204).send();
  });

  app.post(
    '/businesses/:businessId/documents/:id/download-url',
    { preHandler: [requireRole('productor', 'administrador'), downloadLimiter] },
    async (request, reply) => {
      const { businessId, id } = request.params as { businessId: string; id: string };
      const business = await ownedBusiness(request, reply, businessId);
      if (!business) return;
      const doc = await db.query.businessDocuments.findFirst({
        where: and(eq(businessDocuments.id, id), eq(businessDocuments.businessId, businessId)),
      });
      if (!doc) return sendError(reply, 404, 'Documento no encontrado');
      try {
        const target = await createDownloadTarget({ id: doc.id, fileKey: doc.fileKey });
        return { ...target, fileName: doc.fileName, mimeType: doc.mimeType };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'No se pudo firmar la descarga';
        if (message.includes('no está configurado')) return sendError(reply, 503, message);
        throw error;
      }
    },
  );

  // Descarga local firmada (solo desarrollo sin Blob). El enlace expira y va firmado con HMAC.
  app.get('/documents/:id/file', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { exp, sig } = request.query as { exp?: string; sig?: string };
    if (!exp || !sig || !verifyLocalDownloadSignature(id, Number(exp), sig)) {
      return sendError(reply, 403, 'Enlace de descarga inválido o expirado');
    }
    let kind: string;
    try {
      kind = documentStorageKind();
    } catch {
      return sendError(reply, 503, 'El almacenamiento de documentos no está configurado en este entorno');
    }
    if (kind !== 'local') return sendError(reply, 404, 'No encontrado');
    const doc = await db.query.businessDocuments.findFirst({ where: eq(businessDocuments.id, id) });
    if (!doc) return sendError(reply, 404, 'Documento no encontrado');
    let data: Buffer;
    try {
      data = await readLocalDocument(doc.fileKey);
    } catch {
      return sendError(reply, 404, 'Archivo no encontrado en el almacenamiento');
    }
    return reply
      .header('content-type', doc.mimeType)
      .header('content-disposition', `inline; filename="${safeFileName(doc.fileName)}"`)
      .header('cache-control', 'private, no-store')
      .header('x-content-type-options', 'nosniff')
      .send(data);
  });
}
