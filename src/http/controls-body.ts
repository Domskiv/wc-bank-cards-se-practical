import * as z from 'zod';
import {
  isValidLimit,
  MAX_LIMIT_PESOS,
  MIN_LIMIT_PESOS,
  type SpendingControls,
} from '../domain/card.ts';
import { InvalidRequestError, type FieldProblem } from './errors.ts';

const toggle = z.boolean({ error: 'Must be true or false.' });
const limitMessage = `Must be a whole number of pesos from ${MIN_LIMIT_PESOS} to ${MAX_LIMIT_PESOS}.`;

// Every field is required and extras are rejected: PUT replaces all the controls, so a forgotten
// or misspelled field must not silently change (or fail to change) something.
const controlsBody = z.strictObject({
  online: toggle,
  overseas: toggle,
  atm: toggle,
  perTransactionLimit: z
    .number({ error: limitMessage })
    .refine(isValidLimit, { error: limitMessage }),
});

export function parseControls(body: unknown): SpendingControls {
  const result = controlsBody.safeParse(body);
  if (result.success) return result.data;
  throw new InvalidRequestError(result.error.issues.flatMap(toFieldProblems));
}

function toFieldProblems(issue: z.core.$ZodIssue): FieldProblem[] {
  if (issue.code === 'unrecognized_keys') {
    return issue.keys.map((field) => ({ field, message: 'This field is not supported.' }));
  }
  return [{ field: issue.path.join('.') || 'body', message: issue.message }];
}
