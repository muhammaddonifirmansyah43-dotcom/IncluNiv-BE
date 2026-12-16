
import {
  getJakartaDateTimeParts,
} from "../../../utils/dateTime.js";

import type {
  ActiveSemester,
  StudentClassSchedule,
  OccurrenceCandidate,
} from "./occurrence-generator.types.js";

/**
 * Mengubah tanggal Jakarta menjadi representasi tanggal UTC.
 * Dipakai untuk operasi kalender agar tidak bergantung
 * pada timezone komputer/server.
 */
function createUtcDate(
  year: number,
  month: number,
  day: number,
): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Membuat waktu aktual berdasarkan tanggal dan jam Jakarta.
 * WIB = UTC+7.
 */
function createJakartaDateTime(
  year: number,
  month: number,
  day: number,
  time: string,
): Date {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);

  if (!match) {
    throw new Error(`Format waktu tidak valid: ${time}`);
  }

  const hour = Number(match[1]);
  const minute = Number(match[2]);

  return new Date(
    Date.UTC(year, month - 1, day, hour - 7, minute),
  );
}

/**
 * Menghasilkan tanggal Senin pada minggu berikutnya.
 */
function getNextMonday(now: Date): Date {
  const parts = getJakartaDateTimeParts(now);

  const currentDate = createUtcDate(
    parts.year,
    parts.month,
    parts.day,
  );

  const currentDay = currentDate.getUTCDay();

  // Senin = 1, Minggu = 0.
  // Jika sekarang Senin, ambil Senin minggu depan.
  const daysUntilMonday = ((8 - currentDay) % 7) || 7;

  currentDate.setUTCDate(
    currentDate.getUTCDate() + daysUntilMonday,
  );

  return currentDate;
}

/**
 * Menghitung occurrence untuk satu minggu berikutnya
 * (Senin sampai Jumat).
 */
export function generateWeeklyOccurrenceCandidates(
  now: Date,
  semester: ActiveSemester,
  schedules: StudentClassSchedule[],
): OccurrenceCandidate[] {
  if (Number.isNaN(now.getTime())) {
    throw new Error("Waktu acuan tidak valid");
  }

  if (
    Number.isNaN(semester.startDate.getTime()) ||
    Number.isNaN(semester.endDate.getTime()) ||
    semester.startDate > semester.endDate
  ) {
    throw new Error("Periode semester tidak valid");
  }

  const nextMonday = getNextMonday(now);

  const semesterStartParts = getJakartaDateTimeParts(
    semester.startDate,
  );

  const semesterEndParts = getJakartaDateTimeParts(
    semester.endDate,
  );

  const semesterStart = createUtcDate(
    semesterStartParts.year,
    semesterStartParts.month,
    semesterStartParts.day,
  );

  const semesterEnd = createUtcDate(
    semesterEndParts.year,
    semesterEndParts.month,
    semesterEndParts.day,
  );

  // Validasi seluruh jadwal mahasiswa.
  // Senin = 1 sampai Jumat = 5.
  for (const schedule of schedules) {
    if (
      !Number.isInteger(schedule.dayOfWeek) ||
      schedule.dayOfWeek < 1 ||
      schedule.dayOfWeek > 5
    ) {
      throw new Error(
        `Hari jadwal kuliah tidak valid. ClassSchedule ID: ${schedule.id}`,
      );
    }

    const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;

    if (
      !timePattern.test(schedule.startTime) ||
      !timePattern.test(schedule.endTime)
    ) {
      throw new Error(
        `Format waktu jadwal tidak valid. ClassSchedule ID: ${schedule.id}`,
      );
    }

    const [startHour, startMinute] = schedule.startTime
      .split(":")
      .map(Number);

    const [endHour, endMinute] = schedule.endTime
      .split(":")
      .map(Number);

    const startMinutes = startHour * 60 + startMinute;
    const endMinutes = endHour * 60 + endMinute;

    if (endMinutes <= startMinutes) {
      throw new Error(
        `Rentang waktu jadwal kuliah tidak valid. ClassSchedule ID: ${schedule.id}`,
      );
    }
  }

  const candidates: OccurrenceCandidate[] = [];

  // Memproses lima hari kerja: Senin sampai Jumat.
  for (let offset = 0; offset < 5; offset++) {
    const occurrenceDate = new Date(nextMonday);

    occurrenceDate.setUTCDate(
      occurrenceDate.getUTCDate() + offset,
    );

    // Jangan membuat occurrence di luar semester aktif.
    if (
      occurrenceDate < semesterStart ||
      occurrenceDate > semesterEnd
    ) {
      continue;
    }

    const dayOfWeek = occurrenceDate.getUTCDay();

    const year = occurrenceDate.getUTCFullYear();
    const month = occurrenceDate.getUTCMonth() + 1;
    const day = occurrenceDate.getUTCDate();

    const matchingSchedules = schedules.filter(
      (schedule) => schedule.dayOfWeek === dayOfWeek,
    );

    for (const schedule of matchingSchedules) {
      const startAt = createJakartaDateTime(
        year,
        month,
        day,
        schedule.startTime,
      );

      const endAt = createJakartaDateTime(
        year,
        month,
        day,
        schedule.endTime,
      );

      candidates.push({
        classScheduleId: schedule.id,
        occurrenceDate: new Date(occurrenceDate),
        startAt,
        endAt,
      });
    }
  }

  return candidates;
}
