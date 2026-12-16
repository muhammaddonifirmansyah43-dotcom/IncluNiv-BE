import {
  startNotificationScheduler,
  type NotificationSchedulerOptions,
  type NotificationWorkerRunner,
} from "./notification.scheduler.js";
import {
  runNotificationWorker,
  type NotificationWorkerOptions,
  type NotificationWorkerPersistence,
} from "./notification.worker.js";
import {
  claimOutboxEvents,
  completeOutboxEvent,
  failOutboxEvent,
} from "./outbox.persistence.js";

export const DEFAULT_NOTIFICATION_WORKER_LIMIT = 20;
export const DEFAULT_NOTIFICATION_LOCK_DURATION_MS = 60_000;

/**
 * Membangun implementasi NotificationWorkerPersistence konkret
 * yang terhubung ke Outbox Persistence.
 */
export function createNotificationWorkerPersistence(): NotificationWorkerPersistence {
  return {
    claimOutboxEvents,
    completeOutboxEvent,
    failOutboxEvent,
  };
}

/**
 * Membuat runner Notification Worker dengan dependency database nyata.
 */
export function createNotificationWorkerRunner(
  options: Partial<NotificationWorkerOptions> = {},
): NotificationWorkerRunner {
  const persistence = createNotificationWorkerPersistence();
  const limit = options.limit ?? DEFAULT_NOTIFICATION_WORKER_LIMIT;
  const lockDurationMs =
    options.lockDurationMs ?? DEFAULT_NOTIFICATION_LOCK_DURATION_MS;

  return () =>
    runNotificationWorker(persistence, {
      limit,
      lockDurationMs,
      ...(options.now ? { now: options.now } : {}),
    });
}

export interface NotificationRuntimeOptions
  extends NotificationSchedulerOptions {
  workerOptions?: Partial<NotificationWorkerOptions>;
}

/**
 * Mengaktifkan Notification Worker Scheduler dengan dependency nyata.
 */
export function startNotificationWorkerRuntime(
  options: NotificationRuntimeOptions,
): () => void {
  const runner = createNotificationWorkerRunner(options.workerOptions);

  return startNotificationScheduler(runner, {
    pollIntervalMs: options.pollIntervalMs,
    runImmediately: options.runImmediately,
  });
}
