import { db } from '../db.js';
import { auditLogs } from '../schema.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type AuditClient = typeof db | Tx;

export type AuditInput = {
  businessId?: string | null;
  userId?: string | null;
  entityType: string;
  entityId?: string | null;
  action: string;
  payload?: Record<string, unknown> | null;
};

/** Registra una acción de auditoría. Debe llamarse dentro de la misma transacción que la mutación. */
export async function recordAudit(client: AuditClient, input: AuditInput): Promise<void> {
  const executor = client as typeof db;
  await executor.insert(auditLogs).values({
    businessId: input.businessId ?? null,
    userId: input.userId ?? null,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    action: input.action,
    payload: input.payload ?? null,
  });
}
