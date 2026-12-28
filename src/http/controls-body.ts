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

const toggles = { online: toggle, overseas: toggle, atm: toggle };

// Every field is required and extras are rejected: PUT replaces all the controls, so a forgotten
// or misspelled field must not silently change (or fail to change) something.
const controlsBody = z.strictObject({
  ...toggles,
  perTransactionLimit: z
    .number({ error: limitMessage })
    .refine(isValidLimit, { error: limitMessage }),
  // Only compared with the CMS, so a limit the bank set outside our own range is allowed here.
  basedOn: z.strictObject(
    { ...toggles, perTransactionLimit: z.number({ error: 'Must be a number.' }) },
    { error: 'Must be the four controls this change is based on.' },
  ),
});

export interface ControlsChange {
  controls: SpendingControls;
  basedOn: SpendingControls;
}

export function parseControls(body: unknown): ControlsChange {
  const result = controlsBody.safeParse(body);
  if (!result.success) throw new InvalidRequestError(result.error.issues.flatMap(toFieldProblems));
  const { basedOn, ...controls } = result.data;
  return { controls, basedOn };
}

function toFieldProblems(issue: z.core.$ZodIssue): FieldProblem[] {
  if (issue.code === 'unrecognized_keys') {
    return issue.keys.map((field) => ({ field, message: 'This field is not supported.' }));
  }
  return [{ field: issue.path.join('.') || 'body', message: issue.message }];
}
