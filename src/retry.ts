import pRetry from "p-retry";

export async function withRetry<T>(
  fn: () => Promise<T>,
  onFailedAttempt?: (attempt: number, retriesLeft: number) => void
): Promise<T> {
  return pRetry(fn, {
    retries: 3,
    factor: 2,
    minTimeout: 1000,
    onFailedAttempt: (err) => {
      console.warn(`Attempt ${err.attemptNumber} failed. Retries left: ${err.retriesLeft}`);
      onFailedAttempt?.(err.attemptNumber, err.retriesLeft);
    },
  });
}
