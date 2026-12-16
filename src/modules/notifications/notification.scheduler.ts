import type {
  NotificationWorkerRunResult,
} from "./notification.worker.js";

const MAX_TIMER_DELAY_MS = 2_147_483_647;

export type NotificationWorkerRunner =
  () => Promise<NotificationWorkerRunResult>;

export interface NotificationSchedulerOptions {
  pollIntervalMs: number;
  runImmediately?: boolean;
}

/**
 * Menjalankan Notification Worker secara berkala.
 *
 * - Polling pertama langsung dijalankan secara default.
 * - Polling berikutnya dijadwalkan setelah proses sebelumnya selesai.
 * - Tidak menjalankan dua siklus Worker secara bersamaan.
 * - Error pada satu siklus tidak menghentikan polling berikutnya.
 * - stop() mencegah polling baru, tetapi tidak membatalkan proses
 *   Worker yang sedang berjalan.
 */
export function startNotificationScheduler(
  runWorker: NotificationWorkerRunner,
  options: NotificationSchedulerOptions,
): () => void {
  if (typeof runWorker !== "function") {
    throw new TypeError("runWorker harus berupa fungsi.");
  }

  const { pollIntervalMs, runImmediately = true } = options;

  if (
    !Number.isSafeInteger(pollIntervalMs) ||
    pollIntervalMs < 1 ||
    pollIntervalMs > MAX_TIMER_DELAY_MS
  ) {
    throw new RangeError(
      "pollIntervalMs harus berupa bilangan bulat positif yang valid.",
    );
  }

  if (typeof runImmediately !== "boolean") {
    throw new TypeError("runImmediately harus berupa boolean.");
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let running = false;

  function scheduleNextRun(): void {
    if (stopped) return;

    timer = setTimeout(() => {
      timer = null;
      void executeWorker();
    }, pollIntervalMs);
  }

  async function executeWorker(): Promise<void> {
    if (stopped || running) return;

    running = true;

    try {
      const result = await runWorker();

      console.log(
        [
          "[Notification Worker] Poll selesai:",
          `claimed=${result.claimed}`,
          `completed=${result.completed}`,
          `cancelled=${result.cancelled}`,
          `claimLost=${result.claimLost}`,
          `retryScheduled=${result.retryScheduled}`,
          `failed=${result.failed}`,
          `persistenceErrors=${result.persistenceErrors}`,
        ].join(" "),
      );

      if (result.failed > 0) {
        console.warn(
          `[Notification Worker] ${result.failed} event gagal diproses.`,
        );
      }

      if (result.persistenceErrors > 0) {
        console.error(
          `[Notification Worker] ${result.persistenceErrors} kesalahan Persistence ditemukan.`,
        );
      }
    } catch (error) {
      console.error(
        "[Notification Worker] Polling mengalami kesalahan:",
        error,
      );
    } finally {
      running = false;

      if (!stopped) {
        scheduleNextRun();
      }
    }
  }

  console.log(
    `[Notification Worker] Scheduler aktif. Interval polling: ${pollIntervalMs} ms.`,
  );

  if (runImmediately) {
    void executeWorker();
  } else {
    scheduleNextRun();
  }

  return () => {
    if (stopped) return;

    stopped = true;

    if (timer) {
      clearTimeout(timer);
      timer = null;
    }

    console.log("[Notification Worker] Scheduler dihentikan.");
  };
}
