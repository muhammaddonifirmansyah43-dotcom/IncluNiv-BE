import { prisma } from "../../config/prisma";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import {
  getJakartaDateTimeParts,
  getJakartaDayOfWeek,
} from "../../utils/dateTime";
import { createOutboxEventOnce } from "../notifications/outbox.persistence";

// ======================================================
// TYPES AND ERROR HANDLING
// ======================================================

export type CreateAssignmentWithoutMentorInput = {
  studentId: number;
  classScheduleId: number;
  occurrenceDate: Date;
  startAt: Date;
  endAt: Date;
  location?: string | null;
};

export type CreateAssignmentWithoutMentorResult = {
  outcome: "CREATED" | "ALREADY_EXISTS";
  assignmentId: number;
  initialMatchingProcessId: string;
  eventId: string;
  scheduledAt: Date;
};

export type InitialMatchingErrorCode =
  | "INVALID_INPUT"
  | "STUDENT_NOT_FOUND"
  | "CLASS_SCHEDULE_NOT_FOUND"
  | "SCHEDULE_NOT_OWNED_BY_STUDENT"
  | "SCHEDULE_DAY_MISMATCH"
  | "OCCURRENCE_CONFLICT"
  | "INITIAL_MATCHING_PROCESS_NOT_FOUND"
  | "SERIALIZATION_CONFLICT"
  | "PROCESS_NOT_DUE"
  | "PROCESS_LOCK_INVALID"
  | "ASSIGNMENT_NOT_FOUND"
  | "CUTOFF_REACHED"
  | "MENTOR_NOT_FOUND";

export class InitialMatchingPersistenceError extends Error {
  constructor(
    public readonly code: InitialMatchingErrorCode,
    message: string = code
  ) {
    super(message);
    this.name = "InitialMatchingPersistenceError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ======================================================
// INTERNAL HELPERS
// ======================================================

function isPrismaError(error: unknown, code: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === code
  );
}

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
      throw new InitialMatchingPersistenceError(
        "SERIALIZATION_CONFLICT"
      );
    }

    throw error;
  }
}

function isValidDate(value: Date): boolean {
  return (
    value instanceof Date &&
    !Number.isNaN(value.getTime())
  );
}

function toDateOnly(value: Date): Date {
  const parts = getJakartaDateTimeParts(value);

  return new Date(
    Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day
    )
  );
}

function toDateKey(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function validateCreateInput(
  input: CreateAssignmentWithoutMentorInput
): void {
  if (
    !Number.isInteger(input.studentId) ||
    input.studentId <= 0 ||
    !Number.isInteger(input.classScheduleId) ||
    input.classScheduleId <= 0 ||
    !isValidDate(input.occurrenceDate) ||
    !isValidDate(input.startAt) ||
    !isValidDate(input.endAt) ||
    input.endAt <= input.startAt ||
    (
      input.location !== undefined &&
      input.location !== null &&
      typeof input.location !== "string"
    )
  ) {
    throw new InitialMatchingPersistenceError(
      "INVALID_INPUT",
      "Data pembuatan Assignment tidak valid"
    );
  }
}

// ======================================================
// 1. CREATE ASSIGNMENT WITHOUT MENTOR
// ======================================================

export async function createAssignmentWithoutMentor(
  input: CreateAssignmentWithoutMentorInput
): Promise<CreateAssignmentWithoutMentorResult> {
  validateCreateInput(input);

  const occurrenceDate = toDateOnly(input.occurrenceDate);
  const occurrenceDateKey = toDateKey(occurrenceDate);
  const eventId =
    `ASSIGNMENT_UPCOMING:${input.classScheduleId}:${occurrenceDateKey}`;

  const scheduledAt = new Date(
    input.startAt.getTime() - 60 * 60 * 1000
  );

  return runSerializableTransaction(async (tx) => {
    const student = await tx.student.findUnique({
      where: {
        id: input.studentId,
      },
      select: {
        id: true,
        userId: true,
      },
    });

    if (!student) {
      throw new InitialMatchingPersistenceError(
        "STUDENT_NOT_FOUND"
      );
    }

    const classSchedule = await tx.classschedule.findUnique({
      where: {
        id: input.classScheduleId,
      },
      select: {
        id: true,
        userId: true,
        dayOfWeek: true,
        location: true,
      },
    });

    if (!classSchedule) {
      throw new InitialMatchingPersistenceError(
        "CLASS_SCHEDULE_NOT_FOUND"
      );
    }

    if (classSchedule.userId !== student.userId) {
      throw new InitialMatchingPersistenceError(
        "SCHEDULE_NOT_OWNED_BY_STUDENT"
      );
    }

    if (
      classSchedule.dayOfWeek !==
      getJakartaDayOfWeek(input.occurrenceDate)
    ) {
      throw new InitialMatchingPersistenceError(
        "SCHEDULE_DAY_MISMATCH"
      );
    }

    const location =
      input.location === undefined
        ? classSchedule.location
        : input.location?.trim() || null;

    const existing = await tx.assignment.findFirst({
      where: {
        classScheduleId: input.classScheduleId,
        occurrenceDate,
      },
      select: {
        id: true,
        studentId: true,
        startAt: true,
        endAt: true,
        location: true,
      },
    });

    let assignmentId: number;
    let initialMatchingProcessId: string;
    let outcome: "CREATED" | "ALREADY_EXISTS";

    if (existing) {
      if (
        existing.studentId !== input.studentId ||
        existing.startAt.getTime() !== input.startAt.getTime() ||
        existing.endAt.getTime() !== input.endAt.getTime() ||
        existing.location !== location
      ) {
        throw new InitialMatchingPersistenceError(
          "OCCURRENCE_CONFLICT",
          "Occurrence sudah memiliki Assignment dengan data berbeda"
        );
      }

      const process =
        await tx.initialMatchingProcess.upsert({
          where: {
            assignmentId: existing.id,
          },
          create: {
            assignmentId: existing.id,
            status: "PENDING",
          },
          update: {},
          select: {
            id: true,
          },
        });

      assignmentId = existing.id;
      initialMatchingProcessId = process.id;
      outcome = "ALREADY_EXISTS";
    } else {
      const assignment = await tx.assignment.create({
        data: {
          studentId: input.studentId,
          classScheduleId: input.classScheduleId,
          occurrenceDate,
          mentorId: null,
          startAt: input.startAt,
          endAt: input.endAt,
          location,
          status: "PENDING",
        },
        select: {
          id: true,
        },
      });

      const process =
        await tx.initialMatchingProcess.create({
          data: {
            assignmentId: assignment.id,
            status: "PENDING",
          },
          select: {
            id: true,
          },
        });

      assignmentId = assignment.id;
      initialMatchingProcessId = process.id;
      outcome = "CREATED";
    }

    // Assignment, InitialMatchingProcess, dan Outbox
    // berada dalam transaksi yang sama.
    await createOutboxEventOnce(
      {
        eventId,
        eventType: "ASSIGNMENT_UPCOMING",
        payload: {
          assignmentId,
        },
        scheduledAt,
      },
      tx
    );

    return {
      outcome,
      assignmentId,
      initialMatchingProcessId,
      eventId,
      scheduledAt,
    };
  });
}
// ======================================================
// 2. CLAIM INITIAL MATCHING
// ======================================================

export type ClaimInitialMatchingInput = {
  assignmentId: number;
  lockDurationMs: number;
  now?: Date;
};

export type ClaimInitialMatchingResult = {
  processId: string;
  assignmentId: number;
  processLockToken: string;
  processLockUntil: Date;
  cutoffReached: boolean;
};

export async function claimInitialMatching(
  input: ClaimInitialMatchingInput
): Promise<ClaimInitialMatchingResult> {
  if (
    !Number.isInteger(input.assignmentId) ||
    input.assignmentId <= 0 ||
    !Number.isInteger(input.lockDurationMs) ||
    input.lockDurationMs <= 0
  ) {
    throw new InitialMatchingPersistenceError(
      "INVALID_INPUT",
      "Assignment ID atau durasi lock tidak valid"
    );
  }

  const now = input.now ?? new Date();

  if (!isValidDate(now)) {
    throw new InitialMatchingPersistenceError(
      "INVALID_INPUT",
      "Waktu claim tidak valid"
    );
  }

  const lockUntil = new Date(
    now.getTime() + input.lockDurationMs
  );

  return runSerializableTransaction(async (tx) => {
    // Locking read: mencegah dua worker melakukan claim
    // terhadap proses Initial Matching yang sama.
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        assignmentId: number;
        status: "PENDING" | "PROCESSING" | "RETRY_WAIT";
        nextRetryAt: Date | null;
        processLockUntil: Date | null;
        startAt: Date;
        mentorId: number | null;
        assignmentStatus: string;
      }>
    >`
      SELECT
        p.id,
        p.assignmentId,
        p.status,
        p.nextRetryAt,
        p.processLockUntil,
        a.startAt,
        a.mentorId,
        a.status AS assignmentStatus
      FROM InitialMatchingProcess AS p
      INNER JOIN assignment AS a
        ON a.id = p.assignmentId
      WHERE p.assignmentId = ${input.assignmentId}
      FOR UPDATE
    `;

    const process = rows[0];

    if (!process) {
      throw new InitialMatchingPersistenceError(
        "INITIAL_MATCHING_PROCESS_NOT_FOUND"
      );
    }

    // Assignment yang sudah memiliki mentor atau bukan
    // berstatus PENDING tidak boleh di-claim lagi.
    if (
      process.mentorId !== null ||
      process.assignmentStatus !== "PENDING"
    ) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_NOT_DUE",
        "Assignment tidak lagi membutuhkan Initial Matching"
      );
    }

    const cutoffAt = new Date(
      process.startAt.getTime() - 15 * 60 * 1000
    );

    const cutoffReached = now >= cutoffAt;

    const pendingDue =
      process.status === "PENDING" &&
      process.nextRetryAt === null;

    const retryDue =
      process.status === "RETRY_WAIT" &&
      process.nextRetryAt !== null &&
      process.nextRetryAt <= now;

    const cutoffDue =
      ["PENDING", "RETRY_WAIT"].includes(process.status) &&
      cutoffReached;

    const expiredClaim =
      process.status === "PROCESSING" &&
      (
        process.processLockUntil === null ||
        process.processLockUntil <= now
      );

    if (
      !pendingDue &&
      !retryDue &&
      !cutoffDue &&
      !expiredClaim
    ) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_NOT_DUE",
        "Initial Matching belum waktunya diproses"
      );
    }

    const processLockToken = randomUUID();

    const updated = await tx.initialMatchingProcess.updateMany({
      where: {
        id: process.id,
        assignmentId: input.assignmentId,
        status: process.status,
        ...(process.status === "PROCESSING"
          ? {
              OR: [
                { processLockUntil: null },
                { processLockUntil: { lte: now } },
              ],
            }
          : {}),
      },
      data: {
        status: "PROCESSING",
        processLockToken,
        processLockUntil: lockUntil,
        nextRetryAt: null,
      },
    });

    if (updated.count !== 1) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_NOT_DUE",
        "Claim Initial Matching gagal karena proses telah berubah"
      );
    }

    return {
      processId: process.id,
      assignmentId: process.assignmentId,
      processLockToken,
      processLockUntil: lockUntil,
      cutoffReached,
    };
  });
}
// ======================================================
// 3. GET DUE INITIAL MATCHING ASSIGNMENTS
// ======================================================

export type GetDueInitialMatchingAssignmentsInput = {
  limit?: number;
  now?: Date;
};

export type DueInitialMatchingAssignment = {
  processId: string;
  assignmentId: number;
  processStatus: "PENDING" | "PROCESSING" | "RETRY_WAIT";
  nextRetryAt: Date | null;
  processLockUntil: Date | null;
  studentId: number;
  classScheduleId: number | null;
  occurrenceDate: Date | null;
  startAt: Date;
  endAt: Date;
  location: string | null;
  assignmentStatus: string;
};

export async function getDueInitialMatchingAssignments(
  input: GetDueInitialMatchingAssignmentsInput = {}
): Promise<DueInitialMatchingAssignment[]> {
  const limit = input.limit ?? 50;
  const now = input.now ?? new Date();

  if (
    !Number.isInteger(limit) ||
    limit <= 0 ||
    limit > 500 ||
    !isValidDate(now)
  ) {
    throw new InitialMatchingPersistenceError(
      "INVALID_INPUT",
      "Limit atau waktu pengambilan proses tidak valid"
    );
  }

  const cutoffAt = new Date(
    now.getTime() + 15 * 60 * 1000
  );

  return prisma.$queryRaw<DueInitialMatchingAssignment[]>`
    SELECT
      p.id AS processId,
      p.assignmentId AS assignmentId,
      p.status AS processStatus,
      p.nextRetryAt AS nextRetryAt,
      p.processLockUntil AS processLockUntil,
      a.studentId AS studentId,
      a.classScheduleId AS classScheduleId,
      a.occurrenceDate AS occurrenceDate,
      a.startAt AS startAt,
      a.endAt AS endAt,
      a.location AS location,
      a.status AS assignmentStatus
    FROM InitialMatchingProcess AS p
    INNER JOIN assignment AS a
      ON a.id = p.assignmentId
    WHERE
      a.mentorId IS NULL
      AND a.status = 'PENDING'
      AND (
        (
          p.status = 'PENDING'
          AND p.nextRetryAt IS NULL
        )
        OR (
          p.status = 'RETRY_WAIT'
          AND p.nextRetryAt <= ${now}
        )
        OR (
          p.status IN ('PENDING', 'RETRY_WAIT')
          AND a.startAt <= ${cutoffAt}
        )
        OR (
          p.status = 'PROCESSING'
          AND (
            p.processLockUntil IS NULL
            OR p.processLockUntil <= ${now}
          )
        )
      )
    ORDER BY
      a.startAt ASC,
      p.createdAt ASC
    LIMIT ${limit}
  `;
}
// ======================================================
// 4. SCHEDULE INITIAL MATCHING RETRY
// ======================================================

export type ScheduleInitialMatchingRetryInput = {
  assignmentId: number;
  processLockToken: string;
  nextRetryAt: Date;
  now?: Date;
};

export type ScheduleInitialMatchingRetryResult = {
  outcome: "RETRY_SCHEDULED";
  processId: string;
  assignmentId: number;
  nextRetryAt: Date;
};

export async function scheduleInitialMatchingRetry(
  input: ScheduleInitialMatchingRetryInput
): Promise<ScheduleInitialMatchingRetryResult> {
  const now = input.now ?? new Date();

  if (
    !Number.isInteger(input.assignmentId) ||
    input.assignmentId <= 0 ||
    typeof input.processLockToken !== "string" ||
    !input.processLockToken.trim() ||
    !isValidDate(input.nextRetryAt) ||
    !isValidDate(now) ||
    input.nextRetryAt <= now
  ) {
    throw new InitialMatchingPersistenceError(
      "INVALID_INPUT",
      "Data penjadwalan retry tidak valid"
    );
  }

  return runSerializableTransaction(async (tx) => {
    const process = await tx.initialMatchingProcess.findUnique({
      where: {
        assignmentId: input.assignmentId,
      },
      select: {
        id: true,
        assignmentId: true,
        status: true,
        processLockToken: true,
        processLockUntil: true,
      },
    });

    if (!process) {
      throw new InitialMatchingPersistenceError(
        "INITIAL_MATCHING_PROCESS_NOT_FOUND"
      );
    }

    if (
      process.status !== "PROCESSING" ||
      process.processLockToken !== input.processLockToken ||
      !process.processLockUntil ||
      process.processLockUntil <= now
    ) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_LOCK_INVALID",
        "Claim Initial Matching sudah tidak valid"
      );
    }

    const assignment = await tx.assignment.findUnique({
      where: {
        id: input.assignmentId,
      },
      select: {
        id: true,
        mentorId: true,
        startAt: true,
        status: true,
      },
    });

    if (!assignment) {
      throw new InitialMatchingPersistenceError(
        "ASSIGNMENT_NOT_FOUND"
      );
    }

    if (
      assignment.mentorId !== null ||
      assignment.status !== "PENDING"
    ) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_NOT_DUE",
        "Assignment tidak lagi membutuhkan Initial Matching"
      );
    }

    const cutoffAt = new Date(
      assignment.startAt.getTime() - 15 * 60 * 1000
    );

    if (now >= cutoffAt) {
      throw new InitialMatchingPersistenceError(
        "CUTOFF_REACHED",
        "Cutoff Initial Matching sudah tercapai; proses harus difinalisasi"
      );
    }

    const updated = await tx.initialMatchingProcess.updateMany({
      where: {
        id: process.id,
        assignmentId: input.assignmentId,
        status: "PROCESSING",
        processLockToken: input.processLockToken,
        processLockUntil: {
          gt: now,
        },
      },
      data: {
        status: "RETRY_WAIT",
        nextRetryAt: input.nextRetryAt,
        processLockToken: null,
        processLockUntil: null,
      },
    });

    if (updated.count !== 1) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_LOCK_INVALID",
        "Gagal menjadwalkan retry karena claim berubah"
      );
    }

    return {
      outcome: "RETRY_SCHEDULED",
      processId: process.id,
      assignmentId: process.assignmentId,
      nextRetryAt: input.nextRetryAt,
    };
  });
}

// ======================================================
// 5. ASSIGN MENTOR TO ASSIGNMENT
// ======================================================

export type AssignMentorToAssignmentInput = {
  assignmentId: number;
  mentorId: number;
  processLockToken: string;
  now?: Date;
};

export type AssignMentorToAssignmentResult = {
  outcome: "ASSIGNED";
  processId: string;
  assignmentId: number;
  mentorId: number;
  eventId: string;
};

export async function assignMentorToAssignment(
  input: AssignMentorToAssignmentInput
): Promise<AssignMentorToAssignmentResult> {
  const now = input.now ?? new Date();

  if (
    !Number.isInteger(input.assignmentId) ||
    input.assignmentId <= 0 ||
    !Number.isInteger(input.mentorId) ||
    input.mentorId <= 0 ||
    typeof input.processLockToken !== "string" ||
    !input.processLockToken.trim() ||
    !isValidDate(now)
  ) {
    throw new InitialMatchingPersistenceError(
      "INVALID_INPUT",
      "Data penetapan Pendamping tidak valid"
    );
  }

  return runSerializableTransaction(async (tx) => {
    // Lock InitialMatchingProcess terlebih dahulu.
    const processes = await tx.$queryRaw<
      Array<{
        id: string;
        assignmentId: number;
        status: string;
        processLockToken: string | null;
        processLockUntil: Date | string | null;
      }>
    >`
      SELECT
        id,
        assignmentId,
        status,
        processLockToken,
        processLockUntil
      FROM InitialMatchingProcess
      WHERE assignmentId = ${input.assignmentId}
      LIMIT 1
      FOR UPDATE
    `;

    if (processes.length === 0) {
      throw new InitialMatchingPersistenceError(
        "INITIAL_MATCHING_PROCESS_NOT_FOUND"
      );
    }

    const process = processes[0];

    const processLockUntil = process.processLockUntil
      ? new Date(process.processLockUntil)
      : null;

    if (
      process.status !== "PROCESSING" ||
      process.processLockToken !== input.processLockToken ||
      !processLockUntil ||
      !isValidDate(processLockUntil) ||
      processLockUntil <= now
    ) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_LOCK_INVALID",
        "Claim Initial Matching sudah tidak valid"
      );
    }

    // Lock Assignment setelah InitialMatchingProcess.
    const assignments = await tx.$queryRaw<
      Array<{
        id: number;
        mentorId: number | null;
        startAt: Date | string;
        status: string;
      }>
    >`
      SELECT id, mentorId, startAt, status
      FROM assignment
      WHERE id = ${input.assignmentId}
      LIMIT 1
      FOR UPDATE
    `;

    if (assignments.length === 0) {
      throw new InitialMatchingPersistenceError(
        "ASSIGNMENT_NOT_FOUND"
      );
    }

    const assignment = assignments[0];

    if (
      assignment.mentorId !== null ||
      assignment.status !== "PENDING"
    ) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_NOT_DUE",
        "Assignment tidak lagi membutuhkan Initial Matching"
      );
    }

    const assignmentStartAt = new Date(assignment.startAt);

    if (!isValidDate(assignmentStartAt)) {
      throw new InitialMatchingPersistenceError(
        "INVALID_INPUT",
        "Waktu mulai Assignment tidak valid"
      );
    }

    // Initial Matching hanya boleh menetapkan Pendamping
    // sebelum cutoff H-15.
    const cutoffAt = new Date(
      assignmentStartAt.getTime() - 15 * 60 * 1000
    );

    if (now >= cutoffAt) {
      throw new InitialMatchingPersistenceError(
        "CUTOFF_REACHED",
        "Cutoff Initial Matching sudah tercapai"
      );
    }

    // Pastikan Pendamping benar-benar terdaftar.
    const mentor = await tx.mentor.findUnique({
      where: {
        id: input.mentorId,
      },
      select: {
        id: true,
      },
    });

    if (!mentor) {
      throw new InitialMatchingPersistenceError(
        "MENTOR_NOT_FOUND",
        "Data Pendamping tidak ditemukan"
      );
    }

    // Tetapkan Pendamping.
    // Status tetap PENDING sampai Pendamping mengonfirmasi.
    const assignmentUpdated = await tx.assignment.updateMany({
      where: {
        id: input.assignmentId,
        mentorId: null,
        status: "PENDING",
      },
      data: {
        mentorId: input.mentorId,
        mentorAcceptedAt: null,
      },
    });

    if (assignmentUpdated.count !== 1) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_NOT_DUE",
        "Assignment sudah berubah atau diproses pihak lain"
      );
    }

    // Selesaikan InitialMatchingProcess dan lepaskan lock.
    const processUpdated = await tx.initialMatchingProcess.updateMany({
      where: {
        id: process.id,
        assignmentId: input.assignmentId,
        status: "PROCESSING",
        processLockToken: input.processLockToken,
        processLockUntil: {
          gt: now,
        },
      },
      data: {
        status: "COMPLETED",
        completedAt: now,
        nextRetryAt: null,
        processLockToken: null,
        processLockUntil: null,
      },
    });

    if (processUpdated.count !== 1) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_LOCK_INVALID",
        "Claim berubah saat penyelesaian Initial Matching"
      );
    }

    // Buat event notifikasi secara atomik.
    const eventId = `ASSIGNMENT_ASSIGNED:${input.assignmentId}`;

    await createOutboxEventOnce(
      {
        eventId,
        eventType: "ASSIGNMENT_ASSIGNED",
        payload: {
          assignmentId: input.assignmentId,
        },
      },
      tx
    );

    return {
      outcome: "ASSIGNED",
      processId: process.id,
      assignmentId: input.assignmentId,
      mentorId: input.mentorId,
      eventId,
    };
  });
}

// ======================================================
// 6. FINALIZE INITIAL MATCHING WITHOUT MENTOR
// ======================================================

export type FinalizeInitialMatchingWithoutMentorInput = {
  assignmentId: number;
  processLockToken: string;
  now?: Date;
};

export type FinalizeInitialMatchingWithoutMentorResult = {
  outcome: "UNFULFILLED";
  processId: string;
  assignmentId: number;
  reason: "NO_MENTOR_AVAILABLE";
  eventId: string;
};

export async function finalizeInitialMatchingWithoutMentor(
  input: FinalizeInitialMatchingWithoutMentorInput
): Promise<FinalizeInitialMatchingWithoutMentorResult> {
  const now = input.now ?? new Date();

  if (
    !Number.isInteger(input.assignmentId) ||
    input.assignmentId <= 0 ||
    typeof input.processLockToken !== "string" ||
    !input.processLockToken.trim() ||
    !isValidDate(now)
  ) {
    throw new InitialMatchingPersistenceError(
      "INVALID_INPUT",
      "Data finalisasi Initial Matching tidak valid"
    );
  }

  return runSerializableTransaction(async (tx) => {
    // Lock InitialMatchingProcess terlebih dahulu.
    const processes = await tx.$queryRaw<
      Array<{
        id: string;
        assignmentId: number;
        status: string;
        processLockToken: string | null;
        processLockUntil: Date | string | null;
      }>
    >`
      SELECT
        id,
        assignmentId,
        status,
        processLockToken,
        processLockUntil
      FROM InitialMatchingProcess
      WHERE assignmentId = ${input.assignmentId}
      LIMIT 1
      FOR UPDATE
    `;

    if (processes.length === 0) {
      throw new InitialMatchingPersistenceError(
        "INITIAL_MATCHING_PROCESS_NOT_FOUND"
      );
    }

    const process = processes[0];

    const processLockUntil = process.processLockUntil
      ? new Date(process.processLockUntil)
      : null;

    if (
      process.status !== "PROCESSING" ||
      process.processLockToken !== input.processLockToken ||
      !processLockUntil ||
      !isValidDate(processLockUntil) ||
      processLockUntil <= now
    ) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_LOCK_INVALID",
        "Claim Initial Matching sudah tidak valid"
      );
    }

    // Lock Assignment setelah InitialMatchingProcess.
    const assignments = await tx.$queryRaw<
      Array<{
        id: number;
        mentorId: number | null;
        startAt: Date | string;
        status: string;
      }>
    >`
      SELECT id, mentorId, startAt, status
      FROM assignment
      WHERE id = ${input.assignmentId}
      LIMIT 1
      FOR UPDATE
    `;

    if (assignments.length === 0) {
      throw new InitialMatchingPersistenceError(
        "ASSIGNMENT_NOT_FOUND"
      );
    }

    const assignment = assignments[0];

    if (
      assignment.mentorId !== null ||
      assignment.status !== "PENDING"
    ) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_NOT_DUE",
        "Assignment tidak lagi membutuhkan Initial Matching"
      );
    }

    const assignmentStartAt = new Date(assignment.startAt);

    if (!isValidDate(assignmentStartAt)) {
      throw new InitialMatchingPersistenceError(
        "INVALID_INPUT",
        "Waktu mulai Assignment tidak valid"
      );
    }

    // Finalisasi hanya diperbolehkan saat cutoff H-15 tercapai.
    const cutoffAt = new Date(
      assignmentStartAt.getTime() - 15 * 60 * 1000
    );

    if (now < cutoffAt) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_NOT_DUE",
        "Cutoff H-15 belum tercapai"
      );
    }

    // Tandai Assignment tidak terpenuhi.
    const assignmentUpdated = await tx.assignment.updateMany({
      where: {
        id: input.assignmentId,
        mentorId: null,
        status: "PENDING",
      },
      data: {
        status: "UNFULFILLED",
        unfulfilledReason: "NO_MENTOR_AVAILABLE",
      },
    });

    if (assignmentUpdated.count !== 1) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_NOT_DUE",
        "Assignment sudah berubah atau diproses pihak lain"
      );
    }

    // Selesaikan InitialMatchingProcess dan lepaskan lock.
    const processUpdated = await tx.initialMatchingProcess.updateMany({
      where: {
        id: process.id,
        assignmentId: input.assignmentId,
        status: "PROCESSING",
        processLockToken: input.processLockToken,
        processLockUntil: {
          gt: now,
        },
      },
      data: {
        status: "COMPLETED",
        completedAt: now,
        nextRetryAt: null,
        processLockToken: null,
        processLockUntil: null,
      },
    });

    if (processUpdated.count !== 1) {
      throw new InitialMatchingPersistenceError(
        "PROCESS_LOCK_INVALID",
        "Claim berubah saat finalisasi Initial Matching"
      );
    }

    // Simpan event notifikasi dalam transaksi yang sama.
    const eventId = `ASSIGNMENT_UNFULFILLED:${input.assignmentId}`;

    await createOutboxEventOnce(
      {
        eventId,
        eventType: "ASSIGNMENT_UNFULFILLED",
        payload: {
          assignmentId: input.assignmentId,
          reason: "NO_MENTOR_AVAILABLE",
        },
      },
      tx
    );

    return {
      outcome: "UNFULFILLED",
      processId: process.id,
      assignmentId: input.assignmentId,
      reason: "NO_MENTOR_AVAILABLE",
      eventId,
    };
  });
}

// ======================================================
// 7. RELEASE INITIAL MATCHING CLAIM
// ======================================================

export type ReleaseInitialMatchingClaimInput = {
  assignmentId: number;
  processLockToken: string;
  now?: Date;
};

export type ReleaseInitialMatchingClaimResult =
  | {
      outcome: "RELEASED";
      assignmentId: number;
    }
  | {
      outcome: "CLAIM_LOST";
      assignmentId: number;
    };

export async function releaseInitialMatchingClaim(
  input: ReleaseInitialMatchingClaimInput
): Promise<ReleaseInitialMatchingClaimResult> {
  const now = input.now ?? new Date();

  if (
    !Number.isInteger(input.assignmentId) ||
    input.assignmentId <= 0 ||
    typeof input.processLockToken !== "string" ||
    !input.processLockToken.trim() ||
    !isValidDate(now)
  ) {
    throw new InitialMatchingPersistenceError(
      "INVALID_INPUT",
      "Data pelepasan claim Initial Matching tidak valid"
    );
  }

  return runSerializableTransaction(async (tx) => {
    const released = await tx.initialMatchingProcess.updateMany({
      where: {
        assignmentId: input.assignmentId,
        status: "PROCESSING",
        processLockToken: input.processLockToken,
      },
      data: {
        status: "PENDING",
        nextRetryAt: null,
        processLockToken: null,
        processLockUntil: null,
        updatedAt: now,
      },
    });

    if (released.count !== 1) {
      return {
        outcome: "CLAIM_LOST",
        assignmentId: input.assignmentId,
      };
    }

    return {
      outcome: "RELEASED",
      assignmentId: input.assignmentId,
    };
  });
}