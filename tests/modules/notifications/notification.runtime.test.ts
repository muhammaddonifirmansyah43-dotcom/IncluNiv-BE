import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  createNotificationWorkerPersistence,
  createNotificationWorkerRunner,
  startNotificationWorkerRuntime,
} from "../../../src/modules/notifications/notification.runtime";
import { NOTIFICATION_WORKER_EVENT_TYPES } from "../../../src/modules/notifications/notification.worker";
import { calculateNotificationRetry } from "../../../src/modules/notifications/notification.retry";

const { outboxMock } = vi.hoisted(() => ({
  outboxMock: {
    claimOutboxEvents: vi.fn(),
    completeOutboxEvent: vi.fn(),
    failOutboxEvent: vi.fn(),
  },
}));

vi.mock("../../../src/modules/notifications/outbox.persistence", () => outboxMock);

describe("Notification Runtime Wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("menghubungkan worker persistence ke outbox.persistence dan hanya mengambil event Notification (bukan SCHEDULE_CHANGE_REQUESTED)", async () => {
    const persistence = createNotificationWorkerPersistence();
    expect(persistence.claimOutboxEvents).toBe(outboxMock.claimOutboxEvents);
    expect(persistence.completeOutboxEvent).toBe(outboxMock.completeOutboxEvent);
    expect(persistence.failOutboxEvent).toBe(outboxMock.failOutboxEvent);

    expect(NOTIFICATION_WORKER_EVENT_TYPES).not.toContain(
      "SCHEDULE_CHANGE_REQUESTED",
    );

    outboxMock.claimOutboxEvents.mockResolvedValueOnce([]);

    const runner = createNotificationWorkerRunner({ limit: 10 });
    const result = await runner();

    expect(result.claimed).toBe(0);
    expect(outboxMock.claimOutboxEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        limit: 10,
        eventTypes: NOTIFICATION_WORKER_EVENT_TYPES,
      }),
    );
  });

  it("memastikan retry policy mengikuti interval 1m, 5m, 15m, 1h dan FAILED pada percobaan ke-5", () => {
    const base = new Date("2026-12-21T00:00:00.000Z");

    expect(calculateNotificationRetry(1, base)).toMatchObject({
      action: "RETRY",
      nextRetryAt: new Date(base.getTime() + 60_000),
    });
    expect(calculateNotificationRetry(2, base)).toMatchObject({
      action: "RETRY",
      nextRetryAt: new Date(base.getTime() + 5 * 60_000),
    });
    expect(calculateNotificationRetry(3, base)).toMatchObject({
      action: "RETRY",
      nextRetryAt: new Date(base.getTime() + 15 * 60_000),
    });
    expect(calculateNotificationRetry(4, base)).toMatchObject({
      action: "RETRY",
      nextRetryAt: new Date(base.getTime() + 60 * 60_000),
    });
    expect(calculateNotificationRetry(5, base)).toMatchObject({
      action: "FAILED",
    });
  });

  it("dapat memulai dan menghentikan startNotificationWorkerRuntime tanpa error", () => {
    const stop = startNotificationWorkerRuntime({
      pollIntervalMs: 60_000,
      runImmediately: false,
    });

    expect(typeof stop).toBe("function");
    stop();
  });

  it("menjadwalkan retry saat terjadi transient error Prisma (P2034) dan langsung FAILED pada percobaan ke-5", async () => {
    const now = new Date("2026-12-21T01:00:00.000Z");
    const validPayload = {
      assignmentId: 101,
      recipients: [
        {
          userId: 10,
          templateKey: "ASSIGNMENT_ASSIGNED_STUDENT",
          data: {
            mentorName: "Budi",
          },
        },
        {
          userId: 20,
          templateKey: "ASSIGNMENT_ASSIGNED_MENTOR",
          data: {
            studentName: "Ani",
          },
        },
      ],
    };

    // Percobaan ke-1: deadlock Prisma P2034 -> RETRY (+1 menit)
    outboxMock.claimOutboxEvents.mockResolvedValueOnce([
      {
        id: "outbox-1",
        eventId: "ASSIGNMENT_ASSIGNED:101",
        eventType: "ASSIGNMENT_ASSIGNED",
        payload: validPayload,
        claimToken: "claim-1",
        attemptCount: 1,
        claimUntil: new Date(now.getTime() + 60_000),
        scheduledAt: null,
      },
    ]);
    outboxMock.completeOutboxEvent.mockRejectedValueOnce(
      Object.assign(new Error("Transaction deadlock"), { code: "P2034" }),
    );
    outboxMock.failOutboxEvent.mockResolvedValueOnce({
      outcome: "RETRY_SCHEDULED",
      nextRetryAt: new Date(now.getTime() + 60_000),
    });

    const runner = createNotificationWorkerRunner({ now });
    const firstResult = await runner();

    expect(firstResult.retryScheduled).toBe(1);
    expect(firstResult.failed).toBe(0);
    expect(outboxMock.failOutboxEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "ASSIGNMENT_ASSIGNED:101",
        claimToken: "claim-1",
        decision: {
          action: "RETRY",
          nextRetryAt: new Date(now.getTime() + 60_000),
        },
        errorCode: "P2034",
      }),
    );

    // Percobaan ke-5: pool timeout P2024 -> retry exhausted -> FAILED
    outboxMock.claimOutboxEvents.mockResolvedValueOnce([
      {
        id: "outbox-1",
        eventId: "ASSIGNMENT_ASSIGNED:101",
        eventType: "ASSIGNMENT_ASSIGNED",
        payload: validPayload,
        claimToken: "claim-5",
        attemptCount: 5,
        claimUntil: new Date(now.getTime() + 60_000),
        scheduledAt: null,
      },
    ]);
    outboxMock.completeOutboxEvent.mockRejectedValueOnce(
      Object.assign(new Error("Pool timeout"), { code: "P2024" }),
    );
    outboxMock.failOutboxEvent.mockResolvedValueOnce({
      outcome: "FAILED",
    });

    const fifthResult = await runner();
    expect(fifthResult.failed).toBe(1);
    expect(fifthResult.retryScheduled).toBe(0);
    expect(outboxMock.failOutboxEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({
        eventId: "ASSIGNMENT_ASSIGNED:101",
        claimToken: "claim-5",
        decision: { action: "FAILED" },
        errorCode: "P2024",
      }),
    );
  });

  it("menandai payload invalid (permanent error) langsung FAILED tanpa retry", async () => {
    const now = new Date("2026-12-21T01:00:00.000Z");

    outboxMock.claimOutboxEvents.mockResolvedValueOnce([
      {
        id: "outbox-bad",
        eventId: "ASSIGNMENT_ASSIGNED:999",
        eventType: "ASSIGNMENT_ASSIGNED",
        payload: { invalid: true },
        claimToken: "claim-bad",
        attemptCount: 1,
        claimUntil: new Date(now.getTime() + 60_000),
        scheduledAt: null,
      },
    ]);
    outboxMock.failOutboxEvent.mockResolvedValueOnce({
      outcome: "FAILED",
    });

    const runner = createNotificationWorkerRunner({ now });
    const result = await runner();

    expect(result.failed).toBe(1);
    expect(result.retryScheduled).toBe(0);
    expect(outboxMock.completeOutboxEvent).not.toHaveBeenCalled();
    expect(outboxMock.failOutboxEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "ASSIGNMENT_ASSIGNED:999",
        claimToken: "claim-bad",
        decision: { action: "FAILED" },
        errorCode: "INVALID_NOTIFICATION_PAYLOAD",
      }),
    );
  });
});
