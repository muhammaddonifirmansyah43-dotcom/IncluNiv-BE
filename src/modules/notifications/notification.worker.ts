import {
  classifyNotificationError,
} from "./notification.error-classifier";

import {
  calculateNotificationRetry,
  MAX_NOTIFICATION_ATTEMPTS,
} from "./notification.retry";

import {
  dispatchNotificationEvent,
} from "./notification.dispatcher";

import {
  validateNotificationWorkerEvent,
} from "./notification.validator";

import type {
  NotificationDraft,
  NotificationOutboxEventType,
} from "./notification.types";

// ==========================================================
// OUTBOX PERSISTENCE CONTRACT
// ==========================================================

export interface NotificationClaimedOutboxEvent {
  id: string;
  eventId: string;
  eventType: string;
  payload: unknown;
  claimToken: string;
  attemptCount: number;
  claimUntil: Date;
  scheduledAt: Date | null;
}

export interface NotificationToCreate {
  userId: number;
  title: string;
  body: string;
  type?: string | null;
  referenceId?: number | null;
}

export interface NotificationCompleteInput {
  eventId: string;
  claimToken: string;
  notifications: NotificationToCreate[];
  now?: Date;
}

export type NotificationCompleteResult =
  | { outcome: "COMPLETED" }
  | {
      outcome: "CANCELLED";
      reason:
        | "ASSIGNMENT_NOT_FOUND"
        | "ASSIGNMENT_NOT_ELIGIBLE";
    }
  | { outcome: "CLAIM_LOST" };

export type NotificationFailureDecision =
  | {
      action: "RETRY";
      nextRetryAt: Date;
    }
  | {
      action: "FAILED";
    };

export interface NotificationFailInput {
  eventId: string;
  claimToken: string;
  decision: NotificationFailureDecision;
  errorCode: string;
  errorMessage?: string;
  now?: Date;
}

export type NotificationFailResult =
  | {
      outcome: "RETRY_SCHEDULED";
      nextRetryAt: Date;
    }
  | { outcome: "FAILED" }
  | { outcome: "CLAIM_LOST" };

export interface NotificationWorkerPersistence {
  claimOutboxEvents(input: {
    limit: number;
    lockDurationMs: number;
    maxAttempts: number;
    eventTypes: string[];
    now?: Date;
  }): Promise<NotificationClaimedOutboxEvent[]>;

  completeOutboxEvent(
    input: NotificationCompleteInput
  ): Promise<NotificationCompleteResult>;

  failOutboxEvent(
    input: NotificationFailInput
  ): Promise<NotificationFailResult>;
}

// ==========================================================
// WORKER CONFIGURATION
// ==========================================================

export interface NotificationWorkerOptions {
  limit: number;
  lockDurationMs: number;
  now?: Date;
}

export const NOTIFICATION_WORKER_EVENT_TYPES: NotificationOutboxEventType[] = [
  "PERMISSION_SUBMITTED",
  "REPLACEMENT_STARTED",
  "REPLACEMENT_COMPLETED",
  "REPLACEMENT_UNFULFILLED",
  "ASSIGNMENT_ASSIGNED",
  "ASSIGNMENT_UNFULFILLED",
  "ASSIGNMENT_STARTED",
  "ASSIGNMENT_ATTENDANCE_UNCONFIRMED",
  "ASSIGNMENT_UPCOMING",
];

// ==========================================================
// WORKER RESULT
// ==========================================================

export type NotificationWorkerEventResult =
  | {
      eventId: string;
      outcome: "COMPLETED";
    }
  | {
      eventId: string;
      outcome: "CANCELLED";
      reason:
        | "ASSIGNMENT_NOT_FOUND"
        | "ASSIGNMENT_NOT_ELIGIBLE";
    }
  | {
      eventId: string;
      outcome: "CLAIM_LOST";
    }
  | {
      eventId: string;
      outcome: "RETRY_SCHEDULED";
      nextRetryAt: Date;
    }
  | {
      eventId: string;
      outcome: "FAILED";
    }
  | {
      eventId: string;
      outcome: "PERSISTENCE_ERROR";
      phase: "COMPLETE" | "FAIL";
    };

export interface NotificationWorkerRunResult {
  claimed: number;
  completed: number;
  cancelled: number;
  claimLost: number;
  retryScheduled: number;
  failed: number;
  persistenceErrors: number;
  events: NotificationWorkerEventResult[];
}

// ==========================================================
// ERROR HELPERS
// ==========================================================

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  return "Terjadi kesalahan yang tidak diketahui saat memproses Notification.";
}

// ==========================================================
// FAILURE HANDLER
// ==========================================================

async function handleProcessingFailure(
  event: NotificationClaimedOutboxEvent,
  persistence: NotificationWorkerPersistence,
  error: unknown,
  now?: Date
): Promise<NotificationWorkerEventResult> {
  const classification = classifyNotificationError(error);
  const failedAt = now ?? new Date();
  const errorMessage = getErrorMessage(error);

  let decision: NotificationFailureDecision = {
    action: "FAILED",
  };

  let errorCode =
    classification.errorCode ?? classification.reason;

  if (classification.category === "TRANSIENT") {
    try {
      const retryDecision = calculateNotificationRetry(
        event.attemptCount,
        failedAt
      );

      decision =
        retryDecision.action === "RETRY"
          ? {
              action: "RETRY",
              nextRetryAt: retryDecision.nextRetryAt,
            }
          : {
              action: "FAILED",
            };
    } catch {
      // Claim dengan attemptCount tidak valid tidak boleh
      // menghasilkan retry yang tidak terkontrol.
      decision = {
        action: "FAILED",
      };

      errorCode = "INVALID_NOTIFICATION_ATTEMPT_COUNT";
    }
  }

  try {
    const result = await persistence.failOutboxEvent({
      eventId: event.eventId,
      claimToken: event.claimToken,
      decision,
      errorCode,
      errorMessage,
      ...(now ? { now } : {}),
    });

    if (result.outcome === "CLAIM_LOST") {
      return {
        eventId: event.eventId,
        outcome: "CLAIM_LOST",
      };
    }

    if (result.outcome === "RETRY_SCHEDULED") {
      return {
        eventId: event.eventId,
        outcome: "RETRY_SCHEDULED",
        nextRetryAt: result.nextRetryAt,
      };
    }

    return {
      eventId: event.eventId,
      outcome: "FAILED",
    };
  } catch {
    // Jangan melakukan operasi Persistence kedua secara
    // otomatis. Expired claim akan ditangani oleh recovery.
    return {
      eventId: event.eventId,
      outcome: "PERSISTENCE_ERROR",
      phase: "FAIL",
    };
  }
}

// ==========================================================
// SINGLE EVENT PROCESSOR
// ==========================================================

async function processClaimedEvent(
  event: NotificationClaimedOutboxEvent,
  persistence: NotificationWorkerPersistence,
  now?: Date
): Promise<NotificationWorkerEventResult> {
  let drafts: NotificationDraft[];

  try {
    const validatedEvent = validateNotificationWorkerEvent({
      eventType: event.eventType,
      payload: event.payload,
    });

    drafts = dispatchNotificationEvent(validatedEvent);
  } catch (error) {
    return handleProcessingFailure(
      event,
      persistence,
      error,
      now
    );
  }

  try {
    const result = await persistence.completeOutboxEvent({
      eventId: event.eventId,
      claimToken: event.claimToken,
      notifications: drafts,
      ...(now ? { now } : {}),
    });

    if (result.outcome === "CLAIM_LOST") {
      return {
        eventId: event.eventId,
        outcome: "CLAIM_LOST",
      };
    }

    if (result.outcome === "CANCELLED") {
      return {
        eventId: event.eventId,
        outcome: "CANCELLED",
        reason: result.reason,
      };
    }

    return {
      eventId: event.eventId,
      outcome: "COMPLETED",
    };
  } catch (error) {
    // Gunakan claimToken yang sama untuk memastikan apakah
    // transaksi sebelumnya sudah berhasil atau belum.
    return handleProcessingFailure(
      event,
      persistence,
      error,
      now
    );
  }
}

// ==========================================================
// PUBLIC WORKER
// ==========================================================

export async function runNotificationWorker(
  persistence: NotificationWorkerPersistence,
  options: NotificationWorkerOptions
): Promise<NotificationWorkerRunResult> {
  if (
    !Number.isInteger(options.limit) ||
    options.limit < 1
  ) {
    throw new RangeError(
      "limit harus berupa bilangan bulat minimal 1."
    );
  }

  if (
    !Number.isInteger(options.lockDurationMs) ||
    options.lockDurationMs < 1
  ) {
    throw new RangeError(
      "lockDurationMs harus berupa bilangan bulat positif."
    );
  }

  if (
    options.now !== undefined &&
    (!(options.now instanceof Date) ||
      Number.isNaN(options.now.getTime()))
  ) {
    throw new RangeError("now harus berupa tanggal yang valid.");
  }

  const claimedEvents = await persistence.claimOutboxEvents({
    limit: options.limit,
    lockDurationMs: options.lockDurationMs,
    maxAttempts: MAX_NOTIFICATION_ATTEMPTS,
    eventTypes: [...NOTIFICATION_WORKER_EVENT_TYPES],
    ...(options.now ? { now: options.now } : {}),
  });

  // Event yang sudah diklaim diproses secara paralel.
  // Setiap event mempunyai claimToken sendiri.
  const events = await Promise.all(
    claimedEvents.map((event) =>
      processClaimedEvent(
        event,
        persistence,
        options.now
      )
    )
  );

  return {
    claimed: claimedEvents.length,
    completed: events.filter(
      (event) => event.outcome === "COMPLETED"
    ).length,
    cancelled: events.filter(
      (event) => event.outcome === "CANCELLED"
    ).length,
    claimLost: events.filter(
      (event) => event.outcome === "CLAIM_LOST"
    ).length,
    retryScheduled: events.filter(
      (event) => event.outcome === "RETRY_SCHEDULED"
    ).length,
    failed: events.filter(
      (event) => event.outcome === "FAILED"
    ).length,
    persistenceErrors: events.filter(
      (event) => event.outcome === "PERSISTENCE_ERROR"
    ).length,
    events,
  };
}
