/** BLOCKED is set by the bank (for example, suspected fraud). A customer can only choose the other two. */
export type CardStatus = 'ACTIVE' | 'LOCKED' | 'BLOCKED';
export type CustomerCardStatus = Exclude<CardStatus, 'BLOCKED'>;

export interface SpendingControls {
  online: boolean;
  overseas: boolean;
  atm: boolean;
  /** Whole Philippine pesos. */
  perTransactionLimit: number;
}

/** Whether a change is already in force for card transactions. */
export type ChangeState = 'PENDING' | 'APPLIED';

export interface CardSnapshot {
  /** What the bank enforces right now, not what was last requested. */
  status: CardStatus;
  controls: SpendingControls;
  pending: { status?: CustomerCardStatus; controls?: SpendingControls };
}

// Whole pesos remove any doubt about pesos versus centavos, and any rounding.
// The maximum is an assumption until the Product Owner confirms the real one.
export const MIN_LIMIT_PESOS = 1;
export const MAX_LIMIT_PESOS = 500_000;

export function isValidLimit(pesos: number): boolean {
  return Number.isInteger(pesos) && pesos >= MIN_LIMIT_PESOS && pesos <= MAX_LIMIT_PESOS;
}
