/** Failures a customer can be told about. The HTTP layer decides the status code and wording. */
export type CardErrorCode = 'CARD_NOT_FOUND' | 'CARD_UNAVAILABLE';

export class CardError extends Error {
  readonly code: CardErrorCode;

  constructor(code: CardErrorCode, cause?: unknown) {
    super(code, { cause });
    this.name = 'CardError';
    this.code = code;
  }
}
