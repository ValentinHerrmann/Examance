/**
 * Worker Pool Manager with back-pressure queuing and dynamic memory downgrade support.
 */

import { detectHardware, PipelineMonitor } from '#lib/hardware/detect';

export interface WorkerTask<TReq, TRes> {
  request: TReq;
  resolve: (res: TRes) => void;
  reject: (err: Error) => void;
}

export class WorkerPool<TReq, TRes> {
  private workers: Worker[] = [];
  private readonly busyWorkers: Set<Worker> = new Set();
  /** Removed by a downgrade while busy; terminated once their task settles. */
  private readonly retiring: Set<Worker> = new Set();
  private queue: WorkerTask<TReq, TRes>[] = [];
  /** Tasks posted to a worker, so `terminate()` can settle them. */
  private readonly inFlight = new Map<Worker, WorkerTask<TReq, TRes>>();
  private poolSize: number;
  private terminated = false;
  private readonly onDowngrade = () => this.downgradePoolSize(1);

  constructor(
    private readonly workerFactory: () => Worker,
    private readonly monitor?: PipelineMonitor
  ) {
    const hw = detectHardware();
    this.poolSize = hw.recommendedMode === 'constrained' ? 1 : Math.min(hw.logicalCores, 8);

    this.monitor?.on('downgrade', this.onDowngrade);

    this.initPool();
  }

  private initPool() {
    for (let i = 0; i < this.poolSize; i++) {
      const worker = this.workerFactory();
      this.workers.push(worker);
    }
  }

  public downgradePoolSize(newSize: number) {
    if (this.poolSize <= newSize) return;
    console.warn(`[WorkerPool] Reducing pool size from ${this.poolSize} to ${newSize}`);
    const toRemove = this.workers.splice(newSize);
    for (const w of toRemove) {
      if (this.busyWorkers.has(w)) this.retiring.add(w);
      else w.terminate();
    }
    this.poolSize = newSize;
  }

  public dispatch(request: TReq): Promise<TRes> {
    return new Promise((resolve, reject) => {
      if (this.terminated) {
        reject(new Error('Worker pool terminated'));
        return;
      }
      this.queue.push({ request, resolve, reject });
      this.processNext();
    });
  }

  private processNext() {
    if (this.queue.length === 0) return;

    const availableWorker = this.workers.find((w) => !this.busyWorkers.has(w));
    if (!availableWorker) return;

    const task = this.queue.shift()!;
    this.busyWorkers.add(availableWorker);
    this.inFlight.set(availableWorker, task);

    const handleMessage = (evt: MessageEvent) => {
      cleanup();
      this.release(availableWorker);
      if (evt.data?.type === 'ERROR') {
        task.reject(new Error(evt.data.message || 'Worker error'));
      } else {
        task.resolve(evt.data);
      }
      this.monitor?.checkMemoryHealth();
      this.processNext();
    };

    // A reply that cannot be deserialised (`messageerror`) fails the task like a crash, instead of leaving it pending.
    const handleError = (err: Event) => {
      cleanup();
      this.release(availableWorker);
      // Replies are matched by order: a crashed worker could still answer late and hand this task's result to the next one, so it never gets another task.
      this.replace(availableWorker);
      task.reject(new Error((err as ErrorEvent).message || 'Worker crash error'));
      this.processNext();
    };

    const cleanup = () => {
      this.inFlight.delete(availableWorker);
      availableWorker.removeEventListener('message', handleMessage);
      availableWorker.removeEventListener('error', handleError);
      availableWorker.removeEventListener('messageerror', handleError);
    };

    availableWorker.addEventListener('message', handleMessage);
    availableWorker.addEventListener('error', handleError);
    availableWorker.addEventListener('messageerror', handleError);

    availableWorker.postMessage(task.request);
  }

  private release(worker: Worker) {
    this.busyWorkers.delete(worker);
    if (this.retiring.delete(worker)) worker.terminate();
  }

  private replace(worker: Worker) {
    const idx = this.workers.indexOf(worker);
    worker.terminate();
    if (idx >= 0) this.workers[idx] = this.workerFactory();
  }

  /** Stops every worker and rejects every queued and in-flight task, so a caller awaiting one (a scan upload) never hangs. */
  public terminate() {
    this.terminated = true;
    this.monitor?.off('downgrade', this.onDowngrade);
    for (const w of this.workers) {
      w.terminate();
    }
    for (const w of this.retiring) w.terminate();
    const pending = [...this.inFlight.values(), ...this.queue];
    this.workers = [];
    this.busyWorkers.clear();
    this.retiring.clear();
    this.inFlight.clear();
    this.queue = [];
    for (const task of pending) task.reject(new Error('Worker pool terminated'));
  }
}
