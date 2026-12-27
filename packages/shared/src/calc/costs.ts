import {
  COST_ITEM_TYPE_GROUP,
  DEFAULT_ROUNDING_RULE,
  type CostItemType,
  type CurrencyCode,
  type RoundingRule,
} from '../compliance.js';
import { CalcError } from './errors.js';
import { Decimal, dec, roundToRule, toFixedHalfUp } from './money.js';

export type CostItemInput = {
  type: CostItemType;
  name: string;
  unitMeasure?: string | null;
  quantity: string | number;
  wastePct?: string | number | null;
  unitCostOriginal: string | number;
  currencyOriginal: CurrencyCode;
  exchangeRateSnapshot?: string | number | null;
  exchangeRateSource?: string | null;
  taxRate?: string | number | null;
  supplierNotes?: string | null;
};

export type CostItemCalculated = {
  /** Costo unitario convertido a CUP (6 decimales). */
  unitCostCup: string;
  /** quantity × (1 + merma/100) × unit_cost_cup, redondeado a 2 decimales. */
  totalCost: string;
  /** Tasa aplicada (6 decimales; 1.000000 para CUP). */
  exchangeRateSnapshot: string;
  exchangeRateSource: string;
};

export type CostSheetCalculationInput = {
  items: CostItemInput[];
  outputQuantity: string | number;
  desiredMarginPct: string | number;
  roundingRule?: RoundingRule;
};

export type CostSheetCalculation = {
  items: CostItemCalculated[];
  totalDirectCost: string;
  totalIndirectCost: string;
  totalTributes: string;
  totalCost: string;
  unitCost: string;
  suggestedPrice: string;
};

function decimalOrThrow(
  value: string | number | null | undefined,
  code: 'INVALID_ITEM_QUANTITY' | 'INVALID_COST' | 'INVALID_MARGIN' | 'INVALID_OUTPUT_QUANTITY',
  message: string,
): Decimal {
  if (value === null || value === undefined || value === '') {
    throw new CalcError(code, message);
  }
  try {
    const result = new Decimal(value);
    if (!result.isFinite()) throw new Error('not finite');
    return result;
  } catch {
    throw new CalcError(code, message);
  }
}

/** Tasa de cambio a CUP para una moneda: 1 para CUP, obligatoria y positiva para divisas. */
export function resolveExchangeRate(currency: CurrencyCode, rate?: string | number | null): Decimal {
  if (currency === 'CUP') return new Decimal(1);
  const parsed = decimalOrThrow(
    rate,
    'MISSING_EXCHANGE_RATE' as 'INVALID_COST',
    `Falta la tasa de cambio para ${currency}`,
  );
  if (!parsed.gt(0)) {
    throw new CalcError('MISSING_EXCHANGE_RATE', `La tasa de cambio para ${currency} debe ser mayor a 0`);
  }
  return parsed;
}

export function calculateCostItem(item: CostItemInput): CostItemCalculated {
  const label = item.name?.trim() || 'ítem';
  const quantity = decimalOrThrow(
    item.quantity,
    'INVALID_ITEM_QUANTITY',
    `La cantidad de "${label}" debe ser un número mayor a 0`,
  );
  if (!quantity.gt(0)) {
    throw new CalcError('INVALID_ITEM_QUANTITY', `La cantidad de "${label}" debe ser mayor a 0`);
  }
  const unitCostOriginal = decimalOrThrow(
    item.unitCostOriginal,
    'INVALID_COST',
    `El costo unitario de "${label}" es inválido`,
  );
  if (unitCostOriginal.lt(0)) {
    throw new CalcError('INVALID_COST', `El costo unitario de "${label}" no puede ser negativo`);
  }
  const waste =
    item.wastePct === null || item.wastePct === undefined || item.wastePct === ''
      ? new Decimal(0)
      : decimalOrThrow(item.wastePct, 'INVALID_COST', `La merma de "${label}" es inválida`);
  if (waste.lt(0)) {
    throw new CalcError('INVALID_COST', `La merma de "${label}" no puede ser negativa`);
  }
  const rate = resolveExchangeRate(item.currencyOriginal, item.exchangeRateSnapshot);
  const unitCostCup = unitCostOriginal.mul(rate);
  const total = quantity.mul(new Decimal(1).plus(waste.div(100))).mul(unitCostCup);
  return {
    unitCostCup: unitCostCup.toFixed(6),
    totalCost: toFixedHalfUp(total, 2),
    exchangeRateSnapshot: rate.toFixed(6),
    exchangeRateSource:
      item.exchangeRateSource?.trim() ||
      (item.currencyOriginal === 'CUP' ? 'Moneda nacional (CUP)' : 'Manual'),
  };
}

/**
 * Calcula la ficha completa. Los totales por tipo se suman a partir de los
 * importes redondeados de cada ítem para que la suma mostrada coincida.
 */
export function calculateCostSheet(input: CostSheetCalculationInput): CostSheetCalculation {
  if (input.items.length === 0) {
    throw new CalcError('EMPTY_ITEMS', 'La ficha debe tener al menos un ítem de costo');
  }
  const outputQuantity = decimalOrThrow(
    input.outputQuantity,
    'INVALID_OUTPUT_QUANTITY',
    'Indica la cantidad producida en el período (mayor a 0)',
  );
  if (!outputQuantity.gt(0)) {
    throw new CalcError('INVALID_OUTPUT_QUANTITY', 'La cantidad producida debe ser mayor a 0');
  }
  const margin =
    input.desiredMarginPct === null || input.desiredMarginPct === undefined || input.desiredMarginPct === ''
      ? new Decimal(0)
      : decimalOrThrow(input.desiredMarginPct, 'INVALID_MARGIN', 'El margen deseado es inválido');
  if (margin.lt(0)) {
    throw new CalcError('INVALID_MARGIN', 'El margen deseado no puede ser negativo');
  }

  const calculatedItems = input.items.map((item) => calculateCostItem(item));

  let totalDirect = new Decimal(0);
  let totalIndirect = new Decimal(0);
  let totalTributes = new Decimal(0);

  input.items.forEach((item, index) => {
    const itemTotal = new Decimal(calculatedItems[index].totalCost);
    const group = COST_ITEM_TYPE_GROUP[item.type] ?? 'indirect';
    if (group === 'direct') totalDirect = totalDirect.plus(itemTotal);
    else if (group === 'tribute') totalTributes = totalTributes.plus(itemTotal);
    else totalIndirect = totalIndirect.plus(itemTotal);
  });

  const totalCost = totalDirect.plus(totalIndirect).plus(totalTributes);
  const unitCost = totalCost.div(outputQuantity).toFixed(4);
  const roundingRule = input.roundingRule ?? DEFAULT_ROUNDING_RULE;
  const suggestedPrice = roundToRule(
    new Decimal(unitCost).mul(new Decimal(1).plus(margin.div(100))),
    roundingRule,
  );

  return {
    items: calculatedItems,
    totalDirectCost: toFixedHalfUp(totalDirect, 2),
    totalIndirectCost: toFixedHalfUp(totalIndirect, 2),
    totalTributes: toFixedHalfUp(totalTributes, 2),
    totalCost: toFixedHalfUp(totalCost, 2),
    unitCost,
    suggestedPrice,
  };
}
