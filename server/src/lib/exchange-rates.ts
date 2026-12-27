import { Decimal } from '@buenprecio/shared';
import {
  EXCHANGE_RATE_DEFAULT_TTL_MINUTES,
  EXCHANGE_RATE_DEFAULT_URL,
  EXCHANGE_RATE_SOURCE_ELTOQUE,
  EXCHANGE_RATE_SOURCE_MANUAL,
  FOREIGN_CURRENCIES,
  type ForeignCurrency,
} from '@buenprecio/shared';
import { desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db.js';
import { env } from '../env.js';
import { exchangeRates, type ExchangeRateRow } from '../schema.js';

export type RateSnapshot = {
  currency: ForeignCurrency;
  rateCup: string;
  source: string;
  fetchedAt: string;
};

export type LatestRates = {
  base: 'CUP';
  rates: RateSnapshot[];
  ttlMinutes: number;
  sourceConfigured: boolean;
  manualAllowed: boolean;
};

function ttlMs(): number {
  return (env.EXCHANGE_RATES_TTL_MINUTES ?? EXCHANGE_RATE_DEFAULT_TTL_MINUTES) * 60_000;
}

function toSnapshot(row: ExchangeRateRow): RateSnapshot {
  return {
    currency: row.currency as ForeignCurrency,
    rateCup: row.rateCup,
    source: row.source,
    fetchedAt: row.fetchedAt.toISOString(),
  };
}

function parsePositiveRate(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  let text = String(value).trim();
  if (typeof value === 'string' && text.includes(',') && !text.includes('.')) {
    text = text.replace(',', '.');
  }
  try {
    const parsed = new Decimal(text);
    if (!parsed.isFinite() || !parsed.gt(0) || parsed.gte(1_000_000_000)) return null;
    return parsed.toFixed(6);
  } catch {
    return null;
  }
}

const RATE_FIELD_KEYS = ['rate', 'value', 'sell', 'venta', 'amount', 'price', 'compra', 'buy'] as const;
const CURRENCY_FIELD_KEYS = ['currency', 'code', 'moneda', 'symbol', 'iso', 'key'] as const;

function isForeignCurrency(value: unknown): value is ForeignCurrency {
  return typeof value === 'string' && (FOREIGN_CURRENCIES as readonly string[]).includes(value.trim().toUpperCase());
}

function rateFromObject(obj: Record<string, unknown>): string | null {
  for (const field of RATE_FIELD_KEYS) {
    if (obj[field] !== undefined && obj[field] !== null) {
      const parsed = parsePositiveRate(obj[field]);
      if (parsed) return parsed;
    }
  }
  return null;
}

/**
 * Extrae tasas USD/MLC/EUR de la respuesta de elTOQUE TRMI. La API puede
 * devolver los valores en la raíz (`{ USD: 400 }`), bajo `rates` o como
 * arreglos/objetos por moneda (`{ currency: 'USD', rate: 400 }`); se recorre la
 * estructura y se normaliza a CUP por 1 unidad de divisa.
 */
export function extractRatesFromPayload(payload: unknown): Partial<Record<ForeignCurrency, string>> {
  const found: Partial<Record<ForeignCurrency, string>> = {};

  function visit(node: unknown, depth: number) {
    if (depth > 6 || node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const entry of node) visit(entry, depth + 1);
      return;
    }
    const obj = node as Record<string, unknown>;
    // Forma { currency: 'USD', rate: 400 } o { code: 'EUR', sell: 440 }.
    for (const field of CURRENCY_FIELD_KEYS) {
      const declared = obj[field];
      if (isForeignCurrency(declared)) {
        const currency = declared.trim().toUpperCase() as ForeignCurrency;
        if (found[currency] === undefined) {
          const parsed = rateFromObject(obj);
          if (parsed) found[currency] = parsed;
        }
      }
    }
    for (const [key, value] of Object.entries(obj)) {
      const upper = key.toUpperCase();
      if ((FOREIGN_CURRENCIES as readonly string[]).includes(upper) && found[upper as ForeignCurrency] === undefined) {
        let candidate: unknown = value;
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          const nested = value as Record<string, unknown>;
          candidate = nested.rate ?? nested.value ?? nested.sell ?? nested.venta ?? nested.amount;
        }
        const parsed = parsePositiveRate(candidate);
        if (parsed) found[upper as ForeignCurrency] = parsed;
      }
      if (value && typeof value === 'object') visit(value, depth + 1);
    }
  }

  visit(payload, 0);
  return found;
}

/** Consulta elTOQUE TRMI, normaliza y guarda las tasas en cache. */
export async function fetchAndCacheRates(): Promise<RateSnapshot[]> {
  const token = env.ELTOQUE_API_TOKEN;
  if (!token) {
    throw new Error('La integración con elTOQUE no está configurada (falta ELTOQUE_API_TOKEN)');
  }
  const url = env.ELTOQUE_API_URL || EXCHANGE_RATE_DEFAULT_URL;
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new Error('No se pudo conectar con elTOQUE TRMI');
  }
  if (!response.ok) {
    throw new Error(`elTOQUE TRMI respondió con error ${response.status}`);
  }
  const payload: unknown = await response.json().catch(() => null);
  if (payload === null) {
    throw new Error('La respuesta de elTOQUE TRMI no es JSON válido');
  }
  const extracted = extractRatesFromPayload(payload);
  const entries = FOREIGN_CURRENCIES.flatMap((currency) => {
    const rateCup = extracted[currency];
    return rateCup ? [{ currency, rateCup }] : [];
  });
  if (entries.length === 0) {
    throw new Error('La respuesta de elTOQUE TRMI no contiene tasas reconocibles');
  }
  const fetchedAt = new Date();
  await db.insert(exchangeRates).values(
    entries.map((entry) => ({
      source: EXCHANGE_RATE_SOURCE_ELTOQUE,
      currency: entry.currency,
      rateCup: entry.rateCup,
      fetchedAt,
      rawPayload: payload as Record<string, unknown>,
    })),
  );
  return entries.map((entry) => ({
    currency: entry.currency,
    rateCup: entry.rateCup,
    source: EXCHANGE_RATE_SOURCE_ELTOQUE,
    fetchedAt: fetchedAt.toISOString(),
  }));
}

/** Última tasa conocida por moneda (sin importar la fuente). */
export async function latestRatesFromCache(): Promise<RateSnapshot[]> {
  const rows = await db
    .select()
    .from(exchangeRates)
    .where(inArray(exchangeRates.currency, [...FOREIGN_CURRENCIES]))
    .orderBy(desc(exchangeRates.fetchedAt))
    .limit(100);
  const seen = new Map<ForeignCurrency, RateSnapshot>();
  for (const row of rows) {
    const currency = row.currency as ForeignCurrency;
    if (!seen.has(currency)) seen.set(currency, toSnapshot(row));
  }
  return [...seen.values()];
}

/**
 * Devuelve las tasas cacheadas y, si hay token configurado y el cache está
 * vencido, intenta refrescar desde elTOQUE sin bloquear la respuesta por un fallo.
 */
export async function getLatestRates(options: { refreshIfStale?: boolean } = {}): Promise<LatestRates> {
  const refreshIfStale = options.refreshIfStale ?? true;
  let rates = await latestRatesFromCache();

  if (refreshIfStale && env.ELTOQUE_API_TOKEN) {
    const eltoqueLatest = rates
      .filter((rate) => rate.source === EXCHANGE_RATE_SOURCE_ELTOQUE)
      .map((rate) => Date.parse(rate.fetchedAt))
      .sort((a, b) => b - a)[0];
    const stale = eltoqueLatest === undefined || Date.now() - eltoqueLatest > ttlMs();
    if (stale) {
      try {
        await fetchAndCacheRates();
        rates = await latestRatesFromCache();
      } catch (error) {
        console.warn('[exchange-rates] refresco automático falló:', error instanceof Error ? error.message : error);
      }
    }
  }

  return {
    base: 'CUP',
    rates,
    ttlMinutes: env.EXCHANGE_RATES_TTL_MINUTES ?? EXCHANGE_RATE_DEFAULT_TTL_MINUTES,
    sourceConfigured: Boolean(env.ELTOQUE_API_TOKEN),
    manualAllowed: true,
  };
}

export async function setManualRate(
  currency: ForeignCurrency,
  rateCup: string,
  userId: string,
): Promise<RateSnapshot> {
  const [row] = await db
    .insert(exchangeRates)
    .values({
      source: EXCHANGE_RATE_SOURCE_MANUAL,
      currency,
      rateCup,
      rawPayload: { manual: true, userId },
    })
    .returning();
  return toSnapshot(row);
}

export async function latestRateForCurrency(currency: ForeignCurrency): Promise<RateSnapshot | null> {
  const row = await db.query.exchangeRates.findFirst({
    where: eq(exchangeRates.currency, currency),
    orderBy: (table, { desc: orderDesc }) => [orderDesc(table.fetchedAt)],
  });
  return row ? toSnapshot(row) : null;
}
