import type { FastifyInstance } from 'fastify';
import { exchangeRateManualSchema } from '@buenprecio/shared';
import { db } from '../db.js';
import { ownedBusiness } from '../lib/access.js';
import { recordAudit } from '../lib/audit.js';
import { sendError, sendProblem } from '../lib/errors.js';
import { fetchAndCacheRates, getLatestRates, setManualRate } from '../lib/exchange-rates.js';
import { createRateLimit } from '../lib/rate-limit.js';
import { requireRole } from '../middleware/auth.js';

export async function exchangeRateRoutes(app: FastifyInstance) {
  const producerOrAdmin = { preHandler: requireRole('productor', 'administrador') };
  const refreshLimiter = createRateLimit({ windowMs: 60_000, max: 10, keyPrefix: 'rates-refresh' });

  app.get('/businesses/:businessId/exchange-rates', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    return getLatestRates({ refreshIfStale: true });
  });

  app.post(
    '/businesses/:businessId/exchange-rates/refresh',
    { preHandler: [requireRole('productor', 'administrador'), refreshLimiter] },
    async (request, reply) => {
      const { businessId } = request.params as { businessId: string };
      const business = await ownedBusiness(request, reply, businessId);
      if (!business) return;
      try {
        const refreshed = await fetchAndCacheRates();
        await recordAudit(db, {
          businessId,
          userId: request.currentUser!.id,
          entityType: 'exchange_rate',
          action: 'exchange_rates.refreshed',
          payload: { rates: refreshed.map((rate) => ({ currency: rate.currency, rateCup: rate.rateCup })) },
        });
        return getLatestRates({ refreshIfStale: false });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'No se pudieron actualizar las tasas';
        if (message.includes('ELTOQUE_API_TOKEN')) {
          return sendProblem(reply, 503, 'EXCHANGE_RATES_NOT_CONFIGURED', message);
        }
        return sendProblem(reply, 502, 'EXCHANGE_RATES_UPSTREAM_ERROR', message);
      }
    },
  );

  app.put('/businesses/:businessId/exchange-rates/manual', producerOrAdmin, async (request, reply) => {
    const { businessId } = request.params as { businessId: string };
    const business = await ownedBusiness(request, reply, businessId);
    if (!business) return;
    const parsed = exchangeRateManualSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, parsed.error.issues[0]?.message ?? 'Datos inválidos');
    }
    const rate = await setManualRate(parsed.data.currency, parsed.data.rateCup, request.currentUser!.id);
    await recordAudit(db, {
      businessId,
      userId: request.currentUser!.id,
      entityType: 'exchange_rate',
      action: 'exchange_rates.manual',
      payload: { currency: rate.currency, rateCup: rate.rateCup },
    });
    return { rate, ...(await getLatestRates({ refreshIfStale: false })) };
  });
}
