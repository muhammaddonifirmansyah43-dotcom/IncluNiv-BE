import prisma from "../../config/prisma";
import { Prisma } from "../../generated/prisma/client";
import { randomUUID } from "node:crypto";

// ======================================================
// TYPES
// ======================================================

export type CreateOutboxEventOnceInput = {
  eventId: string;
  eventType: string;
  payload: Prisma.InputJsonValue;
  scheduledAt?: Date | null;
};

export type CreateOutboxEventOnceResult = {
  outcome: "CREATED" | "ALREADY_EXISTS";
  id: string;
  eventId: string;
  scheduledAt: Date | null;
};

export type ClaimOutboxEventsInput = {
  limit: number;
  lockDurationMs: number;
  maxAttempts: number;
  eventTypes: string[];
  now?: Date;
};

export type ClaimedOutboxEvent = {
  id: string;
  eventId: string;
  eventType: string;
  payload: Prisma.JsonValue;
  claimToken: string;
  attemptCount: number;
  claimUntil: Date;
  scheduledAt: Date | null;
};

export type NotificationToCreate = {
  userId: number;
  title: string;
  body: string;
  type?: string | null;
  referenceId?: number | null;
};

export type CompleteOutboxEventInput = {
  eventId: string;
  claimToken: string;
  notifications: NotificationToCreate[];
  now?: Date;
};

export type CompleteOutboxEventResult =
  | { outcome: "COMPLETED" }
  | {
      outcome: "CANCELLED";
      reason:
        | "ASSIGNMENT_NOT_FOUND"
        | "ASSIGNMENT_NOT_ELIGIBLE";
    }
  | { outcome: "CLAIM_LOST" };

export type FailOutboxEventInput = {
  eventId: string;
  claimToken: string;
  decision:
    | {
        action: "RETRY";
        nextRetryAt: Date;
      }
    | {
        action: "FAILED";
      };
  errorCode: string;
  errorMessage?: string;
  now?: Date;
};

export type FailOutboxEventResult =
  | { outcome: "RETRY_SCHEDULED"; nextRetryAt: Date }
  | { outcome: "FAILED" }
  | { outcome: "CLAIM_LOST" };

export type OutboxPersistenceErrorCode =
  | "INVALID_OUTBOX_INPUT"
  | "OUTBOX_EVENT_ID_CONFLICT"
  | "INVALID_NOTIFICATION"
  | "EMPTY_NOTIFICATIONS_NOT_ALLOWED"
  | "INVALID_ASSIGNMENT_PAYLOAD"
  | "OUTBOX_UPDATE_CONFLICT";

export class OutboxPersistenceError extends Error {
  constructor(
    public readonly code: OutboxPersistenceErrorCode,
    message: string = code
  ) {
    super(message);
    this.name = "OutboxPersistenceError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ======================================================
// HELPERS
// ======================================================

function isPrismaError(error: unknown, code: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === code
  );
}

function isEventIdUniqueViolation(error: unknown): boolean {
  if (!isPrismaError(error, "P2002")) return false;

  const target = (
    error as Prisma.PrismaClientKnownRequestError & {
      meta?: { target?: unknown };
    }
  ).meta?.target;

  if (Array.isArray(target)) {
    return target.length === 1 && target[0] === "eventId";
  }

  return (
    target === "eventId" ||
    target === "OutboxEvent_eventId_key"
  );
}

function validDate(value: Date): boolean {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function sameJson(
  first: Prisma.JsonValue,
  second: Prisma.InputJsonValue
): boolean {
  return JSON.stringify(first) === JSON.stringify(second);
}

function assertEventIdentity(input: {
  eventId: string;
  eventType: string;
}): void {
  if (
    typeof input.eventId !== "string" ||
    !input.eventId.trim() ||
    input.eventId.length > 100 ||
    typeof input.eventType !== "string" ||
    !input.eventType.trim() ||
    input.eventType.length > 60
  ) {
    throw new OutboxPersistenceError(
      "INVALID_OUTBOX_INPUT",
      "Event ID atau event type tidak valid"
    );
  }
}

function parseAssignmentId(payload: Prisma.JsonValue): number {
  if (
    payload === null ||
    typeof payload !== "object" ||
    Array.isArray(payload)
  ) {
    throw new OutboxPersistenceError(
      "INVALID_ASSIGNMENT_PAYLOAD",
      "Payload ASSIGNMENT_UPCOMING harus berupa object"
    );
  }

  const assignmentId = (
    payload as Prisma.JsonObject
  ).assignmentId;

  if (
    typeof assignmentId !== "number" ||
    !Number.isInteger(assignmentId) ||
    assignmentId <= 0
  ) {
    throw new OutboxPersistenceError(
      "INVALID_ASSIGNMENT_PAYLOAD",
      "assignmentId harus berupa angka positif"
    );
  }

  return assignmentId;
}

function hasValidClaimUntil(
  value: Date | string | null,
  now: Date
): boolean {
  if (value === null) return false;

  const expiry = value instanceof Date
    ? value
    : new Date(value);

  return (
    !Number.isNaN(expiry.getTime()) &&
    expiry.getTime() > now.getTime()
  );
}

export function validateNotifications(
  eventType: string,
  notifications: NotificationToCreate[]
): void {
  if (!Array.isArray(notifications)) {
    throw new OutboxPersistenceError(
      "INVALID_NOTIFICATION",
      "Daftar Notification harus berupa array"
    );
  }

  if (
    eventType === "REPLACEMENT_STARTED" ||
    eventType === "SCHEDULE_CHANGE_REQUESTED"
  ) {
    if (notifications.length !== 0) {
      throw new OutboxPersistenceError(
        "INVALID_NOTIFICATION",
        `${eventType} tidak boleh menghasilkan Notification`
      );
    }
    return;
  }

  if (notifications.length === 0) {
    throw new OutboxPersistenceError(
      "EMPTY_NOTIFICATIONS_NOT_ALLOWED",
      "Event ini wajib memiliki minimal satu Notification"
    );
  }

  for (const item of notifications) {
    if (
      !Number.isInteger(item.userId) ||
      item.userId <= 0 ||
      typeof item.title !== "string" ||
      !item.title.trim() ||
      typeof item.body !== "string" ||
      !item.body.trim() ||
      (item.type != null &&
        (typeof item.type !== "string" || item.type.length > 50)) ||
      (item.referenceId != null &&
        (!Number.isInteger(item.referenceId) ||
          item.referenceId <= 0))
    ) {
      throw new OutboxPersistenceError(
        "INVALID_NOTIFICATION",
        "Data Notification tidak valid"
      );
    }
  }
}

// ======================================================
// 1. CREATE OUTBOX EVENT ONCE
// ======================================================

export async function createOutboxEventOnce(
  input: CreateOutboxEventOnceInput,
  tx: Prisma.TransactionClient = prisma
): Promise<CreateOutboxEventOnceResult> {
  assertEventIdentity(input);

  if (
    input.scheduledAt != null &&
    !validDate(input.scheduledAt)
  ) {
    throw new OutboxPersistenceError(
      "INVALID_OUTBOX_INPUT",
      "scheduledAt tidak valid"
    );
  }

  const existing = await tx.outboxEvent.findUnique({
    where: { eventId: input.eventId },
    select: {
      id: true,
      eventId: true,
      eventType: true,
      payload: true,
      scheduledAt: true,
    },
  });

  if (existing) {
    if (
      existing.eventType !== input.eventType ||
      !sameJson(existing.payload, input.payload)
    ) {
      throw new OutboxPersistenceError(
        "OUTBOX_EVENT_ID_CONFLICT",
        "Event ID telah digunakan dengan data berbeda"
      );
    }

    return {
      outcome: "ALREADY_EXISTS",
      id: existing.id,
      eventId: existing.eventId,
      scheduledAt: existing.scheduledAt,
    };
  }

  try {
    const created = await tx.outboxEvent.create({
      data: {
        eventId: input.eventId,
        eventType: input.eventType,
        payload: input.payload,
        scheduledAt: input.scheduledAt ?? null,
        status: "PENDING",
      },
      select: {
        id: true,
        eventId: true,
        scheduledAt: true,
      },
    });

    return {
      outcome: "CREATED",
      ...created,
    };
  } catch (error) {
    if (!isEventIdUniqueViolation(error)) throw error;

    const concurrentExisting = await tx.outboxEvent.findUnique({
      where: { eventId: input.eventId },
      select: {
        id: true,
        eventId: true,
        eventType: true,
        payload: true,
        scheduledAt: true,
      },
    });

    if (
      !concurrentExisting ||
      concurrentExisting.eventType !== input.eventType ||
      !sameJson(concurrentExisting.payload, input.payload)
    ) {
      throw new OutboxPersistenceError(
        "OUTBOX_EVENT_ID_CONFLICT",
        "Terjadi konflik pembuatan OutboxEvent"
      );
    }

    return {
      outcome: "ALREADY_EXISTS",
      id: concurrentExisting.id,
      eventId: concurrentExisting.eventId,
      scheduledAt: concurrentExisting.scheduledAt,
    };
  }
}

// ======================================================
// 2. CLAIM OUTBOX EVENTS
// ======================================================

export async function claimOutboxEvents(
  input: ClaimOutboxEventsInput
): Promise<ClaimedOutboxEvent[]> {
  if (
    !Number.isInteger(input.limit) ||
    input.limit <= 0 ||
    !Number.isInteger(input.lockDurationMs) ||
    input.lockDurationMs <= 0 ||
    !Number.isInteger(input.maxAttempts) ||
    input.maxAttempts <= 0
  ) {
    throw new OutboxPersistenceError(
      "INVALID_OUTBOX_INPUT",
      "Limit, lock duration, dan max attempts harus positif"
    );
  }

  if (
    !Array.isArray(input.eventTypes) ||
    input.eventTypes.length === 0 ||
    input.eventTypes.some(
      (eventType) =>
        typeof eventType !== "string" ||
        !eventType.trim() ||
        eventType.length > 60
    ) ||
    new Set(input.eventTypes).size !== input.eventTypes.length
  ) {
    throw new OutboxPersistenceError(
      "INVALID_OUTBOX_INPUT",
      "eventTypes harus berisi daftar event type unik yang valid"
    );
  }

  const now = input.now ?? new Date();

  if (!validDate(now)) {
    throw new OutboxPersistenceError(
      "INVALID_OUTBOX_INPUT",
      "Waktu claim tidak valid"
    );
  }

  const lockUntil = new Date(
    now.getTime() + input.lockDurationMs
  );

  return prisma.$transaction(async (tx) => {
    // Recovery: claim kedaluwarsa pada batas percobaan
    // maksimum menjadi FAILED tanpa claim baru.
    await tx.$executeRaw`
      UPDATE OutboxEvent
      SET
        status = 'FAILED',
        claimToken = NULL,
        claimUntil = NULL,
        nextRetryAt = NULL,
        lastError = COALESCE(lastError, 'MAX_ATTEMPTS_EXCEEDED'),
        updatedAt = ${now}
      WHERE
        eventType IN (${Prisma.join(input.eventTypes)})
        AND (
          eventType <> 'ASSIGNMENT_UPCOMING'
          OR EXISTS (
            SELECT 1
            FROM assignment AS a
            WHERE
              a.id = CAST(
                JSON_UNQUOTE(
                  JSON_EXTRACT(OutboxEvent.payload, '$.assignmentId')
                ) AS UNSIGNED
              )
              AND a.mentorId IS NOT NULL
              AND a.status NOT IN ('CANCELLED', 'UNFULFILLED')
          )
        )
        AND status = 'PROCESSING'
        AND (claimUntil IS NULL OR claimUntil <= ${now})
        AND attemptCount >= ${input.maxAttempts}
    `;

    // Locking read mencegah dua worker mengambil
    // event yang sama secara bersamaan.
    const candidates = await tx.$queryRaw<
      Array<{ id: string }>
    >`
      SELECT id
      FROM OutboxEvent
      WHERE
        eventType IN (${Prisma.join(input.eventTypes)})
        AND (
          eventType <> 'ASSIGNMENT_UPCOMING'
          OR EXISTS (
            SELECT 1
            FROM assignment AS a
            WHERE
              a.id = CAST(
                JSON_UNQUOTE(
                  JSON_EXTRACT(OutboxEvent.payload, '$.assignmentId')
                ) AS UNSIGNED
              )
              AND a.mentorId IS NOT NULL
              AND a.status NOT IN ('CANCELLED', 'UNFULFILLED')
          )
        )
        AND attemptCount < ${input.maxAttempts}
        AND (scheduledAt IS NULL OR scheduledAt <= ${now})
        AND (nextRetryAt IS NULL OR nextRetryAt <= ${now})
        AND (
          status IN ('PENDING', 'RETRY_WAIT')
          OR (
            status = 'PROCESSING'
            AND (claimUntil IS NULL OR claimUntil <= ${now})
          )
        )
      ORDER BY createdAt ASC, id ASC
      LIMIT ${input.limit}
      FOR UPDATE
    `;

    const tokens: string[] = [];

    for (const candidate of candidates) {
      const claimToken = randomUUID();

      const updated = await tx.outboxEvent.updateMany({
        where: {
          id: candidate.id,
          eventType: { in: input.eventTypes },
          attemptCount: { lt: input.maxAttempts },
          AND: [
            {
              OR: [
                { scheduledAt: null },
                { scheduledAt: { lte: now } },
              ],
            },
            {
              OR: [
                { nextRetryAt: null },
                { nextRetryAt: { lte: now } },
              ],
            },
            {
              OR: [
                { status: "PENDING" },
                { status: "RETRY_WAIT" },
                {
                  status: "PROCESSING",
                  OR: [
                    { claimUntil: null },
                    { claimUntil: { lte: now } },
                  ],
                },
              ],
            },
          ],
        },
        data: {
          status: "PROCESSING",
          claimToken,
          claimUntil: lockUntil,
          attemptCount: { increment: 1 },
          nextRetryAt: null,
        },
      });

      if (updated.count === 1) {
        tokens.push(claimToken);
      }
    }

    if (tokens.length === 0) return [];

    const rows = await tx.outboxEvent.findMany({
      where: {
        eventType: { in: input.eventTypes },
        claimToken: { in: tokens },
      },
      orderBy: [
        { createdAt: "asc" },
        { id: "asc" },
      ],
      select: {
        id: true,
        eventId: true,
        eventType: true,
        payload: true,
        claimToken: true,
        attemptCount: true,
        claimUntil: true,
        scheduledAt: true,
      },
    });

    return rows.flatMap((row) => {
      if (row.claimToken === null || row.claimUntil === null) {
        return [];
      }

      return [{
        ...row,
        claimToken: row.claimToken,
        claimUntil: row.claimUntil,
      }];
    });
  });
}

// ======================================================
// 3. COMPLETE OUTBOX EVENT
// ======================================================

export async function completeOutboxEvent(
  input: CompleteOutboxEventInput
): Promise<CompleteOutboxEventResult> {
  if (
    !input.eventId?.trim() ||
    input.eventId.length > 100 ||
    !input.claimToken?.trim()
  ) {
    throw new OutboxPersistenceError(
      "INVALID_OUTBOX_INPUT",
      "Event ID atau claim token tidak valid"
    );
  }

  const now = input.now ?? new Date();

  if (!validDate(now)) {
    throw new OutboxPersistenceError(
      "INVALID_OUTBOX_INPUT",
      "Waktu penyelesaian tidak valid"
    );
  }

  return prisma.$transaction(async (tx) => {
    const initial = await tx.outboxEvent.findUnique({
      where: { eventId: input.eventId },
      select: {
        eventType: true,
        payload: true,
      },
    });

    if (!initial) {
      return { outcome: "CLAIM_LOST" };
    }

    let assignmentValid = true;
    let cancellationReason:
      | "ASSIGNMENT_NOT_FOUND"
      | "ASSIGNMENT_NOT_ELIGIBLE" = "ASSIGNMENT_NOT_ELIGIBLE";

    // Lock order untuk ASSIGNMENT_UPCOMING:
    // Assignment terlebih dahulu, lalu OutboxEvent.
    if (initial.eventType === "ASSIGNMENT_UPCOMING") {
      const assignmentId = parseAssignmentId(initial.payload);

      const assignments = await tx.$queryRaw<
        Array<{
          id: number;
          mentorId: number | null;
          status: string;
        }>
      >`
        SELECT id, mentorId, status
        FROM assignment
        WHERE id = ${assignmentId}
        FOR UPDATE
      `;

      if (assignments.length === 0) {
        assignmentValid = false;
        cancellationReason = "ASSIGNMENT_NOT_FOUND";
      } else {
        const assignment = assignments[0];

        assignmentValid =
          assignment.mentorId !== null &&
          assignment.status !== "CANCELLED" &&
          assignment.status !== "UNFULFILLED";

        if (!assignmentValid) {
          cancellationReason = "ASSIGNMENT_NOT_ELIGIBLE";
        }
      }
    }

    const lockedEvents = await tx.$queryRaw<
      Array<{
        id: string;
        status: string;
        claimToken: string | null;
        claimUntil: Date | string | null;
        eventType: string;
      }>
    >`
      SELECT id, status, claimToken, claimUntil, eventType
      FROM OutboxEvent
      WHERE eventId = ${input.eventId}
      LIMIT 1
      FOR UPDATE
    `;

    if (lockedEvents.length === 0) {
      return { outcome: "CLAIM_LOST" };
    }

    const locked = lockedEvents[0];

    if (
      locked.status !== "PROCESSING" ||
      locked.claimToken !== input.claimToken ||
      !hasValidClaimUntil(locked.claimUntil, now)
    ) {
      return { outcome: "CLAIM_LOST" };
    }

    if (
      locked.eventType === "ASSIGNMENT_UPCOMING" &&
      !assignmentValid
    ) {
      const cancelled = await tx.outboxEvent.updateMany({
        where: {
          id: locked.id,
          status: "PROCESSING",
          claimToken: input.claimToken,
          claimUntil: { gt: now },
        },
        data: {
          status: "CANCELLED",
          claimToken: null,
          claimUntil: null,
          nextRetryAt: null,
          updatedAt: now,
        },
      });

      if (cancelled.count !== 1) {
        return { outcome: "CLAIM_LOST" };
      }

      return {
        outcome: "CANCELLED",
        reason: cancellationReason,
      };
    }

    validateNotifications(
      locked.eventType,
      input.notifications
    );

    // Unique (eventId, userId) menjamin idempotensi.
    // Upsert tidak menimpa Notification yang sudah ada.
    for (const notification of input.notifications) {
      await tx.notification.upsert({
        where: {
          eventId_userId: {
            eventId: input.eventId,
            userId: notification.userId,
          },
        },
        create: {
          eventId: input.eventId,
          userId: notification.userId,
          title: notification.title.trim(),
          body: notification.body.trim(),
          type: notification.type ?? null,
          referenceId: notification.referenceId ?? null,
        },
        update: {},
      });
    }

    const completed = await tx.outboxEvent.updateMany({
      where: {
        id: locked.id,
        status: "PROCESSING",
        claimToken: input.claimToken,
        claimUntil: { gt: now },
      },
      data: {
        status: "COMPLETED",
        processedAt: now,
        claimToken: null,
        claimUntil: null,
        nextRetryAt: null,
        lastError: null,
        updatedAt: now,
      },
    });

    if (completed.count !== 1) {
      throw new OutboxPersistenceError(
        "OUTBOX_UPDATE_CONFLICT",
        "OutboxEvent gagal diselesaikan secara atomik"
      );
    }

    return { outcome: "COMPLETED" };
  });
}

// ======================================================
// 4. FAIL OUTBOX EVENT
// ======================================================

export async function failOutboxEvent(
  input: FailOutboxEventInput
): Promise<FailOutboxEventResult> {
  if (
    !input.eventId?.trim() ||
    input.eventId.length > 100 ||
    !input.claimToken?.trim() ||
    !input.errorCode?.trim()
  ) {
    throw new OutboxPersistenceError(
      "INVALID_OUTBOX_INPUT",
      "Event ID, claim token, dan error code wajib valid"
    );
  }

  const now = input.now ?? new Date();

  if (!validDate(now)) {
    throw new OutboxPersistenceError(
      "INVALID_OUTBOX_INPUT",
      "Waktu kegagalan tidak valid"
    );
  }

  if (
    input.decision.action === "RETRY" &&
    (!validDate(input.decision.nextRetryAt) ||
      input.decision.nextRetryAt.getTime() <= now.getTime())
  ) {
    throw new OutboxPersistenceError(
      "INVALID_OUTBOX_INPUT",
      "nextRetryAt harus berupa waktu valid di masa depan"
    );
  }

  const lastError = (
    input.errorCode +
    (input.errorMessage ? `: ${input.errorMessage}` : "")
  ).slice(0, 60000);

  return prisma.$transaction(async (tx) => {
    const lockedEvents = await tx.$queryRaw<
      Array<{
        id: string;
        status: string;
        claimToken: string | null;
        claimUntil: Date | string | null;
      }>
    >`
      SELECT id, status, claimToken, claimUntil
      FROM OutboxEvent
      WHERE eventId = ${input.eventId}
      LIMIT 1
      FOR UPDATE
    `;

    if (lockedEvents.length === 0) {
      return { outcome: "CLAIM_LOST" };
    }

    const locked = lockedEvents[0];

    if (
      locked.status !== "PROCESSING" ||
      locked.claimToken !== input.claimToken ||
      !hasValidClaimUntil(locked.claimUntil, now)
    ) {
      return { outcome: "CLAIM_LOST" };
    }

    if (input.decision.action === "RETRY") {
      await tx.outboxEvent.update({
        where: { id: locked.id },
        data: {
          status: "RETRY_WAIT",
          nextRetryAt: input.decision.nextRetryAt,
          claimToken: null,
          claimUntil: null,
          lastError,
          updatedAt: now,
        },
      });

      return {
        outcome: "RETRY_SCHEDULED",
        nextRetryAt: input.decision.nextRetryAt,
      };
    }

    await tx.outboxEvent.update({
      where: { id: locked.id },
      data: {
        status: "FAILED",
        nextRetryAt: null,
        claimToken: null,
        claimUntil: null,
        lastError,
        updatedAt: now,
      },
    });

    return { outcome: "FAILED" };
  });
}