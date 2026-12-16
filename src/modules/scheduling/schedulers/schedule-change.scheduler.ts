import type { ScheduleChangeProcessorResult } from "../workers/schedule-change.processor.js";

const MAX_TIMER_DELAY_MS = 2_147_483_647;

export type ScheduleChangeProcessorRunner =
  () => Promise<ScheduleChangeProcessorResult>;

export interface ScheduleChangeSchedulerOptions {
  pollIntervalMs: number;
  runImmediately?: boolean;
}

/**
 * Menjalankan Schedule Change Processor secara berkala tanpa polling overlap.
 */
export function startScheduleChangeScheduler(
  runProcessor: ScheduleChangeProcessorRunner,
  options: ScheduleChangeSchedulerOptions,
): () => void {
  if (typeof runProcessor !== "function") {
    throw new TypeError("runProcessor harus berupa fungsi.");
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
      void executeProcessor();
    }, pollIntervalMs);
  }

  async function executeProcessor(): Promise<void> {
    if (stopped || running) return;

    running = true;

    try {
      const result = await runProcessor();

      if (result.claimedEvents > 0 || result.failedEvents > 0) {
        console.log(
          [
            "[Schedule Change Processor] Poll selesai:",
            `claimed=${result.claimedEvents}`,
            `completed=${result.completedEvents}`,
            `deleted=${result.deletedEvents}`,
            `created=${result.created}`,
            `deferred=${result.deferred}`,
            `superseded=${result.superseded}`,
            `retried=${result.retriedEvents}`,
            `failed=${result.failedEvents}`,
          ].join(" "),
        );
      }

      if (result.failedEvents > 0) {
        console.warn(
          `[Schedule Change Processor] ${result.failedEvents} event gagal diproses.`,
        );
      }
    } catch (error) {
      console.error(
        "[Schedule Change Processor] Polling mengalami kesalahan:",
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
    `[Schedule Change Processor] Scheduler aktif. Interval polling: ${pollIntervalMs} ms.`,
  );

  if (runImmediately) {
    void executeProcessor();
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

    console.log("[Schedule Change Processor] Scheduler dihentikan.");
  };
}
