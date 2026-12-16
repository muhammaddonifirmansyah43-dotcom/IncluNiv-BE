export const SCHEDULE_CHANGE_EVENT_TYPE =
  "SCHEDULE_CHANGE_REQUESTED";

export interface MentorScheduleSnapshot {
  id: number;
  userId?: number;
  semesterId?: number | null;
  courseName: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  location: string | null;
}

export interface ScheduleChangeRequestedPayload {
  scheduleChangeEventId: string;
  requestHash?: string;
  mentorId: number;
  userId?: number;
  classScheduleId: number;
  action: "CREATED" | "UPDATED" | "DELETED";
  before: MentorScheduleSnapshot | null;
  after: MentorScheduleSnapshot | null;
  changedAt: string;
}

export interface ClaimedScheduleChangeEvent {
  id: string;
  eventId: string;
  eventType: string;
  payload: unknown;
  claimToken: string;
  attemptCount: number;
  claimUntil: Date;
  scheduledAt: Date | null;
  nextRetryAt: Date | null;
}

export interface ActivityConflictAssignmentCandidate {
  assignmentId: number;
  mentorId: number;
  startAt: Date;
  endAt: Date;
  status: "PENDING" | "ACCEPTED" | "ONGOING";
}

export type CreateActivityConflictReplacementResult =
  | {
      outcome: "CREATED";
      replacementProcessId: string;
      assignmentId: number;
      triggerEventId: string;
      nextRetryAt: null;
    }
  | {
      outcome: "ALREADY_EXISTS";
      replacementProcessId: string;
      assignmentId: number;
      triggerEventId: string;
      nextRetryAt: Date | null;
    }
  | {
      outcome: "DEFERRED";
      replacementProcessId: string;
      assignmentId: number;
      triggerEventId: string;
      nextRetryAt: Date;
    }
  | {
      outcome: "SUPERSEDED";
      replacementProcessId: string | null;
      assignmentId: number;
      triggerEventId: string;
    };

export interface ClaimOutboxEventsInput {
  limit: number;
  lockDurationMs: number;
  maxAttempts: number;
  eventTypes: string[];
  now?: Date;
}

export type CompleteOutboxEventResult =
  | { outcome: "COMPLETED" }
  | {
      outcome: "CANCELLED";
      reason:
        | "ASSIGNMENT_NOT_FOUND"
        | "ASSIGNMENT_NOT_ELIGIBLE";
    }
  | { outcome: "CLAIM_LOST" };

export type FailOutboxEventResult =
  | {
      outcome: "RETRY_SCHEDULED";
      nextRetryAt: Date;
    }
  | { outcome: "FAILED" }
  | { outcome: "CLAIM_LOST" };

export interface ScheduleChangePersistence {
  claimOutboxEvents(
    input: ClaimOutboxEventsInput,
  ): Promise<ClaimedScheduleChangeEvent[]>;

  getActivityConflictAssignmentCandidates(input: {
    mentorId: number;
    changedAt: Date;
    schedule: MentorScheduleSnapshot;
  }): Promise<ActivityConflictAssignmentCandidate[]>;

  createActivityConflictReplacementProcessOnce(input: {
    assignmentId: number;
    mentorId: number;
    scheduleChangeEventId: string;
    changedAt: Date;
    schedule: MentorScheduleSnapshot;
  }): Promise<CreateActivityConflictReplacementResult>;

  completeOutboxEvent(input: {
    eventId: string;
    claimToken: string;
    notifications: [];
    now?: Date;
  }): Promise<CompleteOutboxEventResult>;

  failOutboxEvent(input: {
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
    errorMessage: string;
    now?: Date;
  }): Promise<FailOutboxEventResult>;
}

export interface ScheduleChangeProcessorOptions {
  now?: Date;
  clock?: () => Date;
  limit?: number;
  lockDurationMs?: number;
  maxAttempts?: number;
  retryIntervalMs?: number;
}

export interface ScheduleChangeProcessorResult {
  status: "COMPLETED";
  claimedEvents: number;
  completedEvents: number;
  cancelledEvents: number;
  claimLostEvents: number;
  retriedEvents: number;
  failedEvents: number;
  deletedEvents: number;
  candidates: number;
  created: number;
  alreadyExists: number;
  deferred: number;
  superseded: number;
  errors: string[];
}

export const DEFAULT_SCHEDULE_CHANGE_LIMIT = 1;
export const DEFAULT_SCHEDULE_CHANGE_LOCK_DURATION_MS = 60_000;
export const DEFAULT_SCHEDULE_CHANGE_MAX_ATTEMPTS = 5;
export const DEFAULT_SCHEDULE_CHANGE_RETRY_INTERVAL_MS = 60_000;

class InvalidScheduleChangeEventError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidScheduleChangeEventError";
  }
}

class OutboxClaimLeaseExpiredError extends Error {
  constructor(eventId: string) {
    super(`Lease Outbox sudah kedaluwarsa: ${eventId}`);
    this.name = "OutboxClaimLeaseExpiredError";
  }
}

class OutboxClaimLostError extends Error {
  constructor(eventId: string) {
    super(`Ownership claim Outbox sudah hilang: ${eventId}`);
    this.name = "OutboxClaimLostError";
  }
}

function assertClaimLeaseValid(
  event: ClaimedScheduleChangeEvent,
  getCurrentTime: () => Date,
): void {
  const currentTime = getCurrentTime();

  if (
    Number.isNaN(currentTime.getTime()) ||
    event.claimUntil.getTime() <= currentTime.getTime()
  ) {
    throw new OutboxClaimLeaseExpiredError(event.eventId);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isPositiveInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

function parseScheduleSnapshot(
  value: unknown,
  fieldName: string,
  expectedId: number,
  fallbackUserId?: number,
): MentorScheduleSnapshot {
  if (!isRecord(value)) {
    throw new InvalidScheduleChangeEventError(
      `${fieldName} harus berupa objek jadwal`,
    );
  }

  const {
    id,
    userId,
    semesterId,
    courseName,
    dayOfWeek,
    startTime,
    endTime,
    location,
  } = value;

  if (id !== expectedId) {
    throw new InvalidScheduleChangeEventError(
      `${fieldName}.id tidak sesuai dengan classScheduleId`,
    );
  }

  if (
    typeof courseName !== "string" ||
    !courseName.trim() ||
    !Number.isInteger(dayOfWeek) ||
    typeof dayOfWeek !== "number" ||
    dayOfWeek < 1 ||
    dayOfWeek > 5
  ) {
    throw new InvalidScheduleChangeEventError(
      `${fieldName} memiliki identitas jadwal yang tidak valid`,
    );
  }

  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

  if (
    typeof startTime !== "string" ||
    typeof endTime !== "string" ||
    !timePattern.test(startTime) ||
    !timePattern.test(endTime) ||
    startTime >= endTime
  ) {
    throw new InvalidScheduleChangeEventError(
      `${fieldName} memiliki rentang waktu yang tidak valid`,
    );
  }

  let parsedLocation: string | null;

  if (location === null) {
    parsedLocation = null;
  } else if (typeof location === "string") {
    parsedLocation = location;
  } else {
    throw new InvalidScheduleChangeEventError(
      `${fieldName}.location harus berupa string atau null`,
    );
  }

  const resolvedUserId = isPositiveInteger(userId)
    ? userId
    : fallbackUserId;

  const resolvedSemesterId: number | null | undefined =
    semesterId === null
      ? null
      : isPositiveInteger(semesterId)
        ? semesterId
        : undefined;

  return {
    id,
    ...(resolvedUserId !== undefined ? { userId: resolvedUserId } : {}),
    ...(resolvedSemesterId !== undefined
      ? { semesterId: resolvedSemesterId }
      : {}),
    courseName,
    dayOfWeek,
    startTime,
    endTime,
    location: parsedLocation,
  };
}

function normalizeScheduleChangeAction(
  action: unknown,
): "CREATED" | "UPDATED" | "DELETED" {
  switch (action) {
    case "CREATE":
    case "CREATED":
      return "CREATED";
    case "UPDATE":
    case "UPDATED":
      return "UPDATED";
    case "DELETE":
    case "DELETED":
      return "DELETED";
    default:
      throw new InvalidScheduleChangeEventError(
        "Action Schedule Change tidak dikenal",
      );
  }
}

export function parseScheduleChangePayload(
  value: unknown,
): ScheduleChangeRequestedPayload {
  if (!isRecord(value)) {
    throw new InvalidScheduleChangeEventError(
      "Payload Schedule Change harus berupa objek",
    );
  }

  const {
    scheduleChangeEventId,
    requestHash,
    mentorId,
    userId,
    classScheduleId,
    action: rawAction,
    changedAt,
  } = value;

  const rawBefore =
    value.before !== undefined ? value.before : value.oldSchedule;
  const rawAfter =
    value.after !== undefined ? value.after : value.newSchedule;

  if (
    typeof scheduleChangeEventId !== "string" ||
    !scheduleChangeEventId.trim() ||
    !scheduleChangeEventId.startsWith("SC:") ||
    scheduleChangeEventId.length > 80
  ) {
    throw new InvalidScheduleChangeEventError(
      "scheduleChangeEventId tidak valid",
    );
  }

  if (
    !isPositiveInteger(mentorId) ||
    !isPositiveInteger(classScheduleId)
  ) {
    throw new InvalidScheduleChangeEventError(
      "mentorId atau classScheduleId tidak valid",
    );
  }

  const action = normalizeScheduleChangeAction(rawAction);

  if (
    typeof changedAt !== "string" ||
    Number.isNaN(new Date(changedAt).getTime())
  ) {
    throw new InvalidScheduleChangeEventError(
      "changedAt tidak valid",
    );
  }

  const fallbackUserId = isPositiveInteger(userId) ? userId : undefined;
  let parsedBefore: MentorScheduleSnapshot | null = null;
  let parsedAfter: MentorScheduleSnapshot | null = null;

  if (action === "CREATED") {
    if (rawBefore !== null || rawAfter === null || rawAfter === undefined) {
      throw new InvalidScheduleChangeEventError(
        "Event CREATED harus memiliki before null dan after terisi",
      );
    }

    parsedAfter = parseScheduleSnapshot(
      rawAfter,
      "after",
      classScheduleId,
      fallbackUserId,
    );
  } else if (action === "UPDATED") {
    if (
      rawBefore === null ||
      rawBefore === undefined ||
      rawAfter === null ||
      rawAfter === undefined
    ) {
      throw new InvalidScheduleChangeEventError(
        "Event UPDATED harus memiliki before dan after",
      );
    }

    parsedBefore = parseScheduleSnapshot(
      rawBefore,
      "before",
      classScheduleId,
      fallbackUserId,
    );

    parsedAfter = parseScheduleSnapshot(
      rawAfter,
      "after",
      classScheduleId,
      fallbackUserId,
    );
  } else {
    if (rawBefore === null || rawBefore === undefined || rawAfter !== null) {
      throw new InvalidScheduleChangeEventError(
        "Event DELETED harus memiliki before dan after null",
      );
    }

    parsedBefore = parseScheduleSnapshot(
      rawBefore,
      "before",
      classScheduleId,
      fallbackUserId,
    );
  }

  return {
    scheduleChangeEventId,
    ...(typeof requestHash === "string" ? { requestHash } : {}),
    mentorId,
    ...(fallbackUserId !== undefined ? { userId: fallbackUserId } : {}),
    classScheduleId,
    action,
    before: parsedBefore,
    after: parsedAfter,
    changedAt,
  };
}

function validateProcessorOptions(
  options: ScheduleChangeProcessorOptions,
) {
  const positiveValues = [
    ["limit", options.limit],
    ["lockDurationMs", options.lockDurationMs],
    ["maxAttempts", options.maxAttempts],
    ["retryIntervalMs", options.retryIntervalMs],
  ] as const;

  for (const [name, value] of positiveValues) {
    if (
      value !== undefined &&
      (!Number.isInteger(value) || value <= 0)
    ) {
      throw new Error(
        `${name} harus berupa bilangan bulat positif`,
      );
    }
  }

  if (
    options.now !== undefined &&
    Number.isNaN(options.now.getTime())
  ) {
    throw new Error("Waktu pemrosesan tidak valid");
  }
}

/**
 * Memproses Outbox Event SCHEDULE_CHANGE_REQUESTED.
 *
 * Processor tidak melakukan query Prisma secara langsung.
 * Query kandidat, validasi konflik terkini, pembuatan
 * ReplacementProcess, claim, dan perubahan status database
 * menjadi tanggung jawab Persistence.
 */
export async function runScheduleChangeProcessor(
  persistence: ScheduleChangePersistence,
  options: ScheduleChangeProcessorOptions = {},
): Promise<ScheduleChangeProcessorResult> {
  validateProcessorOptions(options);

  const now = options.now ?? new Date();
  const getCurrentTime = options.clock ?? (() => (options.now ? new Date(options.now) : new Date()));

  const limit =
    options.limit ?? DEFAULT_SCHEDULE_CHANGE_LIMIT;
  const lockDurationMs =
    options.lockDurationMs ??
    DEFAULT_SCHEDULE_CHANGE_LOCK_DURATION_MS;
  const maxAttempts =
    options.maxAttempts ??
    DEFAULT_SCHEDULE_CHANGE_MAX_ATTEMPTS;
  const retryIntervalMs =
    options.retryIntervalMs ??
    DEFAULT_SCHEDULE_CHANGE_RETRY_INTERVAL_MS;

  const events = await persistence.claimOutboxEvents({
    limit,
    lockDurationMs,
    maxAttempts,
    eventTypes: [SCHEDULE_CHANGE_EVENT_TYPE],
    now,
  });

  let completedEvents = 0;
  let cancelledEvents = 0;
  let claimLostEvents = 0;
  let retriedEvents = 0;
  let failedEvents = 0;
  let deletedEvents = 0;
  let candidatesCount = 0;
  let created = 0;
  let alreadyExists = 0;
  let deferred = 0;
  let superseded = 0;

  const errors: string[] = [];

  for (const event of events) {
    try {
      if (event.eventType !== SCHEDULE_CHANGE_EVENT_TYPE) {
        throw new InvalidScheduleChangeEventError(
          `Event type tidak sesuai: ${event.eventType}`,
        );
      }

      if (
        typeof event.eventId !== "string" ||
        typeof event.claimToken !== "string" ||
        !event.claimToken ||
        !Number.isInteger(event.attemptCount) ||
        event.attemptCount <= 0 ||
        !(event.claimUntil instanceof Date) ||
        Number.isNaN(event.claimUntil.getTime())
      ) {
        throw new InvalidScheduleChangeEventError(
          "Metadata claim Outbox tidak valid",
        );
      }

      const payload = parseScheduleChangePayload(event.payload);

      if (event.eventId !== payload.scheduleChangeEventId) {
        throw new InvalidScheduleChangeEventError(
          "eventId tidak sesuai dengan scheduleChangeEventId",
        );
      }

      if (payload.action === "DELETED") {
        assertClaimLeaseValid(event, getCurrentTime);

        const completeResult = await persistence.completeOutboxEvent({
          eventId: event.eventId,
          claimToken: event.claimToken,
          notifications: [],
          now: getCurrentTime(),
        });

        if (completeResult.outcome === "CLAIM_LOST") {
          claimLostEvents++;
        } else if (completeResult.outcome === "CANCELLED") {
          cancelledEvents++;
        } else {
          completedEvents++;
          deletedEvents++;
        }
        continue;
      }

      const schedule = payload.after;

      if (!schedule) {
        throw new InvalidScheduleChangeEventError(
          "Snapshot after diperlukan untuk event CREATE atau UPDATE",
        );
      }

      assertClaimLeaseValid(event, getCurrentTime);

      const candidates =
        await persistence.getActivityConflictAssignmentCandidates({
          mentorId: payload.mentorId,
          changedAt: new Date(payload.changedAt),
          schedule,
        });

      const seenAssignmentIds = new Set<number>();

      candidatesCount += candidates.length;

      for (const candidate of candidates) {
        assertClaimLeaseValid(event, getCurrentTime);

        if (
          !isPositiveInteger(candidate.assignmentId) ||
          candidate.mentorId !== payload.mentorId ||
          !["PENDING", "ACCEPTED", "ONGOING"].includes(
            candidate.status,
          ) ||
          !(candidate.startAt instanceof Date) ||
          !(candidate.endAt instanceof Date) ||
          Number.isNaN(candidate.startAt.getTime()) ||
          Number.isNaN(candidate.endAt.getTime()) ||
          candidate.startAt >= candidate.endAt
        ) {
          throw new Error(
            `Data kandidat Assignment ${candidate.assignmentId} tidak valid`,
          );
        }

        if (seenAssignmentIds.has(candidate.assignmentId)) {
          throw new Error(
            `Kandidat Assignment duplikat: ${candidate.assignmentId}`,
          );
        }

        seenAssignmentIds.add(candidate.assignmentId);

        const result =
          await persistence.createActivityConflictReplacementProcessOnce({
            assignmentId: candidate.assignmentId,
            mentorId: payload.mentorId,
            scheduleChangeEventId: payload.scheduleChangeEventId,
            changedAt: new Date(payload.changedAt),
            schedule,
          });

        const expectedTriggerEventId =
          `ACTIVITY_CONFLICT:${payload.scheduleChangeEventId}:${candidate.assignmentId}`;

        if (
          result.assignmentId !== candidate.assignmentId
        ) {
          throw new Error(
            `Assignment ID hasil Persistence tidak sesuai: ${candidate.assignmentId}`,
          );
        }

        if (result.triggerEventId !== expectedTriggerEventId) {
          throw new Error(
            `Trigger Event ID tidak sesuai untuk Assignment ${candidate.assignmentId}`,
          );
        }

        if (
          result.outcome !== "SUPERSEDED" &&
          (typeof result.replacementProcessId !== "string" ||
            !result.replacementProcessId.trim())
        ) {
          throw new Error(
            `ReplacementProcess ID tidak valid untuk Assignment ${candidate.assignmentId}`,
          );
        }

        if (
          result.outcome === "DEFERRED" &&
          (!(result.nextRetryAt instanceof Date) ||
            Number.isNaN(result.nextRetryAt.getTime()))
        ) {
          throw new Error(
            `Waktu retry DEFERRED tidak valid untuk Assignment ${candidate.assignmentId}`,
          );
        }

        if (
          result.outcome === "CREATED" &&
          result.nextRetryAt !== null
        ) {
          throw new Error(
            `CREATED tidak boleh memiliki nextRetryAt untuk Assignment ${candidate.assignmentId}`,
          );
        }

        switch (result.outcome) {
          case "CREATED":
            created++;
            break;

          case "ALREADY_EXISTS":
            alreadyExists++;
            break;

          case "DEFERRED":
            deferred++;
            break;

          case "SUPERSEDED":
            superseded++;
            break;

          default:
            throw new Error(
              `Outcome Replacement tidak dikenal untuk Assignment ${candidate.assignmentId}`,
            );
        }
      }

      // Semua kandidat sudah memiliki hasil durable.
      // DEFERRED juga dianggap durable karena ReplacementProcess
      // telah disimpan dengan nextRetryAt oleh Persistence.
      assertClaimLeaseValid(event, getCurrentTime);

      const completeResult = await persistence.completeOutboxEvent({
        eventId: event.eventId,
        claimToken: event.claimToken,
        notifications: [],
        now: getCurrentTime(),
      });

      if (completeResult.outcome === "CLAIM_LOST") {
        claimLostEvents++;
      } else if (completeResult.outcome === "CANCELLED") {
        cancelledEvents++;
      } else {
        completedEvents++;
      }
    } catch (error) {
      if (
        error instanceof OutboxClaimLeaseExpiredError ||
        error instanceof OutboxClaimLostError
      ) {
        // Worker sudah kehilangan kepemilikan claim; jangan mengubah
        // status Outbox event agar tidak menimpa proses worker lain.
        claimLostEvents++;
        continue;
      }

      const message =
        error instanceof Error ? error.message : String(error);

      const permanentlyInvalid =
        error instanceof InvalidScheduleChangeEventError;

      const attemptsExhausted =
        event.attemptCount >= maxAttempts;

      const shouldFailPermanently =
        permanentlyInvalid || attemptsExhausted;

      const failureNow = getCurrentTime();

      try {
        const failResult = await persistence.failOutboxEvent({
          eventId: event.eventId,
          claimToken: event.claimToken,
          decision: shouldFailPermanently
            ? { action: "FAILED" }
            : {
                action: "RETRY",
                nextRetryAt: new Date(
                  failureNow.getTime() + retryIntervalMs,
                ),
              },
          errorCode: permanentlyInvalid
            ? "INVALID_SCHEDULE_CHANGE_EVENT"
            : "SCHEDULE_CHANGE_PROCESSING_FAILED",
          errorMessage: message,
          now: failureNow,
        });

        if (failResult.outcome === "CLAIM_LOST") {
          claimLostEvents++;
        } else if (
          shouldFailPermanently ||
          failResult.outcome === "FAILED"
        ) {
          failedEvents++;
        } else {
          retriedEvents++;
        }
      } catch (failError) {
        failedEvents++;

        const failMessage =
          failError instanceof Error
            ? failError.message
            : String(failError);

        errors.push(
          `Gagal memperbarui status Outbox ${event.eventId}: ${failMessage}`,
        );
      }

      errors.push(
        `Schedule Change Event ${event.eventId}: ${message}`,
      );
    }
  }

  return {
    status: "COMPLETED",
    claimedEvents: events.length,
    completedEvents,
    cancelledEvents,
    claimLostEvents,
    retriedEvents,
    failedEvents,
    deletedEvents,
    candidates: candidatesCount,
    created,
    alreadyExists,
    deferred,
    superseded,
    errors,
  };
}










