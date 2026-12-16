import { prisma } from "../config/prisma.js";
import { startAssignmentExpiryScheduler } from "../modules/assignments/assignment-expiry.scheduler.js";
import { startNotificationWorkerRuntime } from "../modules/notifications/notification.runtime.js";
import { startReplacementWorkerRuntime } from "../modules/replacement/replacement.runtime.js";
import { startInitialMatchingScheduler } from "../modules/scheduling/schedulers/initial-matching.scheduler.js";
import { startScheduleChangeScheduler } from "../modules/scheduling/schedulers/schedule-change.scheduler.js";
import { createInitialMatchingPersistenceAdapter } from "../modules/scheduling/workers/initial-matching.persistence.adapter.js";
import { runInitialMatchingWorker } from "../modules/scheduling/workers/initial-matching.worker.js";
import { createScheduleChangePersistenceAdapter } from "../modules/scheduling/workers/schedule-change.persistence.adapter.js";
import { runScheduleChangeProcessor } from "../modules/scheduling/workers/schedule-change.processor.js";
import { startWeeklySchedulingRuntime } from "../modules/scheduling/workers/weekly-scheduling.runtime.js";

export interface WorkerRuntimeConfig {
  initialMatchingPollIntervalMs?: number;
  replacementPollIntervalMs?: number;
  scheduleChangePollIntervalMs?: number;
  notificationPollIntervalMs?: number;
  runImmediately?: boolean;
}

export interface WorkerRuntimeHandle {
  stopAll: () => Promise<void>;
}

function parsePositiveInterval(
  envValue: string | undefined,
  fallback: number,
): number {
  if (!envValue) return fallback;

  const parsed = Number(envValue);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
}

/**
 * Composition root untuk mengaktifkan seluruh background worker & scheduler
 * dengan dependency database nyata, tanpa overlapping execution.
 */
export function startWorkerRuntime(
  config: WorkerRuntimeConfig = {},
): WorkerRuntimeHandle {
  const runImmediately = config.runImmediately ?? true;

  const initialMatchingPollIntervalMs =
    config.initialMatchingPollIntervalMs ??
    parsePositiveInterval(
      process.env.INITIAL_MATCHING_POLL_INTERVAL_MS,
      30_000,
    );

  const replacementPollIntervalMs =
    config.replacementPollIntervalMs ??
    parsePositiveInterval(
      process.env.REPLACEMENT_POLL_INTERVAL_MS,
      15_000,
    );

  const scheduleChangePollIntervalMs =
    config.scheduleChangePollIntervalMs ??
    parsePositiveInterval(
      process.env.SCHEDULE_CHANGE_POLL_INTERVAL_MS,
      15_000,
    );

  const notificationPollIntervalMs =
    config.notificationPollIntervalMs ??
    parsePositiveInterval(
      process.env.NOTIFICATION_POLL_INTERVAL_MS,
      10_000,
    );

  const initialMatchingPersistence = createInitialMatchingPersistenceAdapter();
  const scheduleChangePersistence = createScheduleChangePersistenceAdapter();

  const stopCallbacks: Array<() => void> = [];

  try {
    stopCallbacks.push(startWeeklySchedulingRuntime());
    stopCallbacks.push(
      startInitialMatchingScheduler(
        () => runInitialMatchingWorker(initialMatchingPersistence),
        {
          pollIntervalMs: initialMatchingPollIntervalMs,
          runImmediately,
        },
      ),
    );
    stopCallbacks.push(
      startReplacementWorkerRuntime({
        pollIntervalMs: replacementPollIntervalMs,
        runImmediately,
      }),
    );
    stopCallbacks.push(
      startScheduleChangeScheduler(
        () => runScheduleChangeProcessor(scheduleChangePersistence),
        {
          pollIntervalMs: scheduleChangePollIntervalMs,
          runImmediately,
        },
      ),
    );
    stopCallbacks.push(
      startNotificationWorkerRuntime({
        pollIntervalMs: notificationPollIntervalMs,
        runImmediately,
      }),
    );
    stopCallbacks.push(startAssignmentExpiryScheduler());
  } catch (error) {
    console.error(
      "[Worker Runtime] Gagal mengaktifkan worker saat startup. Menghentikan scheduler yang sudah aktif...",
      error,
    );

    for (const stop of stopCallbacks) {
      try {
        stop();
      } catch (stopError) {
        console.error(
          "[Worker Runtime] Gagal menghentikan scheduler saat rollback startup:",
          stopError,
        );
      }
    }

    throw error;
  }

  let stopped = false;

  return {
    async stopAll(): Promise<void> {
      if (stopped) return;
      stopped = true;

      for (const stop of stopCallbacks) {
        try {
          stop();
        } catch (error) {
          console.error("[Worker Runtime] Gagal menghentikan scheduler:", error);
        }
      }

      await prisma.$disconnect();
    },
  };
}
