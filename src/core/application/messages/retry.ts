export interface MessageRetryPolicy {
  /** Total de tentativas permitidas, contando a primeira. */
  maxAttempts: number;
  /** Espera após a primeira falha transitória; dobra a cada tentativa. */
  baseDelaySeconds: number;
  /** Teto da espera entre tentativas. */
  maxDelaySeconds: number;
}

function readPositiveInteger(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;

  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function messageRetryPolicy(): MessageRetryPolicy {
  return {
    maxAttempts: readPositiveInteger("MESSAGE_MAX_ATTEMPTS", 5),
    baseDelaySeconds: readPositiveInteger("MESSAGE_RETRY_BASE_SECONDS", 30),
    maxDelaySeconds: readPositiveInteger("MESSAGE_RETRY_MAX_SECONDS", 900),
  };
}

/**
 * Espera, em segundos, antes da próxima tentativa.
 * `attemptNumber` é a tentativa que acabou de falhar (1 = primeira).
 */
export function retryDelaySeconds(
  attemptNumber: number,
  policy: MessageRetryPolicy,
): number {
  if (attemptNumber < 1) return policy.baseDelaySeconds;

  const exponential = policy.baseDelaySeconds * 2 ** (attemptNumber - 1);
  return Math.min(exponential, policy.maxDelaySeconds);
}

export function nextAttemptAfter(
  attemptNumber: number,
  policy: MessageRetryPolicy,
  now: Date = new Date(),
): Date {
  return new Date(now.getTime() + retryDelaySeconds(attemptNumber, policy) * 1000);
}

/** Só erro transitório (429/5xx) e dentro do limite de tentativas é reprocessado. */
export function shouldRetry(
  transient: boolean,
  attemptNumber: number,
  policy: MessageRetryPolicy,
): boolean {
  return transient && attemptNumber < policy.maxAttempts;
}
