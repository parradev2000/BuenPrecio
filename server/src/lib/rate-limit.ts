import type { FastifyReply, FastifyRequest } from 'fastify';
import { sendError } from './errors.js';

type Bucket = { count: number; resetAt: number };

/**
 * Limitador simple en memoria por IP. En serverless el estado es por instancia,
 * suficiente como primera barrera para endpoints costosos (PDF, exportaciones, tasas).
 */
export function createRateLimit(options: { windowMs: number; max: number; keyPrefix: string }) {
  const buckets = new Map<string, Bucket>();

  return async function rateLimit(request: FastifyRequest, reply: FastifyReply) {
    const now = Date.now();
    if (buckets.size > 5000) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
      }
    }
    const key = `${options.keyPrefix}:${request.ip || 'unknown'}`;
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      return;
    }
    current.count += 1;
    if (current.count > options.max) {
      reply.header('retry-after', String(Math.ceil((current.resetAt - now) / 1000)));
      return sendError(reply, 429, 'Demasiadas solicitudes. Intenta de nuevo en unos minutos.');
    }
  };
}
