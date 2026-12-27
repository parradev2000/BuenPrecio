import { z } from 'zod';
import { TAX_OBLIGATION_STATUSES, TAX_TYPE_CODES } from './compliance.js';
import { decimalRange, isoDateSchema, periodSchema } from './validation.js';

export const taxObligationInputSchema = z.object({
  costSheetId: z.string().uuid('Ficha de costos inválida').nullable().optional(),
  taxType: z.enum(TAX_TYPE_CODES),
  period: periodSchema,
  dueDate: isoDateSchema.nullable().optional(),
  baseAmount: decimalRange('0', '999999999999', 'La base de cálculo es inválida'),
  ratePct: decimalRange('0', '100', 'La tasa debe estar entre 0 % y 100 %'),
  notes: z.string().trim().max(500, 'Las notas no pueden superar 500 caracteres').nullable().optional(),
});

export const taxObligationUpdateSchema = taxObligationInputSchema.partial().extend({
  status: z.enum(TAX_OBLIGATION_STATUSES).optional(),
});

export type TaxObligationPayload = z.infer<typeof taxObligationInputSchema>;
export type TaxObligationUpdatePayload = z.infer<typeof taxObligationUpdateSchema>;
