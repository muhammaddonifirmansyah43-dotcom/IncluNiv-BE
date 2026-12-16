import { getJakartaDateTimeParts } from "../../../utils/dateTime.js";
import { getNextWeeklySchedulingRun } from "./weekly-scheduling.time.js";

const RETRY_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Menghitung batas akhir hari Minggu (Senin pukul 00.00 WIB).
 */
function getSundayEnd(now: Date): Date | null {
  const parts = getJakartaDateTimeParts(now);

  if (parts.dayOfWeek !== 0) {
    return null;
  }

  return new Date(
    Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day + 1,
      -7,
      0,
      0,
      0,
    ),
  );
}

export interface WeeklyWorkerResult {
  failed: number;
}

export type WeeklyWorkerRunner = () => Promise<WeeklyWorkerResult>;

/**
 * Menjalankan Weekly Scheduling setiap Minggu pukul 15.00 WIB.
 * Jika gagal, mencoba ulang setiap 5 menit sampai hari Minggu berakhir.
 *
 * Mengembalikan fungsi untuk menghentikan scheduler.
 */
export function startWeeklySchedulingScheduler(
  runWorker: WeeklyWorkerRunner,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let running = false;

  function scheduleNextWeeklyRun(): void {
    if (stopped) return;

    const now = new Date();
    const nextRun = getNextWeeklySchedulingRun(now);
    const delay = Math.max(0, nextRun.getTime() - now.getTime());

    console.log(
      `[Weekly Scheduling] Eksekusi berikutnya: ${nextRun.toISOString()} (15.00 WIB)`,
    );

    timer = setTimeout(() => {
      void executeWorker();
    }, delay);
  }

  function scheduleRetry(): void {
    if (stopped) return;

    const now = new Date();
    const sundayEnd = getSundayEnd(now);
    const retryAt = new Date(now.getTime() + RETRY_INTERVAL_MS);

    if (!sundayEnd || retryAt.getTime() >= sundayEnd.getTime()) {
      console.error(
        "[Weekly Scheduling] Batas retry hari Minggu telah tercapai. Menunggu Minggu berikutnya.",
      );
      scheduleNextWeeklyRun();
      return;
    }

    console.warn(
      "[Weekly Scheduling] Proses gagal. Mencoba ulang dalam 5 menit.",
    );

    timer = setTimeout(() => {
      void executeWorker();
    }, RETRY_INTERVAL_MS);
  }

  async function executeWorker(): Promise<void> {
    if (stopped || running) return;

    running = true;
    let shouldRetry = false;

    try {
      const result = await runWorker();

      if (result.failed > 0) {
        shouldRetry = true;
        console.error(
          `[Weekly Scheduling] ${result.failed} occurrence gagal diproses.`,
        );
      } else {
        console.log(
          "[Weekly Scheduling] Proses mingguan selesai.",
        );
      }
    } catch (error) {
      shouldRetry = true;
      console.error(
        "[Weekly Scheduling] Terjadi kesalahan:",
        error,
      );
    } finally {
      running = false;
    }

    if (stopped) return;

    if (shouldRetry) {
      scheduleRetry();
    } else {
      scheduleNextWeeklyRun();
    }
  }

  scheduleNextWeeklyRun();

  return () => {
    stopped = true;

    if (timer) {
      clearTimeout(timer);
      timer = null;
    }

    console.log("[Weekly Scheduling] Scheduler dihentikan.");
  };
}
