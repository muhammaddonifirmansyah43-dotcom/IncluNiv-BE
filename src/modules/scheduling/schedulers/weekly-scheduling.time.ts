import { getJakartaDateTimeParts } from "../../../utils/dateTime.js";

/**
 * Menghitung waktu eksekusi Weekly Scheduling berikutnya.
 * Target: setiap hari Minggu pukul 15.00 WIB.
 */
export function getNextWeeklySchedulingRun(
  now: Date = new Date(),
): Date {
  const parts = getJakartaDateTimeParts(now);

  const daysUntilSunday = (7 - parts.dayOfWeek) % 7;

  // Pukul 15.00 WIB = pukul 08.00 UTC.
  let nextRun = new Date(
    Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day + daysUntilSunday,
      8,
      0,
      0,
      0,
    ),
  );

  // Jika jadwal hari ini sudah lewat atau tepat pada waktunya,
  // pindahkan ke hari Minggu berikutnya.
  if (nextRun.getTime() <= now.getTime()) {
    nextRun = new Date(
      nextRun.getTime() + 7 * 24 * 60 * 60 * 1000,
    );
  }

  return nextRun;
}
