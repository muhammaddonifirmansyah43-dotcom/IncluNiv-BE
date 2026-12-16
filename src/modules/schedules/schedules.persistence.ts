import { createHash } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import { createOutboxEventOnce } from "../notifications/outbox.persistence";
import { prisma } from "../../config/prisma";

// ======================================================
// TYPES
// ======================================================

export type ActiveSemester = {
  id: number;
  startDate: Date;
  endDate: Date;
} | null;

export type GetStudentClassSchedulesInput = {
  semesterId: number;
};

export type StudentClassSchedule = {
  id: number;
  studentId: number;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  location: string | null;
};

// ======================================================
// 1. GET ACTIVE SEMESTER
// ======================================================

export async function getActiveSemester(): Promise<ActiveSemester> {
  return prisma.semester.findFirst({
    where: {
      status: "ACTIVE",
    },
    orderBy: [
      { startDate: "desc" },
      { id: "desc" },
    ],
    select: {
      id: true,
      startDate: true,
      endDate: true,
    },
  });
}

// ======================================================
// 2. GET STUDENT CLASS SCHEDULES FOR SEMESTER
// ======================================================

export async function getStudentClassSchedulesForSemester(
  input: GetStudentClassSchedulesInput
): Promise<StudentClassSchedule[]> {
  if (
    !Number.isInteger(input.semesterId) ||
    input.semesterId <= 0
  ) {
    throw new Error("Semester ID tidak valid");
  }

  const schedules = await prisma.classschedule.findMany({
    where: {
      semesterId: input.semesterId,
      user: {
        is: {
          student: {
            isNot: null,
          },
        },
      },
    },
    select: {
      id: true,
      dayOfWeek: true,
      startTime: true,
      endTime: true,
      location: true,
      user: {
        select: {
          student: {
            select: {
              id: true,
            },
          },
        },
      },
    },
    orderBy: [
      { dayOfWeek: "asc" },
      { startTime: "asc" },
      { id: "asc" },
    ],
  });

  const result: StudentClassSchedule[] = [];

  for (const schedule of schedules) {
    const student = schedule.user.student;

    if (!student) continue;

    result.push({
      id: schedule.id,
      studentId: student.id,
      dayOfWeek: schedule.dayOfWeek,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      location: schedule.location,
    });
  }

  return result;
}

// ======================================================
// 3. MENTOR SCHEDULE CHANGE + TRANSACTIONAL OUTBOX
// ======================================================

export type MentorScheduleData = {
  courseName: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  location?: string | null;
};

export type MentorScheduleSnapshot = {
  id: number;
  userId: number;
  semesterId: number | null;
  courseName: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  location: string | null;
};

export type SaveMentorScheduleChangeInput =
  | {
      action: "CREATE";
      userId: number;
      idempotencyKey: string;
      data: MentorScheduleData;
      now?: Date;
    }
  | {
      action: "UPDATE";
      userId: number;
      idempotencyKey: string;
      scheduleId: number;
      data: Partial<MentorScheduleData>;
      now?: Date;
    }
  | {
      action: "DELETE";
      userId: number;
      idempotencyKey: string;
      scheduleId: number;
      now?: Date;
    };

export type SaveMentorScheduleChangeResult = {
  outcome: "CREATED" | "UPDATED" | "DELETED" | "ALREADY_EXISTS";
  mentorId: number;
  classScheduleId: number;
  scheduleChangeEventId: string;
  oldSchedule: MentorScheduleSnapshot | null;
  newSchedule: MentorScheduleSnapshot | null;
};

export type ScheduleChangePersistenceErrorCode =
  | "INVALID_INPUT"
  | "MENTOR_NOT_FOUND"
  | "SCHEDULE_NOT_FOUND"
  | "SCHEDULE_CONFLICT"
  | "IDEMPOTENCY_KEY_CONFLICT";

export class ScheduleChangePersistenceError extends Error {
  constructor(
    public readonly code: ScheduleChangePersistenceErrorCode,
    message: string = code
  ) {
    super(message);
    this.name = "ScheduleChangePersistenceError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const mentorScheduleSelect = {
  id: true,
  userId: true,
  semesterId: true,
  courseName: true,
  dayOfWeek: true,
  startTime: true,
  endTime: true,
  location: true,
} as const;

function toMentorScheduleSnapshot(
  schedule: {
    id: number;
    userId: number;
    semesterId: number | null;
    courseName: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    location: string | null;
  }
): MentorScheduleSnapshot {
  return {
    id: schedule.id,
    userId: schedule.userId,
    semesterId: schedule.semesterId,
    courseName: schedule.courseName,
    dayOfWeek: schedule.dayOfWeek,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    location: schedule.location,
  };
}

function validateMentorScheduleData(data: MentorScheduleData): void {
  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

  if (
    typeof data.courseName !== "string" ||
    !data.courseName.trim() ||
    !Number.isInteger(data.dayOfWeek) ||
    data.dayOfWeek < 0 ||
    data.dayOfWeek > 6 ||
    typeof data.startTime !== "string" ||
    !timePattern.test(data.startTime) ||
    typeof data.endTime !== "string" ||
    !timePattern.test(data.endTime) ||
    data.startTime >= data.endTime ||
    (
      data.location !== undefined &&
      data.location !== null &&
      typeof data.location !== "string"
    )
  ) {
    throw new ScheduleChangePersistenceError(
      "INVALID_INPUT",
      "Data jadwal Pendamping tidak valid"
    );
  }
}

function normalizeMentorScheduleData(
  data: MentorScheduleData
): MentorScheduleData {
  return {
    courseName: data.courseName.trim(),
    dayOfWeek: data.dayOfWeek,
    startTime: data.startTime,
    endTime: data.endTime,
    location: data.location?.trim() || null,
  };
}

async function assertNoMentorScheduleConflict(
  tx: Prisma.TransactionClient,
  userId: number,
  data: MentorScheduleData,
  excludeId?: number
): Promise<void> {
  const conflict = await tx.classschedule.findFirst({
    where: {
      userId,
      dayOfWeek: data.dayOfWeek,
      ...(excludeId !== undefined
        ? { id: { not: excludeId } }
        : {}),
      startTime: { lt: data.endTime },
      endTime: { gt: data.startTime },
    },
    select: {
      id: true,
    },
  });

  if (conflict) {
    throw new ScheduleChangePersistenceError(
      "SCHEDULE_CONFLICT",
      "Jadwal Pendamping bertabrakan dengan jadwal lain"
    );
  }
}

function getScheduleChangeRequestHash(
  input: SaveMentorScheduleChangeInput
): string {
  let canonicalIntent: object;

  if (input.action === "CREATE") {
    canonicalIntent = {
      action: input.action,
      data: {
        courseName: input.data.courseName.trim(),
        dayOfWeek: input.data.dayOfWeek,
        startTime: input.data.startTime,
        endTime: input.data.endTime,
        location: input.data.location?.trim() || null,
      },
    };
  } else if (input.action === "UPDATE") {
    canonicalIntent = {
      action: input.action,
      scheduleId: input.scheduleId,
      data: {
        courseName: input.data.courseName?.trim(),
        dayOfWeek: input.data.dayOfWeek,
        startTime: input.data.startTime,
        endTime: input.data.endTime,
        location: input.data.location === undefined
          ? undefined
          : input.data.location?.trim() || null,
      },
    };
  } else {
    canonicalIntent = {
      action: input.action,
      scheduleId: input.scheduleId,
    };
  }

  return createHash("sha256")
    .update(JSON.stringify(canonicalIntent))
    .digest("hex");
}

export async function saveMentorScheduleChangeWithOutbox(
  input: SaveMentorScheduleChangeInput
): Promise<SaveMentorScheduleChangeResult> {
  const now = input.now ?? new Date();

  if (
    !Number.isInteger(input.userId) ||
    input.userId <= 0 ||
    typeof input.idempotencyKey !== "string" ||
    !input.idempotencyKey.trim() ||
    input.idempotencyKey.length > 64 ||
    !(now instanceof Date) ||
    Number.isNaN(now.getTime())
  ) {
    throw new ScheduleChangePersistenceError(
      "INVALID_INPUT",
      "User ID, Idempotency-Key, atau waktu tidak valid"
    );
  }

  if (
    input.action !== "CREATE" &&
    (
      !Number.isInteger(input.scheduleId) ||
      input.scheduleId <= 0
    )
  ) {
    throw new ScheduleChangePersistenceError(
      "INVALID_INPUT",
      "ID jadwal tidak valid"
    );
  }

  if (
    input.action === "CREATE" ||
    input.action === "UPDATE"
  ) {
    if (
      !input.data ||
      typeof input.data !== "object"
    ) {
      throw new ScheduleChangePersistenceError(
        "INVALID_INPUT",
        "Data perubahan jadwal wajib diisi"
      );
    }

    if (
      input.action === "UPDATE" &&
      Object.keys(input.data).length === 0
    ) {
      throw new ScheduleChangePersistenceError(
        "INVALID_INPUT",
        "Tidak ada perubahan jadwal yang dikirim"
      );
    }
  }

  const requestHash = getScheduleChangeRequestHash(input);

  return prisma.$transaction(async (tx) => {
    const mentor = await tx.mentor.findUnique({
      where: {
        userId: input.userId,
      },
      select: {
        id: true,
      },
    });

    if (!mentor) {
      throw new ScheduleChangePersistenceError(
        "MENTOR_NOT_FOUND",
        "Akun tidak memiliki data Pendamping"
      );
    }

    // ID deterministik dan stabil untuk retry request.
    // Panjang ID juga dijaga agar triggerEventId tetap muat
    // dalam batas 100 karakter pada ReplacementProcess.
    const scheduleChangeEventId =
      "SC:" +
      createHash("sha256")
        .update(`${mentor.id}:${input.idempotencyKey.trim()}`)
        .digest("hex");

    // Periksa idempotensi sebelum mengubah ClassSchedule.
    const existingEvent = await tx.outboxEvent.findUnique({
      where: {
        eventId: scheduleChangeEventId,
      },
      select: {
        eventType: true,
        payload: true,
      },
    });

    if (existingEvent) {
      const payload = existingEvent.payload as Prisma.JsonObject;

      if (
        existingEvent.eventType !== "SCHEDULE_CHANGE_REQUESTED" ||
        payload.requestHash !== requestHash ||
        typeof payload.classScheduleId !== "number"
      ) {
        throw new ScheduleChangePersistenceError(
          "IDEMPOTENCY_KEY_CONFLICT",
          "Idempotency-Key sudah digunakan untuk permintaan berbeda"
        );
      }

      return {
        outcome: "ALREADY_EXISTS",
        mentorId: mentor.id,
        classScheduleId: payload.classScheduleId,
        scheduleChangeEventId,
        oldSchedule: payload.oldSchedule
          ? payload.oldSchedule as unknown as MentorScheduleSnapshot
          : null,
        newSchedule: payload.newSchedule
          ? payload.newSchedule as unknown as MentorScheduleSnapshot
          : null,
      };
    }

    let oldSchedule: MentorScheduleSnapshot | null = null;
    let newSchedule: MentorScheduleSnapshot | null = null;
    let classScheduleId: number;
    let outcome: "CREATED" | "UPDATED" | "DELETED";

    if (input.action === "CREATE") {
      const data = normalizeMentorScheduleData(input.data);

      validateMentorScheduleData(data);

      await assertNoMentorScheduleConflict(
        tx,
        input.userId,
        data
      );

      const created = await tx.classschedule.create({
        data: {
          userId: input.userId,
          courseName: data.courseName,
          dayOfWeek: data.dayOfWeek,
          startTime: data.startTime,
          endTime: data.endTime,
          location: data.location ?? null,
        },
        select: mentorScheduleSelect,
      });

      newSchedule = toMentorScheduleSnapshot(created);
      classScheduleId = created.id;
      outcome = "CREATED";
    } else {
      const existingSchedule = await tx.classschedule.findFirst({
        where: {
          id: input.scheduleId,
          userId: input.userId,
        },
        select: mentorScheduleSelect,
      });

      if (!existingSchedule) {
        throw new ScheduleChangePersistenceError(
          "SCHEDULE_NOT_FOUND",
          "Jadwal tidak ditemukan atau bukan milik Pendamping"
        );
      }

      oldSchedule = toMentorScheduleSnapshot(existingSchedule);
      classScheduleId = existingSchedule.id;

      if (input.action === "UPDATE") {
        const merged: MentorScheduleData = {
          courseName:
            input.data.courseName ?? existingSchedule.courseName,
          dayOfWeek:
            input.data.dayOfWeek ?? existingSchedule.dayOfWeek,
          startTime:
            input.data.startTime ?? existingSchedule.startTime,
          endTime:
            input.data.endTime ?? existingSchedule.endTime,
          location:
            input.data.location !== undefined
              ? input.data.location
              : existingSchedule.location,
        };

        const data = normalizeMentorScheduleData(merged);

        validateMentorScheduleData(data);

        await assertNoMentorScheduleConflict(
          tx,
          input.userId,
          data,
          existingSchedule.id
        );

        const updated = await tx.classschedule.update({
          where: {
            id: existingSchedule.id,
          },
          data: {
            courseName: data.courseName,
            dayOfWeek: data.dayOfWeek,
            startTime: data.startTime,
            endTime: data.endTime,
            location: data.location ?? null,
          },
          select: mentorScheduleSelect,
        });

        newSchedule = toMentorScheduleSnapshot(updated);
        outcome = "UPDATED";
      } else {
        await tx.classschedule.delete({
          where: {
            id: existingSchedule.id,
          },
        });

        outcome = "DELETED";
      }
    }

    await createOutboxEventOnce(
      {
        eventId: scheduleChangeEventId,
        eventType: "SCHEDULE_CHANGE_REQUESTED",
        payload: {
          scheduleChangeEventId,
          requestHash,
          action: input.action,
          mentorId: mentor.id,
          userId: input.userId,
          classScheduleId,
          oldSchedule,
          newSchedule,
          changedAt: now.toISOString(),
        } as Prisma.InputJsonValue,
        scheduledAt: now,
      },
      tx
    );

    return {
      outcome,
      mentorId: mentor.id,
      classScheduleId,
      scheduleChangeEventId,
      oldSchedule,
      newSchedule,
    };
  }, {
    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  });
}