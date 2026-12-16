import type { InitialMatchingWorkerResult } from "../workers/initial-matching.worker.js";

const MAX_TIMER_DELAY_MS = 2_147_483_647;

export type InitialMatchingWorkerRunner =
  () => Promise<InitialMatchingWorkerResult>;

export interface InitialMatchingSchedulerOptions {
  pollIntervalMs: number;
  runImmediately?: boolean;
}

/**
 * Menjalankan Initial Matching Worker secara berkala tanpa polling overlap.
 */
export function startInitialMatchingScheduler(
  runWorker: InitialMatchingWorkerRunner,
  options: InitialMatchingSchedulerOptions,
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

      if (result.claimed > 0 || result.failed > 0) {
        console.log(
          [
            "[Initial Matching Worker] Poll selesai:",
            `due=${result.totalDue}`,
            `claimed=${result.claimed}`,
            `assigned=${result.assigned}`,
            `alreadyAssigned=${result.alreadyAssigned}`,
            `retry=${result.retryScheduled}`,
            `unfulfilled=${result.unfulfilled}`,
            `skipped=${result.skipped}`,
            `failed=${result.failed}`,
          ].join(" "),
        );
      }

      if (result.failed > 0) {
        console.warn(
          `[Initial Matching Worker] ${result.failed} proses gagal diproses.`,
        );
      }
    } catch (error) {
      console.error(
        "[Initial Matching Worker] Polling mengalami kesalahan:",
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
    `[Initial Matching Worker] Scheduler aktif. Interval polling: ${pollIntervalMs} ms.`,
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

    console.log("[Initial Matching Worker] Scheduler dihentikan.");
  };
}
