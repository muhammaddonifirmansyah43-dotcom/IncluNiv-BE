
import {
  generateWeeklyOccurrenceCandidates,
} from "../occurrences/occurrence-generator.service.js";

import type {
  ActiveSemester,
  StudentClassSchedule,
} from "../occurrences/occurrence-generator.types.js";

export interface CreateAssignmentWithoutMentorInput {
  studentId: number;
  classScheduleId: number;
  occurrenceDate: Date;
  startAt: Date;
  endAt: Date;
  location?: string | null;
}

export interface CreateAssignmentWithoutMentorResult {
  outcome: "CREATED" | "ALREADY_EXISTS";
  assignmentId: number;
  initialMatchingProcessId: string | null;
}

export interface WeeklySchedulingPersistence {
  getActiveSemester(): Promise<ActiveSemester | null>;

  getStudentClassSchedulesForSemester(input: {
    semesterId: number;
  }): Promise<StudentClassSchedule[]>;

  createAssignmentWithoutMentor(
    input: CreateAssignmentWithoutMentorInput,
  ): Promise<CreateAssignmentWithoutMentorResult>;
}

export interface WeeklySchedulingResult {
  status: "COMPLETED" | "NO_ACTIVE_SEMESTER";
  totalOccurrences: number;
  created: number;
  alreadyExists: number;
  failed: number;
  errors: string[];
}

/**
 * Menjalankan pembuatan Assignment untuk satu minggu berikutnya.
 *
 * Seluruh operasi database dilakukan melalui Persistence.
 * Worker tidak melakukan query Prisma secara langsung.
 */
export async function runWeeklySchedulingWorker(
  persistence: WeeklySchedulingPersistence,
  now: Date = new Date(),
): Promise<WeeklySchedulingResult> {
  const semester = await persistence.getActiveSemester();

  if (!semester) {
    return {
      status: "NO_ACTIVE_SEMESTER",
      totalOccurrences: 0,
      created: 0,
      alreadyExists: 0,
      failed: 0,
      errors: [],
    };
  }

  const schedules =
    await persistence.getStudentClassSchedulesForSemester({
      semesterId: semester.id,
    });

  const occurrences = generateWeeklyOccurrenceCandidates(
    now,
    semester,
    schedules,
  );

  const schedulesById = new Map(
    schedules.map((schedule) => [schedule.id, schedule]),
  );

  let created = 0;
  let alreadyExists = 0;
  let failed = 0;

  const errors: string[] = [];

  for (const occurrence of occurrences) {
    const schedule = schedulesById.get(
      occurrence.classScheduleId,
    );

    if (!schedule) {
      failed++;
      errors.push(
        `Jadwal sumber tidak ditemukan: ${occurrence.classScheduleId}`,
      );
      continue;
    }

    try {
      const result =
        await persistence.createAssignmentWithoutMentor({
          studentId: schedule.studentId,
          classScheduleId: occurrence.classScheduleId,
          occurrenceDate: occurrence.occurrenceDate,
          startAt: occurrence.startAt,
          endAt: occurrence.endAt,
          location: schedule.location,
        });

      if (result.outcome === "CREATED") {
        created++;
      } else {
        alreadyExists++;
      }
    } catch (error) {
      failed++;

      errors.push(
        `Gagal membuat Assignment untuk ClassSchedule ${occurrence.classScheduleId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  return {
    status: "COMPLETED",
    totalOccurrences: occurrences.length,
    created,
    alreadyExists,
    failed,
    errors,
  };
}
