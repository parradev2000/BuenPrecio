import { Decimal } from 'decimal.js';
import type { RoundingRule } from '../compliance.js';

export { Decimal };

export type DecimalInput = Decimal.Value;

export function dec(value: DecimalInput): Decimal {
  return new Decimal(value);
}

/** Convierte un valor de formulario en Decimal; devuelve null si está vacío o no es numérico. */
export function tryDec(value: unknown): Decimal | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  try {
    const result = new Decimal(String(value).trim());
    return result.isFinite() ? result : null;
  } catch {
    return null;
  }
}

export function toFixedHalfUp(value: DecimalInput, decimals: number): string {
  return dec(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed(decimals);
}

export function roundHalfUpNumber(value: DecimalInput, decimals = 2): number {
  return dec(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
}

/**
 * Redondea un importe según la regla configurada (múltiplo de 0.01, 0.05 o 0.10).
 * `none` equivale a redondear a 2 decimales (0.01).
 */
export function roundToRule(value: DecimalInput, rule: RoundingRule = '0.05'): string {
  const step = dec(rule === 'none' ? '0.01' : rule);
  const rounded = dec(value)
    .div(step)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
    .mul(step);
  return rounded.toFixed(2);
}

/** Formatea un importe con separador de miles y dos decimales (es-CU). */
export function formatAmount(value: string | number | null | undefined): string {
  const parsed = tryDec(value);
  if (!parsed) return '0.00';
  return parsed.toNumber().toLocaleString('es-CU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatPct(value: string | number | null | undefined): string {
  const parsed = tryDec(value);
  if (!parsed) return '0.00 %';
  return `${parsed.toFixed(2)} %`;
}
