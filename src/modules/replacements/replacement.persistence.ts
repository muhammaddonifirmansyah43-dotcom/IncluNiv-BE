
import { randomUUID } from "node:crypto";
import { prisma } from "../../config/prisma";
import { Prisma } from "../../generated/prisma/client";
import {
  getJakartaDayOfWeek,
  getJakartaMinutesOfDay,
} from "../../utils/dateTime";
import { createOutboxEventOnce } from "../notifications/outbox.persistence";
import {
  getReplacementSearchDeadline,
  hasReplacementSearchDeadlinePassed,
} from "../replacement/replacement-deadline.service";
import type {
  ReleaseAssignmentWithoutReplacementInput,
  RevalidateReplacementContextInput,
  RevalidateTechnicalRecoveryCandidateInput,
  RevalidateTechnicalRecoveryCandidateResult,
  ScheduleReplacementRetryInput,
  ScheduleReplacementRetryResult,
  TransferAssignmentMentorInput,
  TransferAssignmentMentorResult,
} from "../replacement/replacement.ports";
import type {
  ReplacementErrorCode as PortReplacementErrorCode,
  RevalidateReplacementContextResult,
} from "../replacement/replacement.types";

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

export type ReplacementErrorCode = PortReplacementErrorCode;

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

function assertValidProcessLockInput(
  input: ReplacementProcessLockInput
): void {
  if (
    !input ||
    typeof input.replacementProcessId !== "string" ||
    !input.replacementProcessId.trim() ||
    typeof input.processLockToken !== "string" ||
    !input.processLockToken.trim()
  ) {
    throw new ReplacementPersistenceError(
      "INVALID_REPLACEMENT_PROCESS_LOCK_INPUT",
      "Identitas proses replacement atau processLockToken tidak valid"
    );
  }
}

/**
 * Mengambil ReplacementProcess dan memvalidasi process lock.
 * Mengunci Assignment terlebih dahulu lalu ReplacementProcess
 * agar urutan lock konsisten dengan transaksi lainnya.
 */
async function getLockedReplacementProcess(
  tx: Prisma.TransactionClient,
  input: ReplacementProcessLockInput,
  now: Date = new Date()
) {
  assertValidProcessLockInput(input);

  const processMeta = await tx.replacementProcess.findUnique({
    where: {
      id: input.replacementProcessId,
    },
    select: {
      assignmentId: true,
    },
  });

  if (!processMeta) {
    throw new ReplacementPersistenceError(
      "PROCESS_NOT_FOUND"
    );
  }

  await tx.$queryRaw<Array<{ id: number }>>`
    SELECT id
    FROM Assignment
    WHERE id = ${processMeta.assignmentId}
    LIMIT 1
    FOR UPDATE
  `;

  await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM ReplacementProcess
    WHERE id = ${input.replacementProcessId}
    LIMIT 1
    FOR UPDATE
  `;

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
          student: {
            select: {
              id: true,
              userId: true,
              user: {
                select: {
                  fullName: true,
                },
              },
            },
          },
          mentor: {
            select: {
              id: true,
              userId: true,
              user: {
                select: {
                  fullName: true,
                },
              },
            },
          },
        },
      },

      permission: {
        select: {
          id: true,
          status: true,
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

  if (
    process.status !== "PROCESSING" ||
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
  replacementLockToken: string,
  now: Date = new Date()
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
    assignment.replacementLockUntil <= now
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

  const permissionConflict = await tx.permission.findFirst({
    where: {
      mentorId,
      assignmentId: {
        not: null,
      },
      status: {
        in: ["PENDING", "REPLACEMENT_PENDING"],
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

  if (permissionConflict) {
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
    typeof input.replacementProcessId !== "string" ||
    !input.replacementProcessId.trim() ||
    typeof input.processLockToken !== "string" ||
    !input.processLockToken.trim() ||
    typeof input.replacementLockToken !== "string" ||
    !input.replacementLockToken.trim() ||
    !Number.isInteger(input.assignmentId) ||
    input.assignmentId <= 0 ||
    !Array.isArray(input.candidateMentorIds) ||
    !Array.isArray(input.excludedMentorIds)
  ) {
    throw new ReplacementPersistenceError(
      "INVALID_REPLACEMENT_CANDIDATE_INPUT",
      "Input pencarian kandidat replacement tidak valid"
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
        "REPLACEMENT_CANDIDATE_SNAPSHOT_NOT_FOUND",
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
  assertValidProcessLockInput(input);

  if (
    !Number.isInteger(input.mentorId) ||
    input.mentorId <= 0 ||
    input.status !== "REJECTED" ||
    input.failureReason !== "CANDIDATE_INVALID"
  ) {
    throw new ReplacementPersistenceError(
      "INVALID_REPLACEMENT_ATTEMPT_INPUT",
      "Input pencatatan attempt replacement tidak valid"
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
  assertValidProcessLockInput(input);

  if (
    !Number.isInteger(input.mentorId) ||
    input.mentorId <= 0
  ) {
    throw new ReplacementPersistenceError(
      "INVALID_TECHNICAL_RETRY_INPUT",
      "Input pencatatan technical retry tidak valid"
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
      throw new ReplacementPersistenceError(
        "TECHNICAL_RETRY_STATE_INVALID",
        "State technical retry tidak valid"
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
    schedule.dayOfWeek < 1 ||
    schedule.dayOfWeek > 5 ||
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
      FROM Assignment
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

// ======================================================
// SHARED HELPERS FOR PORT & WORKER PERSISTENCE
// ======================================================

const ACTIVE_REPLACEMENT_ASSIGNMENT_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "ONGOING",
] as const;

const TERMINAL_REPLACEMENT_PROCESS_STATUSES = [
  "REPLACED",
  "RELEASED_WITHOUT_REPLACEMENT",
  "SUPERSEDED",
] as const;

const RETRY_INTERVAL_BY_REASON_MS: Record<
  "NO_ELIGIBLE_MENTOR" | "CANDIDATES_EXHAUSTED" | "SERIALIZATION_RETRY" | "SERIALIZATION_RETRY_EXHAUSTED",
  number
> = {
  NO_ELIGIBLE_MENTOR: 5 * 60 * 1000,
  CANDIDATES_EXHAUSTED: 5 * 60 * 1000,
  SERIALIZATION_RETRY: 60 * 1000,
  SERIALIZATION_RETRY_EXHAUSTED: 60 * 1000,
};

async function getFirstAdminUserId(
  tx: Prisma.TransactionClient
): Promise<number> {
  const admin = await tx.user.findFirst({
    where: {
      role: "ADMIN",
    },
    orderBy: {
      id: "asc",
    },
    select: {
      id: true,
    },
  });

  if (!admin) {
    throw new Error(
      "Tidak ditemukan akun ADMIN untuk menerima notifikasi replacement"
    );
  }

  return admin.id;
}

async function cancelPendingUpcomingOutboxForAssignment(
  tx: Prisma.TransactionClient,
  assignmentId: number,
  excludeEventId: string | null,
  now: Date
): Promise<void> {
  if (excludeEventId) {
    await tx.$executeRaw`
      UPDATE OutboxEvent
      SET
        status = 'CANCELLED',
        claimToken = NULL,
        claimUntil = NULL,
        nextRetryAt = NULL,
        updatedAt = ${now}
      WHERE
        eventType = 'ASSIGNMENT_UPCOMING'
        AND status IN ('PENDING', 'RETRY_WAIT')
        AND eventId <> ${excludeEventId}
        AND CAST(JSON_UNQUOTE(JSON_EXTRACT(payload, '$.assignmentId')) AS UNSIGNED) = ${assignmentId}
    `;
    return;
  }

  await tx.$executeRaw`
    UPDATE OutboxEvent
    SET
      status = 'CANCELLED',
      claimToken = NULL,
      claimUntil = NULL,
      nextRetryAt = NULL,
      updatedAt = ${now}
    WHERE
      eventType = 'ASSIGNMENT_UPCOMING'
      AND status IN ('PENDING', 'RETRY_WAIT')
      AND CAST(JSON_UNQUOTE(JSON_EXTRACT(payload, '$.assignmentId')) AS UNSIGNED) = ${assignmentId}
  `;
}

async function markProcessSuperseded(
  tx: Prisma.TransactionClient,
  processId: string,
  assignmentId: number,
  now: Date
): Promise<void> {
  await tx.replacementProcess.update({
    where: {
      id: processId,
    },
    data: {
      status: "SUPERSEDED",
      completedAt: now,
      nextRetryAt: null,
      processLockToken: null,
      processLockUntil: null,
      technicalRetryMentorId: null,
      technicalRetryCount: 0,
      technicalRecoveryPending: false,
    },
  });

  await tx.assignment.updateMany({
    where: {
      id: assignmentId,
      replacementOwnerProcessId: processId,
    },
    data: {
      replacementOwnerProcessId: null,
      replacementLockToken: null,
      replacementLockUntil: null,
    },
  });
}

function isAssignmentEligibleForReplacement(process: {
  triggerType: "PERMISSION" | "ACTIVITY_CONFLICT";
  permissionId: number | null;
  permission: { id: number; status: string } | null;
  assignment: {
    status: string;
    mentorId: number | null;
    mentor: { id: number } | null;
  };
}): boolean {
  if (
    process.assignment.mentorId === null ||
    process.assignment.mentor === null ||
    !ACTIVE_REPLACEMENT_ASSIGNMENT_STATUSES.includes(
      process.assignment.status as (typeof ACTIVE_REPLACEMENT_ASSIGNMENT_STATUSES)[number]
    )
  ) {
    return false;
  }

  if (process.triggerType === "PERMISSION") {
    return (
      process.permissionId !== null &&
      process.permission !== null &&
      ["PENDING", "REPLACEMENT_PENDING"].includes(process.permission.status)
    );
  }

  return true;
}

// ======================================================
// 6. REVALIDATE REPLACEMENT CONTEXT
// ======================================================

export async function revalidateReplacementContext(
  input: RevalidateReplacementContextInput,
  now: Date = new Date()
): Promise<RevalidateReplacementContextResult> {
  assertValidProcessLockInput(input);

  return runSerializableTransaction(async (tx) => {
    const processMeta = await tx.replacementProcess.findUnique({
      where: {
        id: input.replacementProcessId,
      },
      select: {
        assignmentId: true,
      },
    });

    if (!processMeta) {
      throw new ReplacementPersistenceError("PROCESS_NOT_FOUND");
    }

    await tx.$queryRaw<Array<{ id: number }>>`
      SELECT id
      FROM Assignment
      WHERE id = ${processMeta.assignmentId}
      LIMIT 1
      FOR UPDATE
    `;

    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM ReplacementProcess
      WHERE id = ${input.replacementProcessId}
      LIMIT 1
      FOR UPDATE
    `;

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
        permission: {
          select: {
            id: true,
            status: true,
          },
        },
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
            student: {
              select: {
                id: true,
                userId: true,
                user: {
                  select: {
                    fullName: true,
                  },
                },
              },
            },
            mentor: {
              select: {
                id: true,
                userId: true,
                user: {
                  select: {
                    fullName: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!process) {
      throw new ReplacementPersistenceError("PROCESS_NOT_FOUND");
    }

    if (process.status === "SUPERSEDED") {
      return {
        status: "SUPERSEDED",
        assignmentId: process.assignmentId,
      };
    }

    if (
      process.status !== "PROCESSING" ||
      process.processLockToken !== input.processLockToken ||
      !process.processLockUntil ||
      process.processLockUntil <= now
    ) {
      return { status: "LOCK_LOST" };
    }

    if (!process.assignment) {
      throw new ReplacementPersistenceError("ASSIGNMENT_NOT_FOUND");
    }

    const assignment = process.assignment;

    if (
      assignment.replacementOwnerProcessId !== process.id ||
      !assignment.replacementLockToken ||
      !assignment.replacementLockUntil ||
      assignment.replacementLockUntil <= now
    ) {
      return { status: "LOCK_LOST" };
    }

    if (!isAssignmentEligibleForReplacement(process)) {
      await markProcessSuperseded(tx, process.id, assignment.id, now);
      return {
        status: "SUPERSEDED",
        assignmentId: assignment.id,
      };
    }

    const currentMentor = assignment.mentor!;

    return {
      status: "READY",
      context: {
        assignmentId: assignment.id,
        status: assignment.status,
        startAt: assignment.startAt,
        endAt: assignment.endAt,
        student: {
          studentId: assignment.student.id,
          userId: assignment.student.userId,
          fullName: assignment.student.user.fullName,
        },
        currentMentor: {
          mentorId: currentMentor.id,
          userId: currentMentor.userId,
          fullName: currentMentor.user.fullName,
        },
        triggerType: process.triggerType,
        permissionId: process.permissionId,
        replacementLockToken: assignment.replacementLockToken,
        technicalRetryMentorId: process.technicalRetryMentorId,
      },
    };
  });
}

// ======================================================
// 7. REVALIDATE TECHNICAL RECOVERY CANDIDATE
// ======================================================

export async function revalidateTechnicalRecoveryCandidate(
  input: RevalidateTechnicalRecoveryCandidateInput,
  now: Date = new Date()
): Promise<RevalidateTechnicalRecoveryCandidateResult> {
  assertValidProcessLockInput(input);

  if (
    typeof input.replacementLockToken !== "string" ||
    !input.replacementLockToken.trim() ||
    !Number.isInteger(input.assignmentId) ||
    input.assignmentId <= 0 ||
    !Number.isInteger(input.mentorId) ||
    input.mentorId <= 0
  ) {
    throw new ReplacementPersistenceError(
      "INVALID_TECHNICAL_RETRY_INPUT",
      "Input revalidasi kandidat technical recovery tidak valid"
    );
  }

  return runSerializableTransaction(async (tx) => {
    const process = await getLockedReplacementProcess(tx, input, now);

    if (process.assignment.id !== input.assignmentId) {
      throw new ReplacementPersistenceError("ASSIGNMENT_NOT_FOUND");
    }

    validateAssignmentLock(process, input.replacementLockToken, now);

    if (process.technicalRetryMentorId !== input.mentorId) {
      throw new ReplacementPersistenceError(
        "TECHNICAL_RETRY_STATE_INVALID",
        "Kandidat technical recovery tidak sesuai dengan state proses"
      );
    }

    const availability = await checkMentorAvailability(
      tx,
      input.mentorId,
      process.assignment
    );

    if (availability.eligible) {
      return {
        status: "ELIGIBLE",
        mentorId: input.mentorId,
      };
    }

    const rejectedReason =
      "reason" in availability ? availability.reason : "SCHEDULE_CONFLICT";

    const existingAttempt = await tx.replacementattempt.findFirst({
      where: {
        replacementProcessId: process.id,
        mentorId: input.mentorId,
      },
      select: {
        id: true,
        status: true,
      },
    });

    if (!existingAttempt) {
      await tx.replacementattempt.create({
        data: {
          assignmentId: process.assignmentId,
          permissionId: process.permissionId,
          replacementProcessId: process.id,
          mentorId: input.mentorId,
          status: "REJECTED",
          respondedAt: now,
        },
      });
    }

    await tx.replacementProcess.update({
      where: {
        id: process.id,
      },
      data: {
        technicalRetryMentorId: null,
        technicalRetryCount: 0,
        technicalRecoveryPending: false,
      },
    });

    return {
      status: "REJECTED",
      mentorId: input.mentorId,
      reason: rejectedReason,
    };
  });
}

// ======================================================
// 8. SCHEDULE REPLACEMENT RETRY
// ======================================================

export async function scheduleReplacementRetry(
  input: ScheduleReplacementRetryInput,
  now: Date = new Date()
): Promise<ScheduleReplacementRetryResult> {
  assertValidProcessLockInput(input);

  const retryDelayMs = RETRY_INTERVAL_BY_REASON_MS[input.reason];

  if (!retryDelayMs) {
    throw new ReplacementPersistenceError(
      "INVALID_REPLACEMENT_PROCESS_LOCK_INPUT",
      "Alasan penjadwalan retry replacement tidak valid"
    );
  }

  return runSerializableTransaction(async (tx) => {
    const process = await getLockedReplacementProcess(tx, input, now);

    if (hasReplacementSearchDeadlinePassed(process.assignment.startAt, now)) {
      throw new ReplacementPersistenceError("CUTOFF_REACHED");
    }

    const cutoffAt = getReplacementSearchDeadline(process.assignment.startAt);
    const nextRetryAt = new Date(
      Math.min(now.getTime() + retryDelayMs, cutoffAt.getTime())
    );

    await tx.replacementProcess.update({
      where: {
        id: process.id,
      },
      data: {
        status: "RETRY_WAIT",
        nextRetryAt,
        processLockToken: null,
        processLockUntil: null,
      },
    });

    await tx.assignment.updateMany({
      where: {
        id: process.assignmentId,
        replacementOwnerProcessId: process.id,
      },
      data: {
        replacementOwnerProcessId: null,
        replacementLockToken: null,
        replacementLockUntil: null,
      },
    });

    if (process.triggerType === "PERMISSION" && process.permissionId !== null) {
      await tx.permission.updateMany({
        where: {
          id: process.permissionId,
          status: {
            in: ["PENDING", "REPLACEMENT_PENDING"],
          },
        },
        data: {
          processStatus: "SEARCHING",
        },
      });
    }

    return { nextRetryAt };
  });
}

// ======================================================
// 9. TRANSFER ASSIGNMENT MENTOR
// ======================================================

export async function transferAssignmentMentor(
  input: TransferAssignmentMentorInput,
  now: Date = new Date()
): Promise<TransferAssignmentMentorResult> {
  assertValidProcessLockInput(input);

  if (
    typeof input.replacementLockToken !== "string" ||
    !input.replacementLockToken.trim() ||
    !Number.isInteger(input.assignmentId) ||
    input.assignmentId <= 0 ||
    !Number.isInteger(input.currentMentorId) ||
    input.currentMentorId <= 0 ||
    !Number.isInteger(input.replacementMentorId) ||
    input.replacementMentorId <= 0
  ) {
    throw new ReplacementPersistenceError(
      "INVALID_REPLACEMENT_CANDIDATE_INPUT",
      "Input transfer mentor replacement tidak valid"
    );
  }

  return runSerializableTransaction(async (tx) => {
    const process = await getLockedReplacementProcess(tx, input, now);

    if (process.assignment.id !== input.assignmentId) {
      throw new ReplacementPersistenceError("ASSIGNMENT_NOT_FOUND");
    }

    validateAssignmentLock(process, input.replacementLockToken, now);

    if (
      process.triggerType !== input.triggerType ||
      process.permissionId !== input.permissionId
    ) {
      throw new ReplacementPersistenceError("TRIGGER_MISMATCH");
    }

    if (hasReplacementSearchDeadlinePassed(process.assignment.startAt, now)) {
      throw new ReplacementPersistenceError("CUTOFF_REACHED");
    }

    const assignment = process.assignment;

    if (
      assignment.mentorId !== input.currentMentorId ||
      !assignment.mentor ||
      !ACTIVE_REPLACEMENT_ASSIGNMENT_STATUSES.includes(
        assignment.status as (typeof ACTIVE_REPLACEMENT_ASSIGNMENT_STATUSES)[number]
      )
    ) {
      throw new ReplacementPersistenceError("ASSIGNMENT_LOCK_INVALID");
    }

    if (input.replacementMentorId === input.currentMentorId) {
      throw new ReplacementPersistenceError(
        "CANDIDATE_INVALID",
        "Mentor pengganti tidak boleh sama dengan mentor saat ini"
      );
    }

    if (process.candidateSnapshot) {
      const inSnapshot = process.candidateSnapshot.candidates.some(
        (candidate) => candidate.mentorId === input.replacementMentorId
      );

      if (!inSnapshot) {
        throw new ReplacementPersistenceError(
          "CANDIDATE_INVALID",
          "Mentor pengganti tidak termasuk dalam Candidate Snapshot"
        );
      }
    }

    const rejectedAttempt = await tx.replacementattempt.findFirst({
      where: {
        replacementProcessId: process.id,
        mentorId: input.replacementMentorId,
        status: "REJECTED",
      },
      select: {
        id: true,
      },
    });

    if (rejectedAttempt) {
      throw new ReplacementPersistenceError(
        "CANDIDATE_INVALID",
        "Mentor pengganti sudah pernah ditolak pada proses ini"
      );
    }

    const replacementMentor = await tx.mentor.findUnique({
      where: {
        id: input.replacementMentorId,
      },
      select: {
        id: true,
        userId: true,
        user: {
          select: {
            fullName: true,
          },
        },
      },
    });

    if (!replacementMentor) {
      throw new ReplacementPersistenceError(
        "CANDIDATE_INVALID",
        "Mentor pengganti tidak ditemukan"
      );
    }

    const availability = await checkMentorAvailability(
      tx,
      input.replacementMentorId,
      assignment
    );

    if (!availability.eligible) {
      throw new ReplacementPersistenceError(
        "CANDIDATE_INVALID",
        "Mentor pengganti memiliki konflik jadwal atau assignment"
      );
    }

    const permissionConflict = await tx.permission.findFirst({
      where: {
        mentorId: input.replacementMentorId,
        assignmentId: {
          not: null,
        },
        status: {
          in: ["PENDING", "REPLACEMENT_PENDING"],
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

    if (permissionConflict) {
      throw new ReplacementPersistenceError(
        "CANDIDATE_INVALID",
        "Mentor pengganti memiliki pengajuan izin aktif yang bentrok"
      );
    }

    const adminUserId = await getFirstAdminUserId(tx);

    const assignmentUpdated = await tx.assignment.updateMany({
      where: {
        id: assignment.id,
        mentorId: input.currentMentorId,
        replacementOwnerProcessId: process.id,
        replacementLockToken: input.replacementLockToken,
      },
      data: {
        mentorId: input.replacementMentorId,
        status: "PENDING",
        mentorAcceptedAt: null,
        replacementOwnerProcessId: null,
        replacementLockToken: null,
        replacementLockUntil: null,
      },
    });

    if (assignmentUpdated.count !== 1) {
      throw new ReplacementPersistenceError("ASSIGNMENT_LOCK_INVALID");
    }

    await tx.replacementProcess.update({
      where: {
        id: process.id,
      },
      data: {
        status: "REPLACED",
        completedAt: now,
        nextRetryAt: null,
        processLockToken: null,
        processLockUntil: null,
        technicalRetryMentorId: null,
        technicalRetryCount: 0,
        technicalRecoveryPending: false,
      },
    });

    if (input.triggerType === "PERMISSION" && input.permissionId !== null) {
      await tx.permission.updateMany({
        where: {
          id: input.permissionId,
          status: {
            in: ["PENDING", "REPLACEMENT_PENDING"],
          },
        },
        data: {
          status: "APPROVED",
          processStatus: "COMPLETED",
          processToken: null,
        },
      });
    }

    await tx.replacementattempt.upsert({
      where: {
        replacementProcessId_mentorId: {
          replacementProcessId: process.id,
          mentorId: input.replacementMentorId,
        },
      },
      create: {
        assignmentId: assignment.id,
        permissionId: process.permissionId,
        replacementProcessId: process.id,
        mentorId: input.replacementMentorId,
        status: "TRANSFERRED",
        respondedAt: now,
      },
      update: {
        status: "TRANSFERRED",
        respondedAt: now,
      },
    });

    await tx.assignmentMentorHistory.create({
      data: {
        assignmentId: assignment.id,
        oldMentorId: input.currentMentorId,
        newMentorId: input.replacementMentorId,
        replacementProcessId: process.id,
        transferredAt: now,
      },
    });

    const oldMentor = assignment.mentor;
    const studentName = assignment.student.user.fullName;
    const oldMentorName = oldMentor.user.fullName;
    const replacementMentorName = replacementMentor.user.fullName;

    await createOutboxEventOnce(
      {
        eventId: `REPLACEMENT_COMPLETED:${process.id}`,
        eventType: "REPLACEMENT_COMPLETED",
        payload: {
          assignmentId: assignment.id,
          triggerType: input.triggerType,
          recipients: [
            {
              userId: oldMentor.userId,
              templateKey: "REPLACEMENT_COMPLETED_OLD_MENTOR",
              data: {},
            },
            {
              userId: replacementMentor.userId,
              templateKey: "REPLACEMENT_COMPLETED_NEW_MENTOR",
              data: { studentName },
            },
            {
              userId: assignment.student.userId,
              templateKey: "REPLACEMENT_COMPLETED_STUDENT",
              data: { replacementMentorName },
            },
            {
              userId: adminUserId,
              templateKey: "REPLACEMENT_COMPLETED_ADMIN",
              data: {
                studentName,
                oldMentorName,
                replacementMentorName,
              },
            },
          ],
        },
      },
      tx
    );

    const upcomingEventId = `ASSIGNMENT_UPCOMING:REPLACEMENT:${process.id}`;

    await cancelPendingUpcomingOutboxForAssignment(
      tx,
      assignment.id,
      upcomingEventId,
      now
    );

    await createOutboxEventOnce(
      {
        eventId: upcomingEventId,
        eventType: "ASSIGNMENT_UPCOMING",
        scheduledAt: new Date(assignment.startAt.getTime() - 60 * 60 * 1000),
        payload: {
          assignmentId: assignment.id,
          recipients: [
            {
              userId: assignment.student.userId,
              templateKey: "ASSIGNMENT_UPCOMING_STUDENT",
              data: {
                startAt: assignment.startAt.toISOString(),
                mentorName: replacementMentorName,
              },
            },
          ],
        },
      },
      tx
    );

    return {
      assignmentId: assignment.id,
      previousMentorId: input.currentMentorId,
      replacementMentorId: input.replacementMentorId,
    };
  });
}

// ======================================================
// 10. RELEASE ASSIGNMENT MENTOR WITHOUT REPLACEMENT
// ======================================================

export async function releaseAssignmentMentorWithoutReplacement(
  input: ReleaseAssignmentWithoutReplacementInput,
  now: Date = new Date()
): Promise<void> {
  assertValidProcessLockInput(input);

  if (
    typeof input.replacementLockToken !== "string" ||
    !input.replacementLockToken.trim() ||
    !Number.isInteger(input.assignmentId) ||
    input.assignmentId <= 0 ||
    !Number.isInteger(input.currentMentorId) ||
    input.currentMentorId <= 0
  ) {
    throw new ReplacementPersistenceError(
      "INVALID_FINALIZATION_REASON",
      "Input finalisasi replacement tanpa pengganti tidak valid"
    );
  }

  if (
    input.reason !== "NO_REPLACEMENT_FOUND" &&
    input.reason !== "MENTOR_SCHEDULE_CONFLICT_NO_REPLACEMENT"
  ) {
    throw new ReplacementPersistenceError("INVALID_FINALIZATION_REASON");
  }

  const expectedReason =
    input.triggerType === "PERMISSION"
      ? "NO_REPLACEMENT_FOUND"
      : "MENTOR_SCHEDULE_CONFLICT_NO_REPLACEMENT";

  if (input.reason !== expectedReason) {
    throw new ReplacementPersistenceError(
      "INVALID_UNFULFILLED_REASON_FOR_TRIGGER"
    );
  }

  await runSerializableTransaction(async (tx) => {
    const process = await getLockedReplacementProcess(tx, input, now);

    if (process.assignment.id !== input.assignmentId) {
      throw new ReplacementPersistenceError("ASSIGNMENT_NOT_FOUND");
    }

    validateAssignmentLock(process, input.replacementLockToken, now);

    if (
      process.triggerType !== input.triggerType ||
      process.permissionId !== input.permissionId
    ) {
      throw new ReplacementPersistenceError("TRIGGER_MISMATCH");
    }

    if (!hasReplacementSearchDeadlinePassed(process.assignment.startAt, now)) {
      throw new ReplacementPersistenceError("CUTOFF_NOT_REACHED");
    }

    const assignment = process.assignment;

    if (
      assignment.mentorId !== input.currentMentorId ||
      !assignment.mentor ||
      !ACTIVE_REPLACEMENT_ASSIGNMENT_STATUSES.includes(
        assignment.status as (typeof ACTIVE_REPLACEMENT_ASSIGNMENT_STATUSES)[number]
      )
    ) {
      throw new ReplacementPersistenceError("ASSIGNMENT_LOCK_INVALID");
    }

    const adminUserId = await getFirstAdminUserId(tx);

    const assignmentUpdated = await tx.assignment.updateMany({
      where: {
        id: assignment.id,
        mentorId: input.currentMentorId,
        replacementOwnerProcessId: process.id,
        replacementLockToken: input.replacementLockToken,
      },
      data: {
        status: "UNFULFILLED",
        mentorId: null,
        mentorAcceptedAt: null,
        unfulfilledReason: input.reason,
        replacementOwnerProcessId: null,
        replacementLockToken: null,
        replacementLockUntil: null,
      },
    });

    if (assignmentUpdated.count !== 1) {
      throw new ReplacementPersistenceError("ASSIGNMENT_LOCK_INVALID");
    }

    await tx.replacementProcess.update({
      where: {
        id: process.id,
      },
      data: {
        status: "RELEASED_WITHOUT_REPLACEMENT",
        completedAt: now,
        nextRetryAt: null,
        processLockToken: null,
        processLockUntil: null,
        technicalRetryMentorId: null,
        technicalRetryCount: 0,
        technicalRecoveryPending: false,
      },
    });

    if (input.triggerType === "PERMISSION" && input.permissionId !== null) {
      await tx.permission.updateMany({
        where: {
          id: input.permissionId,
          status: {
            in: ["PENDING", "REPLACEMENT_PENDING"],
          },
        },
        data: {
          status: "APPROVED_NO_REPLACEMENT",
          processStatus: "NO_REPLACEMENT",
          processToken: null,
        },
      });
    }

    await cancelPendingUpcomingOutboxForAssignment(
      tx,
      assignment.id,
      null,
      now
    );

    await createOutboxEventOnce(
      {
        eventId: `REPLACEMENT_UNFULFILLED:${process.id}`,
        eventType: "REPLACEMENT_UNFULFILLED",
        payload: {
          assignmentId: assignment.id,
          recipients: [
            {
              userId: assignment.mentor.userId,
              templateKey: "REPLACEMENT_UNFULFILLED_OLD_MENTOR",
              data: {},
            },
            {
              userId: assignment.student.userId,
              templateKey: "REPLACEMENT_UNFULFILLED_STUDENT",
              data: {},
            },
            {
              userId: adminUserId,
              templateKey: "REPLACEMENT_UNFULFILLED_ADMIN",
              data: {
                studentName: assignment.student.user.fullName,
              },
            },
          ],
        },
      },
      tx
    );
  });
}

// ======================================================
// 11. WORKER CLAIM, DUE POLLING, & CLAIM RECOVERY
// ======================================================

export type DueReplacementProcess = {
  replacementProcessId: string;
  assignmentId: number;
  triggerType: "PERMISSION" | "ACTIVITY_CONFLICT";
  status: "PENDING" | "PROCESSING" | "RETRY_WAIT";
  nextRetryAt: Date | null;
  processLockUntil: Date | null;
  startAt: Date;
  cutoffReached: boolean;
};

export type ClaimReplacementProcessInput = {
  replacementProcessId: string;
  lockDurationMs: number;
  now?: Date;
};

export type ClaimReplacementProcessResult =
  | {
      claimed: true;
      task: {
        kind: "RETRY" | "CUTOFF";
        input: {
          replacementProcessId: string;
          processLockToken: string;
        };
      };
      assignmentId: number;
      replacementLockToken: string;
      lockUntil: Date;
    }
  | {
      claimed: false;
      reason:
        | "NOT_FOUND"
        | "ALREADY_COMPLETED"
        | "ALREADY_CLAIMED"
        | "ASSIGNMENT_LOCKED_BY_OTHER_PROCESS"
        | "NOT_DUE";
    };

export async function getDueReplacementProcesses(
  input: { limit?: number; now?: Date } = {}
): Promise<DueReplacementProcess[]> {
  const limit = input.limit ?? 50;
  const now = input.now ?? new Date();

  if (
    !Number.isInteger(limit) ||
    limit <= 0 ||
    limit > 500 ||
    !(now instanceof Date) ||
    Number.isNaN(now.getTime())
  ) {
    throw new ReplacementPersistenceError(
      "INVALID_REPLACEMENT_PROCESS_LOCK_INPUT",
      "Limit atau waktu pengambilan replacement process tidak valid"
    );
  }

  const cutoffBoundary = new Date(now.getTime() + 15 * 60 * 1000);

  const rows = await prisma.$queryRaw<
    Array<{
      replacementProcessId: string;
      assignmentId: number;
      triggerType: "PERMISSION" | "ACTIVITY_CONFLICT";
      status: "PENDING" | "PROCESSING" | "RETRY_WAIT";
      nextRetryAt: Date | null;
      processLockUntil: Date | null;
      startAt: Date;
    }>
  >`
    SELECT
      p.id AS replacementProcessId,
      p.assignmentId AS assignmentId,
      p.triggerType AS triggerType,
      p.status AS status,
      p.nextRetryAt AS nextRetryAt,
      p.processLockUntil AS processLockUntil,
      a.startAt AS startAt
    FROM ReplacementProcess AS p
    INNER JOIN Assignment AS a
      ON a.id = p.assignmentId
    WHERE
      (
        (
          p.status = 'PENDING'
          AND (p.nextRetryAt IS NULL OR p.nextRetryAt <= ${now})
        )
        OR (
          p.status = 'RETRY_WAIT'
          AND p.nextRetryAt IS NOT NULL
          AND p.nextRetryAt <= ${now}
        )
        OR (
          p.status IN ('PENDING', 'RETRY_WAIT')
          AND a.startAt <= ${cutoffBoundary}
        )
        OR (
          p.status = 'PROCESSING'
          AND (p.processLockUntil IS NULL OR p.processLockUntil <= ${now})
        )
      )
      AND (
        a.replacementOwnerProcessId IS NULL
        OR a.replacementOwnerProcessId = p.id
        OR a.replacementLockUntil IS NULL
        OR a.replacementLockUntil <= ${now}
      )
    ORDER BY
      a.startAt ASC,
      p.createdAt ASC
    LIMIT ${limit}
  `;

  return rows.map((row) => ({
    ...row,
    cutoffReached: hasReplacementSearchDeadlinePassed(new Date(row.startAt), now),
  }));
}

export async function claimReplacementProcess(
  input: ClaimReplacementProcessInput
): Promise<ClaimReplacementProcessResult> {
  const now = input.now ?? new Date();

  if (
    typeof input.replacementProcessId !== "string" ||
    !input.replacementProcessId.trim() ||
    !Number.isInteger(input.lockDurationMs) ||
    input.lockDurationMs <= 0 ||
    !(now instanceof Date) ||
    Number.isNaN(now.getTime())
  ) {
    throw new ReplacementPersistenceError(
      "INVALID_REPLACEMENT_PROCESS_LOCK_INPUT",
      "Input claim ReplacementProcess tidak valid"
    );
  }

  const lockUntil = new Date(now.getTime() + input.lockDurationMs);

  return runSerializableTransaction(async (tx) => {
    const processMeta = await tx.replacementProcess.findUnique({
      where: {
        id: input.replacementProcessId,
      },
      select: {
        assignmentId: true,
      },
    });

    if (!processMeta) {
      return { claimed: false, reason: "NOT_FOUND" };
    }

    const assignmentRows = await tx.$queryRaw<
      Array<{
        id: number;
        startAt: Date | string;
        replacementOwnerProcessId: string | null;
        replacementLockUntil: Date | string | null;
      }>
    >`
      SELECT
        id,
        startAt,
        replacementOwnerProcessId,
        replacementLockUntil
      FROM Assignment
      WHERE id = ${processMeta.assignmentId}
      LIMIT 1
      FOR UPDATE
    `;

    const processRows = await tx.$queryRaw<
      Array<{
        id: string;
        assignmentId: number;
        status: string;
        nextRetryAt: Date | string | null;
        processLockUntil: Date | string | null;
      }>
    >`
      SELECT
        id,
        assignmentId,
        status,
        nextRetryAt,
        processLockUntil
      FROM ReplacementProcess
      WHERE id = ${input.replacementProcessId}
      LIMIT 1
      FOR UPDATE
    `;

    const assignment = assignmentRows[0];
    const process = processRows[0];

    if (!assignment || !process) {
      return { claimed: false, reason: "NOT_FOUND" };
    }

    if (
      TERMINAL_REPLACEMENT_PROCESS_STATUSES.includes(
        process.status as (typeof TERMINAL_REPLACEMENT_PROCESS_STATUSES)[number]
      )
    ) {
      return { claimed: false, reason: "ALREADY_COMPLETED" };
    }

    const currentProcessLockUntil = process.processLockUntil
      ? new Date(process.processLockUntil)
      : null;

    if (
      process.status === "PROCESSING" &&
      currentProcessLockUntil !== null &&
      currentProcessLockUntil > now
    ) {
      return { claimed: false, reason: "ALREADY_CLAIMED" };
    }

    const currentAssignmentLockUntil = assignment.replacementLockUntil
      ? new Date(assignment.replacementLockUntil)
      : null;

    if (
      assignment.replacementOwnerProcessId !== null &&
      assignment.replacementOwnerProcessId !== process.id &&
      currentAssignmentLockUntil !== null &&
      currentAssignmentLockUntil > now
    ) {
      return { claimed: false, reason: "ASSIGNMENT_LOCKED_BY_OTHER_PROCESS" };
    }

    const assignmentStartAt = new Date(assignment.startAt);
    const cutoffReached = hasReplacementSearchDeadlinePassed(
      assignmentStartAt,
      now
    );

    const nextRetryAt = process.nextRetryAt
      ? new Date(process.nextRetryAt)
      : null;

    const pendingDue =
      process.status === "PENDING" &&
      (nextRetryAt === null || nextRetryAt <= now);

    const retryDue =
      process.status === "RETRY_WAIT" &&
      nextRetryAt !== null &&
      nextRetryAt <= now;

    const cutoffDue =
      (process.status === "PENDING" || process.status === "RETRY_WAIT") &&
      cutoffReached;

    const staleClaim =
      process.status === "PROCESSING" &&
      (currentProcessLockUntil === null || currentProcessLockUntil <= now);

    if (!pendingDue && !retryDue && !cutoffDue && !staleClaim) {
      return { claimed: false, reason: "NOT_DUE" };
    }

    const processLockToken = randomUUID();
    const replacementLockToken = randomUUID();

    await tx.replacementProcess.update({
      where: {
        id: process.id,
      },
      data: {
        status: "PROCESSING",
        processLockToken,
        processLockUntil: lockUntil,
        nextRetryAt: null,
      },
    });

    await tx.assignment.update({
      where: {
        id: assignment.id,
      },
      data: {
        replacementOwnerProcessId: process.id,
        replacementLockToken,
        replacementLockUntil: lockUntil,
      },
    });

    return {
      claimed: true,
      task: {
        kind: cutoffReached ? "CUTOFF" : "RETRY",
        input: {
          replacementProcessId: process.id,
          processLockToken,
        },
      },
      assignmentId: assignment.id,
      replacementLockToken,
      lockUntil,
    };
  });
}

export async function releaseReplacementProcessClaim(input: {
  replacementProcessId: string;
  processLockToken: string;
  retryDelayMs?: number;
  now?: Date;
}): Promise<"RELEASED" | "CLAIM_LOST" | "ALREADY_COMPLETED"> {
  assertValidProcessLockInput(input);

  const now = input.now ?? new Date();
  const retryDelayMs = input.retryDelayMs ?? 30_000;

  return runSerializableTransaction(async (tx) => {
    const processMeta = await tx.replacementProcess.findUnique({
      where: {
        id: input.replacementProcessId,
      },
      select: {
        assignmentId: true,
      },
    });

    if (!processMeta) {
      return "CLAIM_LOST";
    }

    await tx.$queryRaw<Array<{ id: number }>>`
      SELECT id
      FROM Assignment
      WHERE id = ${processMeta.assignmentId}
      LIMIT 1
      FOR UPDATE
    `;

    const processRows = await tx.$queryRaw<
      Array<{
        id: string;
        status: string;
        processLockToken: string | null;
      }>
    >`
      SELECT id, status, processLockToken
      FROM ReplacementProcess
      WHERE id = ${input.replacementProcessId}
      LIMIT 1
      FOR UPDATE
    `;

    const process = processRows[0];

    if (!process) {
      return "CLAIM_LOST";
    }

    if (
      TERMINAL_REPLACEMENT_PROCESS_STATUSES.includes(
        process.status as (typeof TERMINAL_REPLACEMENT_PROCESS_STATUSES)[number]
      )
    ) {
      return "ALREADY_COMPLETED";
    }

    if (
      process.status !== "PROCESSING" ||
      process.processLockToken !== input.processLockToken
    ) {
      return "CLAIM_LOST";
    }

    await tx.replacementProcess.update({
      where: {
        id: process.id,
      },
      data: {
        status: "RETRY_WAIT",
        nextRetryAt: new Date(now.getTime() + retryDelayMs),
        processLockToken: null,
        processLockUntil: null,
      },
    });

    await tx.assignment.updateMany({
      where: {
        id: processMeta.assignmentId,
        replacementOwnerProcessId: process.id,
      },
      data: {
        replacementOwnerProcessId: null,
        replacementLockToken: null,
        replacementLockUntil: null,
      },
    });

    return "RELEASED";
  });
}