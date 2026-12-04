export interface CircuitBreakerOptions {
  failureThreshold?: number;
  resetTimeoutMs?: number;
  now?: () => number;
}

type CircuitState = 'closed' | 'open' | 'half-open';

const DEFAULT_FAILURE_THRESHOLD = 5;
const DEFAULT_RESET_TIMEOUT_MS = 30_000;

export class CircuitBreakerOpenError extends Error {
  readonly code = 'CIRCUIT_OPEN';
  readonly status = 503;

  constructor(readonly retryAfterMs: number) {
    super('Provider temporarily unavailable');
    this.name = 'CircuitBreakerOpenError';
  }
}

/** Process-local breaker for an external dependency call path. */
export class CircuitBreaker {
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly now: () => number;
  private state: CircuitState = 'closed';
  private consecutiveFailures = 0;
  private openedUntil = 0;
  private halfOpenProbeActive = false;

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = options.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD;
    this.resetTimeoutMs = options.resetTimeoutMs ?? DEFAULT_RESET_TIMEOUT_MS;
    this.now = options.now ?? Date.now;
    if (!Number.isInteger(this.failureThreshold) || this.failureThreshold < 1) {
      throw new RangeError('Circuit breaker failure threshold must be a positive integer');
    }
    if (!Number.isFinite(this.resetTimeoutMs) || this.resetTimeoutMs < 1) {
      throw new RangeError('Circuit breaker reset timeout must be positive');
    }
  }

  async execute<T>(
    operation: () => Promise<T>,
    shouldCountFailure: (error: unknown) => boolean = () => true,
  ): Promise<T> {
    const probe = this.acquirePermit();

    try {
      const result = await operation();
      if (probe) {
        this.state = 'closed';
        this.consecutiveFailures = 0;
        this.halfOpenProbeActive = false;
      } else if (this.state === 'closed') {
        this.consecutiveFailures = 0;
      }
      return result;
    } catch (error: unknown) {
      if (!shouldCountFailure(error)) {
        if (probe) this.halfOpenProbeActive = false;
        throw error;
      }

      if (probe && this.state === 'half-open') {
        this.open();
      } else if (!probe && this.state === 'closed') {
        this.consecutiveFailures += 1;
        if (this.consecutiveFailures >= this.failureThreshold) this.open();
      }
      throw error;
    }
  }

  private acquirePermit(): boolean {
    const currentTime = this.now();
    if (this.state === 'open') {
      if (currentTime < this.openedUntil) {
        throw new CircuitBreakerOpenError(this.openedUntil - currentTime);
      }
      this.state = 'half-open';
    }

    if (this.state === 'half-open') {
      if (this.halfOpenProbeActive) throw new CircuitBreakerOpenError(1);
      this.halfOpenProbeActive = true;
      return true;
    }

    return false;
  }

  private open(): void {
    this.state = 'open';
    this.openedUntil = this.now() + this.resetTimeoutMs;
    this.halfOpenProbeActive = false;
  }
}
