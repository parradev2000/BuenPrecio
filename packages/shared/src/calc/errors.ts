export type CalcErrorCode =
  | 'INVALID_OUTPUT_QUANTITY'
  | 'MISSING_EXCHANGE_RATE'
  | 'INVALID_ITEM_QUANTITY'
  | 'INVALID_COST'
  | 'INVALID_MARGIN'
  | 'INVALID_TAX_RATE'
  | 'REGULATED_MARGIN_EXCEEDED'
  | 'EMPTY_ITEMS';

export class CalcError extends Error {
  code: CalcErrorCode;

  constructor(code: CalcErrorCode, message: string) {
    super(message);
    this.name = 'CalcError';
    this.code = code;
  }
}
