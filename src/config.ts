import * as z from 'zod';

// The CMS defaults match the brief. They can be changed to make a demo quicker or force failures.
const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  CMS_TIMEOUT_RATE: z.coerce.number().min(0).max(1).default(0.1),
  CMS_MAX_APPLY_SECONDS: z.coerce.number().min(0).max(60).default(60),
});

export function loadConfig(env: NodeJS.ProcessEnv) {
  const result = schema.safeParse(env);
  if (!result.success) throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  return result.data;
}
