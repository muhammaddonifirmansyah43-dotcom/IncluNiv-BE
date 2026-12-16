
import { prisma } from "../../config/prisma";
import { Prisma } from "../../generated/prisma/client";
import {
  getJakartaDayOfWeek,
  getJakartaMinutesOfDay,
} from "../../utils/dateTime";

// ======================================================
// TYPES AND ERROR HANDLING
// ======================================================

type ReplacementProcessLockInput = {
  replacementProcessId: string;
  processLockToken: string;
};

type GetEligibleMentorCandidatesInput =
  ReplacementProcessLockInput & {
    replacementLockToken: string;
    assignmentId: number;
    candidateMentorIds: number[];
    excludedMentorIds: number[];
  };

type RecordReplacementAttemptInput =
  ReplacementProcessLockInput & {
    mentorId: number;
    status: "REJECTED";
    failureReason: "CANDIDATE_INVALID";
  };

type RecordTechnicalRetryInput =
  ReplacementProcessLockInput & {
    mentorId: number;
  };

type RecordTechnicalRetryResult = {
  mentorId: number;
  technicalRetryCount: number;
  technicalRecoveryPending: boolean;
};

export type MentorCandidate = {
  mentorId: number;
  userId: number;
  fullName: string;
};

export type ReplacementErrorCode =
  | "PROCESS_NOT_FOUND"
  | "ASSIGNMENT_NOT_FOUND"
  | "PROCESS_LOCK_INVALID"
  | "ASSIGNMENT_LOCK_INVALID"
  | "ASSIGNMENT_OWNED_BY_OTHER_PROCESS"
  | "PROCESS_ALREADY_COMPLETED"
  | "CUTOFF_REACHED"
  | "CUTOFF_NOT_REACHED"
  | "TRIGGER_MISMATCH"
  | "INVALID_FINALIZATION_REASON"
  | "INVALID_UNFULFILLED_REASON_FOR_TRIGGER"
  | "CANDIDATE_INVALID"
  | "SERIALIZATION_CONFLICT"
  | "ATTEMPT_ALREADY_EXISTS"
  | "INVALID_ACTIVITY_CONFLICT_INPUT";

export class ReplacementPersistenceError extends Error {
  constructor(
    public readonly code: ReplacementErrorCode,
    message: string = code
  ) {
    super(message);
    this.name = "ReplacementPersistenceError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const MAX_TECHNICAL_RETRIES = 2;

// ======================================================
// INTERNAL HELPERS
// ======================================================

function isPrismaError(
  error: unknown,
  code: string
): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === code
  );
}

/**
 * Menjalankan transaksi Serializable.
 * P2034 diterjemahkan menjadi SERIALIZATION_CONFLICT.
 */
async function runSerializableTransaction<T>(
  callback: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  try {
    return await prisma.$transaction(callback, {
      isolationLevel:
        Prisma.TransactionIsolationLevel.Serializable,
    });
  } catch (error) {
    if (isPrismaError(error, "P2034")) {
      throw new ReplacementPersistenceError(
        "SERIALIZATION_CONFLICT"
      );
    }

    throw error;
  }
}

/**
 * Mengambil ReplacementProcess dan memvalidasi process lock.
 */
async function getLockedReplacementProcess(
  tx: Prisma.TransactionClient,
  input: ReplacementProcessLockInput
) {
  const process = await tx.replacementProcess.findUnique({
    where: {
      id: input.replacementProcessId,
    },
    select: {
      id: true,
      assignmentId: true,
      permissionId: true,
      triggerType: true,
      status: true,
      processLockToken: true,
      processLockUntil: true,
      technicalRetryMentorId: true,
      technicalRetryCount: true,
      technicalRecoveryPending: true,

      assignment: {
        select: {
          id: true,
          mentorId: true,
          startAt: true,
          endAt: true,
          status: true,
          replacementOwnerProcessId: true,
          replacementLockToken: true,
          replacementLockUntil: true,
        },
      },

      candidateSnapshot: {
        select: {
          createdAt: true,
          candidates: {
            select: {
              mentorId: true,
              position: true,
            },
            orderBy: {
              position: "asc",
            },
          },
        },
      },
    },
  });

  if (!process) {
    throw new ReplacementPersistenceError(
      "PROCESS_NOT_FOUND"
    );
  }

  if (
    ["REPLACED", "RELEASED_WITHOUT_REPLACEMENT", "SUPERSEDED"]
      .includes(process.status)
  ) {
    throw new ReplacementPersistenceError(
      "PROCESS_ALREADY_COMPLETED"
    );
  }

  const now = new Date();

  if (
    process.status !== "PROCESSING" ||
    !input.processLockToken ||
    process.processLockToken !== input.processLockToken ||
    !process.processLockUntil ||
    process.processLockUntil <= now
  ) {
    throw new ReplacementPersistenceError(
      "PROCESS_LOCK_INVALID"
    );
  }

  if (!process.assignment) {
    throw new ReplacementPersistenceError(
      "ASSIGNMENT_NOT_FOUND"
    );
  }

  return process;
}

/**
 * Memvalidasi assignment replacement lock.
 */
function validateAssignmentLock(
  process: Awaited<
    ReturnType<typeof getLockedReplacementProcess>
  >,
  replacementLockToken: string
): void {
  const assignment = process.assignment;

  if (
    assignment.replacementOwnerProcessId !== null &&
    assignment.replacementOwnerProcessId !== process.id
  ) {
    throw new ReplacementPersistenceError(
      "ASSIGNMENT_OWNED_BY_OTHER_PROCESS"
    );
  }

  if (
    assignment.replacementOwnerProcessId !== process.id ||
    !replacementLockToken ||
    assignment.replacementLockToken !== replacementLockToken ||
    !assignment.replacementLockUntil ||
    assignment.replacementLockUntil <= new Date()
  ) {
    throw new ReplacementPersistenceError(
      "ASSIGNMENT_LOCK_INVALID"
    );
  }
}

/**
 * Memeriksa kelayakan mentor berdasarkan jadwal kuliah
 * dan Assignment aktif.
 *
 * Tidak memeriksa skill dan tidak menggunakan filter active/inactive.
 */
async function checkMentorAvailability(
  tx: Prisma.TransactionClient,
  mentorId: number,
  assignment: {
    id: number;
    startAt: Date;
    endAt: Date;
  }
): Promise<
  | { eligible: true }
  | {
      eligible: false;
      reason: "SCHEDULE_CONFLICT" | "ASSIGNMENT_CONFLICT";
    }
> {
  const mentor = await tx.mentor.findUnique({
    where: {
      id: mentorId,
    },
    select: {
      id: true,
      user: {
        select: {
          classschedule: {
            select: {
              dayOfWeek: true,
              startTime: true,
              endTime: true,
            },
          },
        },
      },
    },
  });

  if (!mentor) {
    return {
      eligible: false,
      reason: "SCHEDULE_CONFLICT",
    };
  }

  const dayOfWeek = getJakartaDayOfWeek(
    assignment.startAt
  );

  const requestedStart = getJakartaMinutesOfDay(
    assignment.startAt
  );

  const requestedEnd = getJakartaMinutesOfDay(
    assignment.endAt
  );

  const classConflict =
    mentor.user.classschedule.some((schedule) => {
      if (schedule.dayOfWeek !== dayOfWeek) {
        return false;
      }

      const [startHour, startMinute] =
        schedule.startTime.split(":").map(Number);

      const [endHour, endMinute] =
        schedule.endTime.split(":").map(Number);

      const classStart = startHour * 60 + startMinute;
      const classEnd = endHour * 60 + endMinute;

      return (
        requestedStart < classEnd &&
        requestedEnd > classStart
      );
    });

  if (classConflict) {
    return {
      eligible: false,
      reason: "SCHEDULE_CONFLICT",
    };
  }

  const assignmentConflict =
    await tx.assignment.findFirst({
      where: {
        mentorId,
        id: {
          not: assignment.id,
        },
        status: {
          in: ["PENDING", "ACCEPTED", "ONGOING"],
        },
        startAt: {
          lt: assignment.endAt,
        },
        endAt: {
          gt: assignment.startAt,
        },
      },
      select: {
        id: true,
      },
    });

  if (assignmentConflict) {
    return {
      eligible: false,
      reason: "ASSIGNMENT_CONFLICT",
    };
  }

  return { eligible: true };
}

// ======================================================
// 1. SAVE INITIAL CANDIDATE SNAPSHOT
// ======================================================

export async function saveInitialCandidateSnapshot(
  input: ReplacementProcessLockInput
): Promise<number[]> {
  return runSerializableTransaction(async (tx) => {
    const process = await getLockedReplacementProcess(
      tx,
      input
    );

    if (process.candidateSnapshot) {
      return process.candidateSnapshot.candidates.map(
        (candidate) => candidate.mentorId
      );
    }

    const mentorWhere =
      process.assignment.mentorId === null
        ? {}
        : {
            id: {
              not: process.assignment.mentorId,
            },
          };

    const mentors = await tx.mentor.findMany({
      where: mentorWhere,
      select: {
        id: true,
      },
      orderBy: {
        id: "asc",
      },
    });

    // Header tetap dibuat meskipun kandidat kosong.
    await tx.replacementProcessCandidateSnapshot.create({
      data: {
        replacementProcessId: process.id,
      },
    });

    if (mentors.length > 0) {
      await tx.replacementProcessCandidate.createMany({
        data: mentors.map((mentor, position) => ({
          replacementProcessId: process.id,
          mentorId: mentor.id,
          position,
        })),
      });
    }

    return mentors.map((mentor) => mentor.id);
  });
}

// ======================================================
// 2. GET ATTEMPTED MENTOR IDS
// ======================================================

export async function getAttemptedMentorIds(
  input: ReplacementProcessLockInput
): Promise<number[]> {
  return runSerializableTransaction(async (tx) => {
    await getLockedReplacementProcess(tx, input);

    const attempts = await tx.replacementattempt.findMany({
      where: {
        replacementProcessId: input.replacementProcessId,
        status: "REJECTED",
      },
      select: {
        mentorId: true,
      },
    });

    return [
      ...new Set(
        attempts.map((attempt) => attempt.mentorId)
      ),
    ].sort((a, b) => a - b);
  });
}

// ======================================================
// 3. GET ELIGIBLE MENTOR CANDIDATES
// ======================================================

export async function getEligibleMentorCandidates(
  input: GetEligibleMentorCandidatesInput
): Promise<MentorCandidate[]> {
  if (
    !input.replacementProcessId ||
    !input.processLockToken ||
    !input.replacementLockToken ||
    !Number.isInteger(input.assignmentId) ||
    input.assignmentId <= 0 ||
    !Array.isArray(input.candidateMentorIds) ||
    !Array.isArray(input.excludedMentorIds)
  ) {
    throw new TypeError(
      "INVALID_REPLACEMENT_CANDIDATE_INPUT"
    );
  }

  return runSerializableTransaction(async (tx) => {
    const process = await getLockedReplacementProcess(
      tx,
      input
    );

    if (process.assignment.id !== input.assignmentId) {
      throw new ReplacementPersistenceError(
        "ASSIGNMENT_NOT_FOUND"
      );
    }

    validateAssignmentLock(
      process,
      input.replacementLockToken
    );

    if (!process.candidateSnapshot) {
      throw new ReplacementPersistenceError(
        "CANDIDATE_INVALID",
        "Candidate Snapshot belum tersedia"
      );
    }

    const snapshotIds = new Set(
      process.candidateSnapshot.candidates.map(
        (candidate) => candidate.mentorId
      )
    );

    const excludedIds = new Set(
      input.excludedMentorIds
    );

    if (process.assignment.mentorId !== null) {
      excludedIds.add(process.assignment.mentorId);
    }

    const allowedIds = [
      ...new Set(input.candidateMentorIds),
    ].filter(
      (mentorId) =>
        snapshotIds.has(mentorId) &&
        !excludedIds.has(mentorId)
    );

    if (allowedIds.length === 0) {
      return [];
    }

    const mentors = await tx.mentor.findMany({
      where: {
        id: {
          in: allowedIds,
        },
      },
      select: {
        id: true,
        user: {
          select: {
            id: true,
            fullName: true,
          },
        },
      },
      orderBy: {
        id: "asc",
      },
    });

    const eligibleCandidates: MentorCandidate[] = [];

    for (const mentor of mentors) {
      const availability = await checkMentorAvailability(
        tx,
        mentor.id,
        process.assignment
      );

      if (!availability.eligible) {
        continue;
      }

      eligibleCandidates.push({
        mentorId: mentor.id,
        userId: mentor.user.id,
        fullName: mentor.user.fullName,
      });
    }

    return eligibleCandidates;
  });
}

// ======================================================
// 4. RECORD REPLACEMENT ATTEMPT
// ======================================================

export async function recordReplacementAttempt(
  input: RecordReplacementAttemptInput
): Promise<void> {
  if (
    !Number.isInteger(input.mentorId) ||
    input.mentorId <= 0 ||
    input.status !== "REJECTED" ||
    input.failureReason !== "CANDIDATE_INVALID"
  ) {
    throw new TypeError(
      "INVALID_REPLACEMENT_ATTEMPT_INPUT"
    );
  }

  try {
    await runSerializableTransaction(async (tx) => {
      const process = await getLockedReplacementProcess(
        tx,
        input
      );

      const isSnapshotCandidate =
        process.candidateSnapshot?.candidates.some(
          (candidate) => candidate.mentorId === input.mentorId
        );

      if (!isSnapshotCandidate) {
        throw new ReplacementPersistenceError(
          "CANDIDATE_INVALID",
          "Mentor tidak termasuk Candidate Snapshot"
        );
      }

      if (process.assignment.mentorId === input.mentorId) {
        throw new ReplacementPersistenceError(
          "CANDIDATE_INVALID",
          "Mentor saat ini tidak boleh menjadi kandidat pengganti"
        );
      }

      const existingAttempt =
        await tx.replacementattempt.findFirst({
          where: {
            replacementProcessId: process.id,
            mentorId: input.mentorId,
          },
          select: {
            id: true,
            status: true,
          },
        });

      // Pemanggilan ulang setelah REJECTED bersifat idempotent.
      if (existingAttempt?.status === "REJECTED") {
        return;
      }

      if (existingAttempt) {
        throw new ReplacementPersistenceError(
          "ATTEMPT_ALREADY_EXISTS"
        );
      }

      await tx.replacementattempt.create({
        data: {
          assignmentId: process.assignmentId,
          permissionId: process.permissionId,
          replacementProcessId: process.id,
          mentorId: input.mentorId,
          status: "REJECTED",
          respondedAt: new Date(),
        },
      });
    });
  } catch (error) {
    // Menangani dua Worker yang mencoba membuat attempt sama.
    if (isPrismaError(error, "P2002")) {
      const existingAttempt =
        await prisma.replacementattempt.findFirst({
          where: {
            replacementProcessId: input.replacementProcessId,
            mentorId: input.mentorId,
          },
          select: {
            status: true,
          },
        });

      if (existingAttempt?.status === "REJECTED") {
        return;
      }

      throw new ReplacementPersistenceError(
        "ATTEMPT_ALREADY_EXISTS"
      );
    }

    throw error;
  }
}

// ======================================================
// 5. RECORD TECHNICAL RETRY
// ======================================================

export async function recordTechnicalRetry(
  input: RecordTechnicalRetryInput
): Promise<RecordTechnicalRetryResult> {
  if (
    !Number.isInteger(input.mentorId) ||
    input.mentorId <= 0
  ) {
    throw new TypeError(
      "INVALID_TECHNICAL_RETRY_INPUT"
    );
  }

  return runSerializableTransaction(async (tx) => {
    const process = await getLockedReplacementProcess(
      tx,
      input
    );

    if (
      process.technicalRetryMentorId !== null &&
      process.technicalRetryMentorId !== input.mentorId
    ) {
      throw new ReplacementPersistenceError(
        "CANDIDATE_INVALID",
        "Technical retry harus menggunakan mentor yang sama"
      );
    }

    if (
      process.technicalRetryCount < 0 ||
      process.technicalRetryCount > MAX_TECHNICAL_RETRIES
    ) {
      throw new Error(
        "TECHNICAL_RETRY_STATE_INVALID"
      );
    }

    if (process.technicalRecoveryPending) {
      if (
        process.technicalRetryMentorId !== input.mentorId
      ) {
        throw new ReplacementPersistenceError(
          "CANDIDATE_INVALID"
        );
      }

      return {
        mentorId: input.mentorId,
        technicalRetryCount: process.technicalRetryCount,
        technicalRecoveryPending: true,
      };
    }

    const reachedRetryLimit =
      process.technicalRetryCount >= MAX_TECHNICAL_RETRIES;

    const nextCount = reachedRetryLimit
      ? MAX_TECHNICAL_RETRIES
      : process.technicalRetryCount + 1;

    const nextRecoveryPending = reachedRetryLimit;
    const now = new Date();

    const updated = await tx.replacementProcess.updateMany({
      where: {
        id: process.id,
        status: "PROCESSING",
        processLockToken: input.processLockToken,
        processLockUntil: {
          gt: now,
        },
        technicalRetryMentorId:
          process.technicalRetryMentorId,
        technicalRetryCount: process.technicalRetryCount,
        technicalRecoveryPending:
          process.technicalRecoveryPending,
      },
      data: {
        technicalRetryMentorId: input.mentorId,
        technicalRetryCount: nextCount,
        technicalRecoveryPending: nextRecoveryPending,
      },
    });

    if (updated.count !== 1) {
      throw new ReplacementPersistenceError(
        "PROCESS_LOCK_INVALID",
        "Technical retry state berubah"
      );
    }

    return {
      mentorId: input.mentorId,
      technicalRetryCount: nextCount,
      technicalRecoveryPending: nextRecoveryPending,
    };
  });
}


// ======================================================
// ACTIVITY CONFLICT SCHEDULE CHANGE PERSISTENCE
// ======================================================

export type ActivityConflictScheduleSnapshot = {
  id: number;
  userId: number;
  semesterId: number | null;
  courseName: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  location: string | null;
};

export type GetActivityConflictAssignmentCandidatesInput = {
  mentorId: number;
  changedAt: Date;
  schedule: ActivityConflictScheduleSnapshot;
};

export type ActivityConflictAssignmentCandidate = {
  assignmentId: number;
  mentorId: number;
  startAt: Date;
  endAt: Date;
  status: "PENDING" | "ACCEPTED" | "ONGOING";
};

export type CreateActivityConflictReplacementProcessInput = {
  scheduleChangeEventId: string;
  assignmentId: number;
  mentorId: number;
  changedAt: Date;
  schedule: ActivityConflictScheduleSnapshot;
  now?: Date;
};

export type CreateActivityConflictReplacementProcessResult =
  | {
      outcome: "CREATED";
      replacementProcessId: string;
      nextRetryAt: null;
    }
  | {
      outcome: "DEFERRED";
      replacementProcessId: string;
      nextRetryAt: Date;
    }
  | {
      outcome: "ALREADY_EXISTS";
      replacementProcessId: string;
      nextRetryAt: Date | null;
    }
  | {
      outcome: "SUPERSEDED";
      replacementProcessId: string | null;
      nextRetryAt: null;
    };

const ACTIVITY_CONFLICT_ASSIGNMENT_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "ONGOING",
] as const;

function validateActivityConflictInput(
  mentorId: number,
  changedAt: Date,
  schedule: ActivityConflictScheduleSnapshot
): void {
  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

  if (
    !Number.isInteger(mentorId) ||
    mentorId <= 0 ||
    !(changedAt instanceof Date) ||
    Number.isNaN(changedAt.getTime()) ||
    !schedule ||
    !Number.isInteger(schedule.id) ||
    schedule.id <= 0 ||
    !Number.isInteger(schedule.userId) ||
    schedule.userId <= 0 ||
    !Number.isInteger(schedule.dayOfWeek) ||
    schedule.dayOfWeek < 0 ||
    schedule.dayOfWeek > 6 ||
    typeof schedule.courseName !== "string" ||
    !schedule.courseName.trim() ||
    !timePattern.test(schedule.startTime) ||
    !timePattern.test(schedule.endTime) ||
    schedule.startTime >= schedule.endTime
  ) {
    throw new ReplacementPersistenceError(
      "INVALID_ACTIVITY_CONFLICT_INPUT",
      "Data perubahan jadwal untuk Activity Conflict tidak valid"
    );
  }
}

function activityConflictScheduleMatches(
  current: ActivityConflictScheduleSnapshot,
  expected: ActivityConflictScheduleSnapshot
): boolean {
  return (
    current.id === expected.id &&
    current.userId === expected.userId &&
    current.semesterId === expected.semesterId &&
    current.courseName === expected.courseName &&
    current.dayOfWeek === expected.dayOfWeek &&
    current.startTime === expected.startTime &&
    current.endTime === expected.endTime &&
    current.location === expected.location
  );
}

function activityScheduleOverlapsAssignment(
  schedule: ActivityConflictScheduleSnapshot,
  assignment: {
    startAt: Date;
    endAt: Date;
  }
): boolean {
  if (
    getJakartaDayOfWeek(assignment.startAt) !==
    schedule.dayOfWeek
  ) {
    return false;
  }

  const assignmentStart = getJakartaMinutesOfDay(
    assignment.startAt
  );

  const assignmentEnd = getJakartaMinutesOfDay(
    assignment.endAt
  );

  const [scheduleStartHour, scheduleStartMinute] =
    schedule.startTime.split(":").map(Number);

  const [scheduleEndHour, scheduleEndMinute] =
    schedule.endTime.split(":").map(Number);

  const scheduleStart =
    scheduleStartHour * 60 + scheduleStartMinute;

  const scheduleEnd =
    scheduleEndHour * 60 + scheduleEndMinute;

  return (
    assignmentStart < scheduleEnd &&
    assignmentEnd > scheduleStart
  );
}

async function getCurrentMentorScheduleSnapshot(
  tx: Prisma.TransactionClient,
  mentorId: number,
  scheduleId: number
): Promise<ActivityConflictScheduleSnapshot | null> {
  const mentor = await tx.mentor.findUnique({
    where: { id: mentorId },
    select: { userId: true },
  });

  if (!mentor) return null;

  const schedule = await tx.classschedule.findFirst({
    where: {
      id: scheduleId,
      userId: mentor.userId,
    },
    select: {
      id: true,
      userId: true,
      semesterId: true,
      courseName: true,
      dayOfWeek: true,
      startTime: true,
      endTime: true,
      location: true,
    },
  });

  return schedule;
}

// ======================================================
// 1. GET ACTIVITY CONFLICT ASSIGNMENT CANDIDATES
// ======================================================

export async function getActivityConflictAssignmentCandidates(
  input: GetActivityConflictAssignmentCandidatesInput
): Promise<ActivityConflictAssignmentCandidate[]> {
  validateActivityConflictInput(
    input.mentorId,
    input.changedAt,
    input.schedule
  );

  const currentSchedule =
    await getCurrentMentorScheduleSnapshot(
      prisma,
      input.mentorId,
      input.schedule.id
    );

  // Event lama tidak boleh menggunakan snapshot jadwal
  // yang sudah tidak sesuai dengan database.
  if (
    !currentSchedule ||
    !activityConflictScheduleMatches(
      currentSchedule,
      input.schedule
    )
  ) {
    return [];
  }

  const assignments = await prisma.assignment.findMany({
    where: {
      mentorId: input.mentorId,
      status: {
        in: [...ACTIVITY_CONFLICT_ASSIGNMENT_STATUSES],
      },
      endAt: {
        gt: input.changedAt,
      },
    },
    select: {
      id: true,
      mentorId: true,
      startAt: true,
      endAt: true,
      status: true,
    },
    orderBy: [
      { startAt: "asc" },
      { id: "asc" },
    ],
  });

  return assignments
    .filter((assignment) =>
      activityScheduleOverlapsAssignment(
        input.schedule,
        assignment
      )
    )
    .map((assignment) => ({
      assignmentId: assignment.id,
      mentorId: assignment.mentorId!,
      startAt: assignment.startAt,
      endAt: assignment.endAt,
      status: assignment.status as
        | "PENDING"
        | "ACCEPTED"
        | "ONGOING",
    }));
}

// ======================================================
// 2. CREATE ACTIVITY CONFLICT REPLACEMENT PROCESS ONCE
// ======================================================

export async function createActivityConflictReplacementProcessOnce(
  input: CreateActivityConflictReplacementProcessInput
): Promise<CreateActivityConflictReplacementProcessResult> {
  const now = input.now ?? new Date();

  validateActivityConflictInput(
    input.mentorId,
    input.changedAt,
    input.schedule
  );

  if (
    !Number.isInteger(input.assignmentId) ||
    input.assignmentId <= 0 ||
    typeof input.scheduleChangeEventId !== "string" ||
    !input.scheduleChangeEventId.trim() ||
    input.scheduleChangeEventId.length > 80 ||
    !(now instanceof Date) ||
    Number.isNaN(now.getTime())
  ) {
    throw new ReplacementPersistenceError(
      "INVALID_ACTIVITY_CONFLICT_INPUT",
      "Identitas Assignment, event, atau waktu tidak valid"
    );
  }

  const triggerEventId =
    `ACTIVITY_CONFLICT:${input.scheduleChangeEventId}:${input.assignmentId}`;

  if (triggerEventId.length > 100) {
    throw new ReplacementPersistenceError(
      "INVALID_ACTIVITY_CONFLICT_INPUT",
      "triggerEventId melebihi batas 100 karakter"
    );
  }

  return runSerializableTransaction(async (tx) => {
    // Lock Assignment untuk menserialisasi permintaan
    // Activity Conflict pada Assignment yang sama.
    const assignments = await tx.$queryRaw<
      Array<{
        id: number;
        mentorId: number | null;
        startAt: Date | string;
        endAt: Date | string;
        status: string;
        replacementLockUntil: Date | string | null;
      }>
    >`
      SELECT
        id,
        mentorId,
        startAt,
        endAt,
        status,
        replacementLockUntil
      FROM assignment
      WHERE id = ${input.assignmentId}
      LIMIT 1
      FOR UPDATE
    `;

    if (assignments.length === 0) {
      throw new ReplacementPersistenceError(
        "ASSIGNMENT_NOT_FOUND"
      );
    }

    // Idempotensi diperiksa setelah row Assignment terkunci,
    // sehingga request bersamaan tidak membuat proses ganda.
    const existing = await tx.replacementProcess.findFirst({
      where: {
        triggerType: "ACTIVITY_CONFLICT",
        triggerEventId,
      },
      select: {
        id: true,
        status: true,
        nextRetryAt: true,
      },
    });

    if (existing) {
      if (existing.status === "SUPERSEDED") {
        return {
          outcome: "SUPERSEDED",
          replacementProcessId: existing.id,
          nextRetryAt: null,
        };
      }

      if (
        existing.status === "PENDING" &&
        existing.nextRetryAt &&
        existing.nextRetryAt > now
      ) {
        return {
          outcome: "DEFERRED",
          replacementProcessId: existing.id,
          nextRetryAt: existing.nextRetryAt,
        };
      }

      return {
        outcome: "ALREADY_EXISTS",
        replacementProcessId: existing.id,
        nextRetryAt: existing.nextRetryAt,
      };
    }

    const assignment = assignments[0];

    const startAt = new Date(assignment.startAt);
    const endAt = new Date(assignment.endAt);

    const assignmentStillRelevant =
      assignment.mentorId === input.mentorId &&
      ACTIVITY_CONFLICT_ASSIGNMENT_STATUSES.includes(
        assignment.status as
          (typeof ACTIVITY_CONFLICT_ASSIGNMENT_STATUSES)[number]
      ) &&
      endAt > input.changedAt;

    if (!assignmentStillRelevant) {
      return {
        outcome: "SUPERSEDED",
        replacementProcessId: null,
        nextRetryAt: null,
      };
    }

    // Validasi ulang snapshot terhadap jadwal terbaru.
    // UPDATE yang sudah digantikan perubahan lain dianggap usang.
    const currentSchedule =
      await getCurrentMentorScheduleSnapshot(
        tx,
        input.mentorId,
        input.schedule.id
      );

    if (
      !currentSchedule ||
      !activityConflictScheduleMatches(
        currentSchedule,
        input.schedule
      )
    ) {
      return {
        outcome: "SUPERSEDED",
        replacementProcessId: null,
        nextRetryAt: null,
      };
    }

    // Pastikan konflik masih benar-benar terjadi.
    if (
      !activityScheduleOverlapsAssignment(
        input.schedule,
        {
          startAt,
          endAt,
        }
      )
    ) {
      return {
        outcome: "SUPERSEDED",
        replacementProcessId: null,
        nextRetryAt: null,
      };
    }

    const lockUntil = assignment.replacementLockUntil
      ? new Date(assignment.replacementLockUntil)
      : null;

    const activeReplacementLock =
      lockUntil !== null &&
      !Number.isNaN(lockUntil.getTime()) &&
      lockUntil > now;

    const nextRetryAt = activeReplacementLock
      ? lockUntil
      : null;

    const process = await tx.replacementProcess.create({
      data: {
        assignmentId: input.assignmentId,
        permissionId: null,
        triggerType: "ACTIVITY_CONFLICT",
        triggerEventId,
        status: "PENDING",
        nextRetryAt,
      },
      select: {
        id: true,
        nextRetryAt: true,
      },
    });

    if (activeReplacementLock && process.nextRetryAt) {
      return {
        outcome: "DEFERRED",
        replacementProcessId: process.id,
        nextRetryAt: process.nextRetryAt,
      };
    }

    return {
      outcome: "CREATED",
      replacementProcessId: process.id,
      nextRetryAt: null,
    };
  });
}