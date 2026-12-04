export interface WorkerManagerLifecycle {
  start(): Promise<void>;
  close(): Promise<void>;
}

export class LazyWorkerManager {
  private managerPromise?: Promise<WorkerManagerLifecycle>;

  constructor(private readonly createManager: () => Promise<WorkerManagerLifecycle>) {}

  async start(): Promise<void> {
    const manager = await this.getManager();
    await manager.start();
  }

  async close(): Promise<void> {
    if (!this.managerPromise) return;
    const manager = await this.managerPromise;
    await manager.close();
  }

  private getManager(): Promise<WorkerManagerLifecycle> {
    this.managerPromise ??= this.createManager();
    return this.managerPromise;
  }
}
