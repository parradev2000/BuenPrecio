import { z } from 'zod';
import { COST_ITEM_TYPES, COST_SHEET_STATUSES, CURRENCIES, ROUNDING_RULES } from './compliance.js';
import { decimalRange, isoDateSchema } from './validation.js';

export const costSheetItemInputSchema = z.object({
  type: z.enum(COST_ITEM_TYPES),
  name: z
    .string()
    .trim()
    .min(1, 'Escribe el nombre del ítem')
    .max(200, 'El nombre no puede superar 200 caracteres'),
  unitMeasure: z.string().trim().max(40, 'La unidad de medida no puede superar 40 caracteres').nullable().optional(),
  quantity: decimalRange('0.0001', '999999999', 'La cantidad debe ser mayor a 0'),
  wastePct: decimalRange('0', '1000', 'La merma debe estar entre 0 % y 1000 %').nullable().optional(),
  unitCostOriginal: decimalRange('0', '999999999', 'El costo unitario no puede ser negativo'),
  currencyOriginal: z.enum(CURRENCIES),
  exchangeRateSnapshot: decimalRange('0.000001', '999999999', 'La tasa de cambio debe ser mayor a 0')
    .nullable()
    .optional(),
  exchangeRateSource: z.string().trim().max(200, 'La fuente de la tasa es demasiado larga').nullable().optional(),
  isTaxOrContribution: z.boolean().optional(),
  taxRate: decimalRange('0', '100', 'La tasa del tributo debe estar entre 0 % y 100 %').nullable().optional(),
  supplierNotes: z.string().trim().max(500, 'La nota no puede superar 500 caracteres').nullable().optional(),
});

export const costSheetInputSchema = z.object({
  itemId: z.string().uuid('Producto del catálogo inválido').nullable().optional(),
  name: z
    .string()
    .trim()
    .min(1, 'Escribe el nombre de la ficha')
    .max(200, 'El nombre no puede superar 200 caracteres'),
  outputQuantity: decimalRange('0.0001', '999999999', 'La cantidad producida debe ser mayor a 0'),
  desiredMarginPct: decimalRange('0', '1000', 'El margen deseado debe estar entre 0 % y 1000 %'),
  roundingRule: z.enum(ROUNDING_RULES).optional(),
  calculationDate: isoDateSchema.optional(),
  reviewFrequencyMonths: z
    .number()
    .int('La frecuencia debe ser un número entero de meses')
    .min(1, 'La frecuencia mínima es 1 mes')
    .max(60, 'La frecuencia máxima es 60 meses')
    .optional(),
  normativeReference: z.string().trim().max(300, 'La referencia normativa es demasiado larga').nullable().optional(),
  notes: z.string().trim().max(2000, 'Las notas no pueden superar 2000 caracteres').nullable().optional(),
  items: z
    .array(costSheetItemInputSchema)
    .min(1, 'Agrega al menos un ítem de costo')
    .max(200, 'La ficha no puede tener más de 200 ítems'),
});

export const costSheetReviewSchema = z.object({
  reviewDate: isoDateSchema.optional(),
  notes: z.string().trim().max(2000, 'Las notas no pueden superar 2000 caracteres').nullable().optional(),
});

export const exchangeRateManualSchema = z.object({
  currency: z.enum(['USD', 'MLC', 'EUR']),
  rateCup: decimalRange('0.000001', '999999999', 'La tasa debe ser mayor a 0'),
});

export type CostSheetStatusValue = (typeof COST_SHEET_STATUSES)[number];
export type CostSheetItemPayload = z.infer<typeof costSheetItemInputSchema>;
export type CostSheetPayload = z.infer<typeof costSheetInputSchema>;
export type CostSheetReviewPayload = z.infer<typeof costSheetReviewSchema>;
export type ExchangeRateManualPayload = z.infer<typeof exchangeRateManualSchema>;
