import type { FastifyReply } from 'fastify';
import {
  CalcError,
  type CostItemCalculated,
  type CostItemInput,
  type CostSheetItemPayload,
} from '@buenprecio/shared';
import { sendProblem } from './errors.js';
import type { CostSheetItem, NewCostSheetItem } from '../schema.js';

/** Convierte los ítems validados por Zod en la entrada del motor de cálculo. */
export function calcInputFromPayload(items: CostSheetItemPayload[]): CostItemInput[] {
  return items.map((item) => ({
    type: item.type,
    name: item.name,
    unitMeasure: item.unitMeasure ?? null,
    quantity: item.quantity,
    wastePct: item.wastePct ?? '0',
    unitCostOriginal: item.unitCostOriginal,
    currencyOriginal: item.currencyOriginal,
    exchangeRateSnapshot: item.exchangeRateSnapshot ?? null,
    exchangeRateSource: item.exchangeRateSource ?? null,
    taxRate: item.taxRate ?? null,
    supplierNotes: item.supplierNotes ?? null,
  }));
}

/** Convierte ítems guardados en la entrada del motor de cálculo (para versionar/recalcular). */
export function calcInputFromRow(row: CostSheetItem): CostItemInput {
  return {
    type: row.type,
    name: row.name,
    unitMeasure: row.unitMeasure,
    quantity: row.quantity,
    wastePct: row.wastePct,
    unitCostOriginal: row.unitCostOriginal,
    currencyOriginal: row.currencyOriginal,
    exchangeRateSnapshot: row.exchangeRateSnapshot,
    exchangeRateSource: row.exchangeRateSource,
    taxRate: row.taxRate,
    supplierNotes: row.supplierNotes,
  };
}

export function itemInsertValues(
  costSheetId: string,
  position: number,
  item: CostSheetItemPayload,
  calculated: CostItemCalculated,
): NewCostSheetItem {
  return {
    costSheetId,
    position,
    type: item.type,
    name: item.name,
    unitMeasure: item.unitMeasure ?? null,
    quantity: item.quantity,
    wastePct: item.wastePct ?? '0',
    unitCostOriginal: item.unitCostOriginal,
    currencyOriginal: item.currencyOriginal,
    exchangeRateSnapshot: calculated.exchangeRateSnapshot,
    exchangeRateSource: calculated.exchangeRateSource,
    unitCostCup: calculated.unitCostCup,
    totalCost: calculated.totalCost,
    isTaxOrContribution: item.isTaxOrContribution ?? item.type === 'tax_contribution',
    taxRate: item.taxRate ?? null,
    supplierNotes: item.supplierNotes ?? null,
  };
}

/** Si el error es de cálculo, responde 422 con su código y devuelve true. */
export function respondCalcError(reply: FastifyReply, error: unknown): boolean {
  if (error instanceof CalcError) {
    sendProblem(reply, 422, error.code, error.message);
    return true;
  }
  return false;
}
