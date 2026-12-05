export interface DeadlineScheduler<TimerHandle = unknown> {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

export class ResearchRunTimeoutError extends Error {
  readonly code = 'research_run_timeout';

  constructor() {
    super('Research run timed out');
    this.name = 'ResearchRunTimeoutError';
  }
}

export class RunDeadline<TimerHandle = unknown> {
  constructor(
    private readonly deadlineAt: number,
    private readonly scheduler: DeadlineScheduler<TimerHandle>,
  ) {}

  remainingMs(): number {
    return Math.max(0, this.deadlineAt - this.scheduler.now());
  }

  expired(): boolean {
    return this.remainingMs() === 0;
  }

  race<T>(operation: Promise<T>): Promise<T> {
    const remainingMs = this.remainingMs();
    if (remainingMs === 0) {
      // The race observes operation rejections even though the timeout wins immediately.
      return Promise.race([Promise.reject(new ResearchRunTimeoutError()), operation]);
    }

    return new Promise<T>((resolve, reject) => {
      let settled = false;
      let clearTimer: (() => void) | undefined;
      const rejectTimeout = () => reject(new ResearchRunTimeoutError());

      const finish = (complete: () => void) => {
        if (settled) return;

        const settle = this.expired() ? rejectTimeout : complete;
        settled = true;
        clearTimer?.();
        settle();
      };

      const scheduleTimer = (delayMs: number) => {
        const handle = this.scheduler.setTimeout(() => {
          const remaining = this.remainingMs();
          if (remaining === 0) {
            finish(rejectTimeout);
            return;
          }

          clearTimer?.();
          scheduleTimer(remaining);
        }, Math.ceil(delayMs));
        clearTimer = () => this.scheduler.clearTimeout(handle);
      };

      // Check the deadline in the first reaction to either operation outcome.
      void operation.then(
        (value) => finish(() => resolve(value)),
        (error: unknown) => finish(() => reject(error)),
      );
      scheduleTimer(remainingMs);
    });
  }
}
