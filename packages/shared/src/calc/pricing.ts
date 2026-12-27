import {
  DEFAULT_ROUNDING_RULE,
  REGULATED_MAX_MARGIN_PCT,
  type PriceMarginType,
  type RoundingRule,
} from '../compliance.js';
import { CalcError } from './errors.js';
import { Decimal, dec, roundToRule, toFixedHalfUp } from './money.js';

export type PriceCalculationInput = {
  /** Costo unitario en CUP. */
  unitCost: string | number;
  /** Margen en porcentaje sobre el costo (markup). */
  marginPct: string | number;
  /** Impuestos sobre ventas u otros, en porcentaje. */
  taxesPct?: string | number | null;
  roundingRule?: RoundingRule;
  marginType?: PriceMarginType;
  /** Marca del producto en el catálogo (`business_items.regulated`). */
  regulated?: boolean;
};

export type PriceCalculation = {
  baseCost: string;
  finalPrice: string;
  /** Margen real calculado sobre el PVP ya redondeado. */
  realMarginPct: string;
  declaredMarginPct: string;
  capPct: number | null;
  exceedsCap: boolean;
  isRegulated: boolean;
};

function decimalOrThrow(
  value: string | number | null | undefined,
  code: 'INVALID_COST' | 'INVALID_MARGIN' | 'INVALID_TAX_RATE',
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

/**
 * PVP = redondeo(unit_cost × (1 + margen/100) × (1 + impuestos/100)).
 * El tope de margen regulado se evalúa sobre el margen declarado y sobre el
 * margen real del PVP redondeado, para que el redondeo no rompa el límite.
 */
export function calculateFinalPrice(input: PriceCalculationInput): PriceCalculation {
  const unitCost = decimalOrThrow(input.unitCost, 'INVALID_COST', 'El costo unitario debe ser mayor a 0');
  if (!unitCost.gt(0)) {
    throw new CalcError('INVALID_COST', 'El costo unitario debe ser mayor a 0');
  }
  const margin = decimalOrThrow(input.marginPct, 'INVALID_MARGIN', 'El margen es inválido');
  if (margin.lt(0) || margin.gt(1000)) {
    throw new CalcError('INVALID_MARGIN', 'El margen debe estar entre 0 % y 1000 %');
  }
  const taxes =
    input.taxesPct === null || input.taxesPct === undefined || input.taxesPct === ''
      ? new Decimal(0)
      : decimalOrThrow(input.taxesPct, 'INVALID_TAX_RATE', 'Los impuestos son inválidos');
  if (taxes.lt(0) || taxes.gt(100)) {
    throw new CalcError('INVALID_TAX_RATE', 'Los impuestos deben estar entre 0 % y 100 %');
  }

  const roundingRule = input.roundingRule ?? DEFAULT_ROUNDING_RULE;
  const costWithTaxes = unitCost.mul(new Decimal(1).plus(taxes.div(100)));
  const rawPrice = costWithTaxes.mul(new Decimal(1).plus(margin.div(100)));
  const finalPrice = new Decimal(roundToRule(rawPrice, roundingRule));
  const realMargin = finalPrice.div(costWithTaxes).minus(1).mul(100);
  const isRegulated = input.regulated === true || input.marginType === 'regulated';
  const cap = REGULATED_MAX_MARGIN_PCT;
  const exceedsCap = isRegulated && (margin.gt(cap) || realMargin.gt(cap));

  return {
    baseCost: unitCost.toFixed(4),
    finalPrice: finalPrice.toFixed(2),
    realMarginPct: toFixedHalfUp(realMargin, 2),
    declaredMarginPct: toFixedHalfUp(margin, 2),
    capPct: isRegulated ? cap : null,
    exceedsCap,
    isRegulated,
  };
}

/**
 * Margen real (%) de un precio de catálogo frente al costo unitario de su ficha:
 * ((precio_catálogo / (costo × (1 + impuestos/100))) - 1) × 100.
 */
export function realMarginPct(input: {
  unitCost: string | number;
  catalogPrice: string | number;
  taxesPct?: string | number | null;
}): string {
  try {
    const cost = dec(input.unitCost);
    const price = dec(input.catalogPrice);
    const taxes = input.taxesPct == null || input.taxesPct === '' ? new Decimal(0) : dec(input.taxesPct);
    const base = cost.mul(new Decimal(1).plus(taxes.div(100)));
    if (!base.gt(0) || !price.isFinite()) return '0.00';
    return toFixedHalfUp(price.div(base).minus(1).mul(100), 2);
  } catch {
    return '0.00';
  }
}

/** Importe de un tributo: base × tasa / 100, redondeado a 2 decimales. */
export function calculateTaxAmount(baseAmount: string | number, ratePct: string | number): string {
  const base = decimalOrThrow(baseAmount, 'INVALID_COST', 'La base de cálculo es inválida');
  const rate = decimalOrThrow(ratePct, 'INVALID_TAX_RATE', 'La tasa es inválida');
  if (base.lt(0)) throw new CalcError('INVALID_COST', 'La base de cálculo no puede ser negativa');
  if (rate.lt(0) || rate.gt(100)) {
    throw new CalcError('INVALID_TAX_RATE', 'La tasa debe estar entre 0 % y 100 %');
  }
  return toFixedHalfUp(base.mul(rate.div(100)), 2);
}
