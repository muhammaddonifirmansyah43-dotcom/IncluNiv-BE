export const REPLACEMENT_SEARCH_CUTOFF_MINUTES = 15;

const MILLISECONDS_PER_MINUTE = 60 * 1000;

/**
 * Menghitung batas akhir pencarian pengganti.
 * Deadline = startAt dikurangi 15 menit.
 */
export function getReplacementSearchDeadline(
  startAt: Date
): Date {
  if (Number.isNaN(startAt.getTime())) {
    throw new Error("Waktu mulai assignment tidak valid");
  }

  return new Date(
    startAt.getTime() -
      REPLACEMENT_SEARCH_CUTOFF_MINUTES * MILLISECONDS_PER_MINUTE
  );
}

/**
 * Mengembalikan true ketika waktu sekarang sudah mencapai
 * atau melewati batas akhir pencarian pengganti.
 */
export function hasReplacementSearchDeadlinePassed(
  startAt: Date,
  now: Date = new Date()
): boolean {
  if (Number.isNaN(now.getTime())) {
    throw new Error("Waktu pemeriksaan tidak valid");
  }

  const deadline = getReplacementSearchDeadline(startAt);

  return now.getTime() >= deadline.getTime();
}
