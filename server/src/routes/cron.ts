import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { env } from '../env.js';
import { sendError } from '../lib/errors.js';
import { fetchAndCacheRates, getLatestRates } from '../lib/exchange-rates.js';

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Mantenimiento diario (Vercel Cron). Refresca las tasas de cambio si elTOQUE
 * está configurado. Los vencimientos de fichas, tributos y documentos se
 * derivan en lectura, así que no requieren actualización almacenada.
 */
export async function cronRoutes(app: FastifyInstance) {
  app.get('/cron/maintenance', async (request, reply) => {
    const secret = env.CRON_SECRET;
    if (!secret) return sendError(reply, 503, 'Cron no configurado (falta CRON_SECRET)');
    const header = String(request.headers.authorization ?? '');
    const provided = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!provided || !safeEqual(provided, secret)) {
      return sendError(reply, 401, 'No autorizado');
    }

    const result: {
      ok: boolean;
      ranAt: string;
      exchangeRates: { refreshed: boolean; count: number; error?: string };
    } = {
      ok: true,
      ranAt: new Date().toISOString(),
      exchangeRates: { refreshed: false, count: 0 },
    };

    if (!env.ELTOQUE_API_TOKEN) {
      result.exchangeRates.error = 'ELTOQUE_API_TOKEN no configurado; se conservan las tasas manuales o cacheadas';
    } else {
      try {
        const rates = await fetchAndCacheRates();
        result.exchangeRates = { refreshed: true, count: rates.length };
      } catch (error) {
        result.ok = false;
        result.exchangeRates.error = error instanceof Error ? error.message : 'Error al consultar elTOQUE';
      }
    }

    const latest = await getLatestRates({ refreshIfStale: false });
    return { ...result, cachedRates: latest.rates.map((rate) => ({ currency: rate.currency, rateCup: rate.rateCup, source: rate.source })) };
  });
}
