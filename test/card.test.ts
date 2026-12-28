import { describe, expect, it } from 'vitest';
import { isValidLimit, MAX_LIMIT_PESOS, MIN_LIMIT_PESOS } from '../src/domain/card.ts';

describe('per-transaction limit', () => {
  it.each([MIN_LIMIT_PESOS, 5_000, MAX_LIMIT_PESOS])('accepts %d pesos', (pesos) => {
    expect(isValidLimit(pesos)).toBe(true);
  });

  it.each([0, -1, 100.5, MAX_LIMIT_PESOS + 1, Number.NaN, Infinity])('rejects %d', (pesos) => {
    expect(isValidLimit(pesos)).toBe(false);
  });
});
