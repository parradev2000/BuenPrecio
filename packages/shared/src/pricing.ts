import { z } from 'zod';
import { PRICE_MARGIN_TYPES, ROUNDING_RULES } from './compliance.js';
import { decimalRange, isoDateSchema } from './validation.js';

export const priceRecordInputSchema = z
  .object({
    itemId: z.string().uuid('Producto del catálogo inválido').nullable().optional(),
    costSheetId: z.string().uuid('Ficha de costos inválida'),
    marginPct: decimalRange('0', '1000', 'El margen debe estar entre 0 % y 1000 %'),
    marginType: z.enum(PRICE_MARGIN_TYPES),
    taxesPct: decimalRange('0', '100', 'Los impuestos deben estar entre 0 % y 100 %').nullable().optional(),
    roundingRule: z.enum(ROUNDING_RULES).optional(),
    normativeBasis: z
      .string()
      .trim()
      .min(1, 'Indica la base normativa del precio')
      .max(300, 'La base normativa no puede superar 300 caracteres'),
    effectiveFrom: isoDateSchema.optional(),
    effectiveTo: isoDateSchema.nullable().optional(),
    justification: z.string().trim().max(1000, 'La justificación no puede superar 1000 caracteres').nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.effectiveFrom && data.effectiveTo && data.effectiveTo < data.effectiveFrom) {
      ctx.addIssue({
        code: 'custom',
        message: 'La fecha de fin no puede ser anterior a la fecha de inicio',
        path: ['effectiveTo'],
      });
    }
  });

export type PriceRecordPayload = z.infer<typeof priceRecordInputSchema>;
