import { CmsTimeoutError, type CmsClient } from '../service/cms-client.ts';

// The CMS normally answers in 1-3 seconds, so 4 seconds means it probably never will.
// Two attempts keep the longest wait near 8 seconds while a customer watches the screen,
// and cut unanswered calls from about 1 in 10 to about 1 in 100.
const TIMEOUT_MS = 4_000;
const MAX_ATTEMPTS = 2;
const MAX_BACKOFF_MS = 500;

/** Adds a timeout and one retry to every call. Retrying changes is safe: see CmsClient. */
export function withTimeoutAndRetry(cms: CmsClient): CmsClient {
  return {
    getCard: (cmsRef) => attempt('getCard', () => cms.getCard(cmsRef)),
    setStatus: (cmsRef, status) => attempt('setStatus', () => cms.setStatus(cmsRef, status)),
    setControls: (cmsRef, controls) =>
      attempt('setControls', () => cms.setControls(cmsRef, controls)),
  };
}

async function attempt<T>(operation: string, call: () => Promise<T>): Promise<T> {
  for (let attemptNumber = 1; attemptNumber <= MAX_ATTEMPTS; attemptNumber++) {
    // Random spacing stops many customers' retries from reaching a struggling CMS together.
    if (attemptNumber > 1) await sleep(Math.random() * MAX_BACKOFF_MS);
    const answer = await answerWithinTimeout(call());
    if (answer !== NO_ANSWER) return answer;
  }
  // Errors the CMS did answer with are not caught above, so they are never retried.
  throw new CmsTimeoutError(operation, MAX_ATTEMPTS);
}

const NO_ANSWER = Symbol('no answer');

// A real HTTP client should also abort the request here, to free the connection.
async function answerWithinTimeout<T>(call: Promise<T>): Promise<T | typeof NO_ANSWER> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<typeof NO_ANSWER>((resolve) => {
    timer = setTimeout(() => resolve(NO_ANSWER), TIMEOUT_MS);
  });
  try {
    return await Promise.race([call, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
