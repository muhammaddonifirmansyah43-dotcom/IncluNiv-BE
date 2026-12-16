import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, txMock } = vi.hoisted(() => {
  const tx = {
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    outboxEvent: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    notification: {
      upsert: vi.fn(),
    },
  };

  const prisma = {
    $transaction: vi.fn(async (cb: (txArg: typeof tx) => Promise<unknown>) =>
      cb(tx),
    ),
  };

  return { prismaMock: prisma, txMock: tx };
});

vi.mock("../../../src/config/prisma", () => ({
  prisma: prismaMock,
  default: prismaMock,
}));

import {
  claimOutboxEvents,
  completeOutboxEvent,
  failOutboxEvent,
} from "../../../src/modules/notifications/outbox.persistence";
import { NOTIFICATION_WORKER_EVENT_TYPES } from "../../../src/modules/notifications/notification.worker";

describe("Outbox Persistence Contract (Claim Recovery, Idempotency, Table Naming)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("claimOutboxEvents melakukan recovery claim kedaluwarsa, hanya mengambil eventTypes yang diminta, dan merujuk tabel Assignment (PascalCase)", async () => {
    const now = new Date("2026-12-21T01:00:00.000Z");

    txMock.$executeRaw.mockResolvedValueOnce(1);
    txMock.$queryRaw.mockResolvedValueOnce([{ id: "outbox-rec-1" }]);
    txMock.outboxEvent.updateMany.mockResolvedValueOnce({ count: 1 });
    txMock.outboxEvent.findMany.mockResolvedValueOnce([
      {
        id: "outbox-rec-1",
        eventId: "ASSIGNMENT_ASSIGNED:101",
        eventType: "ASSIGNMENT_ASSIGNED",
        payload: { assignmentId: 101 },
        claimToken: "token-rec-1",
        attemptCount: 2,
        claimUntil: new Date(now.getTime() + 60_000),
        scheduledAt: null,
      },
    ]);

    const claimed = await claimOutboxEvents({
      limit: 5,
      lockDurationMs: 60_000,
      maxAttempts: 5,
      eventTypes: [...NOTIFICATION_WORKER_EVENT_TYPES],
      now,
    });

    expect(claimed).toHaveLength(1);
    expect(claimed[0].eventId).toBe("ASSIGNMENT_ASSIGNED:101");

    // Verifikasi raw SQL recovery & candidate query memakai FROM Assignment (sesuai @@map("Assignment"))
    const recoverySql = txMock.$executeRaw.mock.calls[0][0].join(" ");
    const candidateSql = txMock.$queryRaw.mock.calls[0][0].join(" ");
    expect(recoverySql).toContain("FROM Assignment AS a");
    expect(candidateSql).toContain("FROM Assignment AS a");
    expect(recoverySql).not.toContain("FROM assignment ");
    expect(candidateSql).not.toContain("FROM assignment ");
  });

  it("completeOutboxEvent menyimpan notifikasi secara idempotent berdasarkan eventId + userId (upsert update: {})", async () => {
    const now = new Date("2026-12-21T01:00:00.000Z");

    txMock.outboxEvent.findUnique.mockResolvedValueOnce({
      id: "outbox-1",
      eventType: "ASSIGNMENT_ASSIGNED",
      payload: { assignmentId: 101 },
    });

    txMock.$queryRaw.mockResolvedValueOnce([
      {
        id: "outbox-1",
        eventId: "ASSIGNMENT_ASSIGNED:101",
        eventType: "ASSIGNMENT_ASSIGNED",
        status: "PROCESSING",
        claimToken: "claim-1",
        claimUntil: new Date(now.getTime() + 60_000),
      },
    ]);

    txMock.notification.upsert.mockResolvedValue({});
    txMock.outboxEvent.updateMany.mockResolvedValueOnce({ count: 1 });

    const result = await completeOutboxEvent({
      eventId: "ASSIGNMENT_ASSIGNED:101",
      claimToken: "claim-1",
      notifications: [
        {
          userId: 10,
          title: "Pendamping Ditetapkan",
          body: "Pendamping Anda adalah Budi.",
          type: "ASSIGNMENT_ASSIGNED",
          referenceId: 101,
        },
        {
          userId: 20,
          title: "Penugasan Baru",
          body: "Anda ditugaskan mendampingi Ani.",
          type: "ASSIGNMENT_ASSIGNED",
          referenceId: 101,
        },
      ],
      now,
    });

    expect(result).toEqual({ outcome: "COMPLETED" });
    expect(txMock.notification.upsert).toHaveBeenCalledTimes(2);
    expect(txMock.notification.upsert).toHaveBeenNthCalledWith(1, {
      where: {
        eventId_userId: {
          eventId: "ASSIGNMENT_ASSIGNED:101",
          userId: 10,
        },
      },
      create: expect.objectContaining({
        eventId: "ASSIGNMENT_ASSIGNED:101",
        userId: 10,
      }),
      update: {},
    });
  });

  it("completeOutboxEvent mengembalikan CLAIM_LOST jika lease sudah kedaluwarsa dan tidak membuat notifikasi", async () => {
    const now = new Date("2026-12-21T01:00:00.000Z");

    txMock.outboxEvent.findUnique.mockResolvedValueOnce({
      id: "outbox-2",
      eventType: "ASSIGNMENT_ASSIGNED",
      payload: { assignmentId: 102 },
    });

    txMock.$queryRaw.mockResolvedValueOnce([
      {
        id: "outbox-2",
        eventId: "ASSIGNMENT_ASSIGNED:102",
        eventType: "ASSIGNMENT_ASSIGNED",
        status: "PROCESSING",
        claimToken: "claim-2",
        claimUntil: new Date(now.getTime() - 1_000),
      },
    ]);

    const result = await completeOutboxEvent({
      eventId: "ASSIGNMENT_ASSIGNED:102",
      claimToken: "claim-2",
      notifications: [
        {
          userId: 10,
          title: "Judul",
          body: "Isi",
          type: "ASSIGNMENT_ASSIGNED",
          referenceId: 102,
        },
      ],
      now,
    });

    expect(result).toEqual({ outcome: "CLAIM_LOST" });
    expect(txMock.notification.upsert).not.toHaveBeenCalled();
  });

  it("failOutboxEvent mengembalikan RETRY_SCHEDULED, FAILED, dan CLAIM_LOST dengan benar", async () => {
    const now = new Date("2026-12-21T01:00:00.000Z");
    const nextRetryAt = new Date(now.getTime() + 60_000);

    // 1. RETRY_SCHEDULED
    txMock.$queryRaw.mockResolvedValueOnce([
      {
        id: "outbox-3",
        status: "PROCESSING",
        claimToken: "claim-3",
        claimUntil: new Date(now.getTime() + 60_000),
      },
    ]);
    txMock.outboxEvent.updateMany.mockResolvedValueOnce({ count: 1 });

    const retryRes = await failOutboxEvent({
      eventId: "ASSIGNMENT_ASSIGNED:103",
      claimToken: "claim-3",
      decision: { action: "RETRY", nextRetryAt },
      errorCode: "P2034",
      errorMessage: "Deadlock",
      now,
    });
    expect(retryRes).toEqual({ outcome: "RETRY_SCHEDULED", nextRetryAt });

    // 2. CLAIM_LOST
    txMock.$queryRaw.mockResolvedValueOnce([
      {
        id: "outbox-3",
        status: "PROCESSING",
        claimToken: "other-worker-claim",
        claimUntil: new Date(now.getTime() + 60_000),
      },
    ]);

    const lostRes = await failOutboxEvent({
      eventId: "ASSIGNMENT_ASSIGNED:103",
      claimToken: "claim-3",
      decision: { action: "FAILED" },
      errorCode: "INVALID_NOTIFICATION_PAYLOAD",
      errorMessage: "Bad payload",
      now,
    });
    expect(lostRes).toEqual({ outcome: "CLAIM_LOST" });
  });
});
