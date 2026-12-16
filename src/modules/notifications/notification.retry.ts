/**
 * Notification Retry Policy
 *
 * Total maksimal percobaan: 5 kali, termasuk percobaan pertama.
 *
 * Percobaan gagal ke-1: retry setelah 1 menit.
 * Percobaan gagal ke-2: retry setelah 5 menit.
 * Percobaan gagal ke-3: retry setelah 15 menit.
 * Percobaan gagal ke-4: retry setelah 1 jam.
 * Percobaan gagal ke-5: FAILED.
 *
 * attemptCount berasal dari jumlah claim yang berhasil dilakukan
 * oleh Persistence, termasuk claim pertama.
 */

export const MAX_NOTIFICATION_ATTEMPTS = 5 as const;

export const NOTIFICATION_RETRY_DELAYS_MS = [
  60_000,
  5 * 60_000,
  15 * 60_000,
  60 * 60_000,
] as const;

export type NotificationRetryDecision =
  | {
      action: "RETRY";
      attemptCount: number;
      delayMs: number;
      nextRetryAt: Date;
    }
  | {
      action: "FAILED";
      attemptCount: number;
      delayMs: 0;
      nextRetryAt: null;
      reason: "MAX_ATTEMPTS_REACHED";
    };

/**
 * Menghitung keputusan retry berdasarkan jumlah percobaan gagal.
 *
 * @param attemptCount Jumlah percobaan yang sudah dilakukan.
 * @param failedAt Waktu ketika percobaan saat ini dinyatakan gagal.
 */
export function calculateNotificationRetry(
  attemptCount: number,
  failedAt: Date = new Date()
): NotificationRetryDecision {
  if (!Number.isInteger(attemptCount) || attemptCount < 1) {
    throw new RangeError(
      "attemptCount harus berupa bilangan bulat minimal 1."
    );
  }

  if (!(failedAt instanceof Date) || Number.isNaN(failedAt.getTime())) {
    throw new RangeError("failedAt harus berupa tanggal yang valid.");
  }

  if (attemptCount >= MAX_NOTIFICATION_ATTEMPTS) {
    return {
      action: "FAILED",
      attemptCount,
      delayMs: 0,
      nextRetryAt: null,
      reason: "MAX_ATTEMPTS_REACHED",
    };
  }

  const delayMs = NOTIFICATION_RETRY_DELAYS_MS[attemptCount - 1];

  if (delayMs === undefined) {
    throw new RangeError(
      "Tidak ditemukan interval retry untuk attemptCount tersebut."
    );
  }

  return {
    action: "RETRY",
    attemptCount,
    delayMs,
    nextRetryAt: new Date(failedAt.getTime() + delayMs),
  };
}
