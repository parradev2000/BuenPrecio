import { z } from 'zod';
import { Decimal } from './calc/money.js';

/** Acepta número JSON o cadena decimal y lo normaliza a string para calcular con Decimal. */
export const decimalInputSchema = z
  .union([
    z.number().refine((value) => Number.isFinite(value), 'Número inválido'),
    z.string().trim().regex(/^-?\d+(\.\d+)?$/, 'Número inválido'),
  ])
  .transform((value) => (typeof value === 'number' ? String(value) : value));

export function decimalRange(min: string | null, max: string | null, message: string) {
  return decimalInputSchema.refine((value) => {
    try {
      const parsed = new Decimal(value);
      return (min === null || parsed.gte(min)) && (max === null || parsed.lte(max));
    } catch {
      return false;
    }
  }, message);
}

export const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (usa YYYY-MM-DD)')
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'Fecha inválida');

export const periodSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Período inválido (usa YYYY-MM)');
