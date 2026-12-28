/** Failures a customer can be told about. The HTTP layer decides the status code and wording. */
export type CardErrorCode =
  | 'CARD_NOT_FOUND'
  | 'CARD_UNAVAILABLE'
  | 'CARD_BLOCKED'
  /** The controls are no longer what the customer was looking at, so nothing was sent. */
  | 'CONTROLS_CHANGED'
  /** The current controls could not be read, so nothing was sent. */
  | 'CHANGE_NOT_SENT'
  /** The CMS gave no usable answer, so the change may or may not have happened. */
  | 'CHANGE_UNCONFIRMED';

export class CardError extends Error {
  readonly code: CardErrorCode;

  constructor(code: CardErrorCode, cause?: unknown) {
    super(code, { cause });
    this.name = 'CardError';
    this.code = code;
  }
}
