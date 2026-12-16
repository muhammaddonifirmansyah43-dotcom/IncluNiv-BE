import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  assignMentorToAssignment,
  finalizeInitialMatchingWithoutMentor,
  getAvailableMentorCandidates,
  InitialMatchingPersistenceError,
} from "../../../src/modules/assignments/initial-matching.persistence";
import { createInitialMatchingPersistenceAdapter } from "../../../src/modules/scheduling/workers/initial-matching.persistence.adapter";
import { runInitialMatchingWorker } from "../../../src/modules/scheduling/workers/initial-matching.worker";

const { prismaMock, txMock } = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    mentor: {
      findUnique: vi.fn(),
    },
    student: {
      findUnique: vi.fn(),
    },
    user: {
      findFirst: vi.fn(),
    },
    assignment: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    initialMatchingProcess: {
      updateMany: vi.fn(),
    },
    outboxEvent: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
  };

  const prisma = {
    mentor: {
      findMany: vi.fn(),
    },
    assignment: {
      findMany: vi.fn(),
    },
    initialMatchingProcess: {
      findUnique: vi.fn(),
    },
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

vi.mock("../../../src/modules/notifications/outbox.persistence", () => ({
  createOutboxEventOnce: vi.fn(async () => ({
    outcome: "CREATED",
    id: "outbox-1",
    eventId: "ASSIGNMENT_ASSIGNED:101",
    scheduledAt: null,
  })),
}));

describe("Initial Matching Persistence & Adapter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getAvailableMentorCandidates()", () => {
    it("memilih kandidat tanpa konflik jadwal Jakarta dan tanpa konflik assignment aktif (tanpa filter skill/active)", async () => {
      // Senin 2026-12-21 09:00-11:00 WIB = 02:00-04:00 UTC
      const startAt = new Date("2026-12-21T02:00:00.000Z");
      const endAt = new Date("2026-12-21T04:00:00.000Z");

      prismaMock.mentor.findMany.mockResolvedValue([
        {
          id: 1,
          user: {
            classschedule: [
              // Senin 08:30-09:30 -> bentrok
              { dayOfWeek: 1, startTime: "08:30", endTime: "09:30" },
            ],
          },
        },
        {
          id: 2,
          user: {
            classschedule: [
              // Selasa 09:00-11:00 -> beda hari, aman
              { dayOfWeek: 2, startTime: "09:00", endTime: "11:00" },
            ],
          },
        },
        {
          id: 3,
          user: {
            classschedule: [
              // Senin 11:00-12:00 -> tepat setelah selesai, aman
              { dayOfWeek: 1, startTime: "11:00", endTime: "12:00" },
            ],
          },
        },
        {
          id: 4,
          user: {
            classschedule: [],
          },
        },
      ]);

      // Mentor 2 punya assignment aktif yang bentrok
      prismaMock.assignment.findMany.mockResolvedValue([{ mentorId: 2 }]);

      const result = await getAvailableMentorCandidates({
        assignmentId: 101,
        startAt,
        endAt,
      });

      expect(result).toEqual([{ mentorId: 3 }, { mentorId: 4 }]);
      expect(prismaMock.assignment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: { in: ["PENDING", "ACCEPTED", "ONGOING"] },
            id: { not: 101 },
          }),
        }),
      );
    });
  });

  describe("assignMentorToAssignment() in-transaction revalidation", () => {
    it("menolak penetapan jika kandidat ternyata memiliki konflik jadwal saat transaksi berlangsung", async () => {
      const now = new Date("2026-12-21T01:00:00.000Z"); // 08:00 WIB
      const startAt = new Date("2026-12-21T02:00:00.000Z"); // 09:00 WIB (Senin)
      const endAt = new Date("2026-12-21T04:00:00.000Z"); // 11:00 WIB

      txMock.$queryRaw
        .mockResolvedValueOnce([
          {
            id: "proc-1",
            assignmentId: 101,
            status: "PROCESSING",
            processLockToken: "token-1",
            processLockUntil: new Date("2026-12-21T01:05:00.000Z"),
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 101,
            studentId: 10,
            mentorId: null,
            startAt,
            endAt,
            status: "PENDING",
          },
        ]);

      // findUnique #1 (cek mentor ada + nama) + findUnique #2 (revalidasi dalam transaksi)
      txMock.mentor.findUnique
        .mockResolvedValueOnce({
          id: 5,
          userId: 205,
          user: { fullName: "Mentor Lima" },
        })
        .mockResolvedValueOnce({
          id: 5,
          user: {
            classschedule: [
              { dayOfWeek: 1, startTime: "09:30", endTime: "10:30" },
            ],
          },
        });
      txMock.student.findUnique.mockResolvedValueOnce({
        id: 10,
        userId: 110,
        user: { fullName: "Mahasiswa Sepuluh" },
      });

      await expect(
        assignMentorToAssignment({
          assignmentId: 101,
          mentorId: 5,
          processLockToken: "token-1",
          now,
        }),
      ).rejects.toMatchObject({
        code: "MENTOR_NOT_AVAILABLE",
      });

      expect(txMock.assignment.updateMany).not.toHaveBeenCalled();
    });

    it("menolak penetapan jika kandidat memiliki assignment aktif yang bertabrakan", async () => {
      const now = new Date("2026-12-21T01:00:00.000Z");
      const startAt = new Date("2026-12-21T02:00:00.000Z");
      const endAt = new Date("2026-12-21T04:00:00.000Z");

      txMock.$queryRaw
        .mockResolvedValueOnce([
          {
            id: "proc-1",
            assignmentId: 101,
            status: "PROCESSING",
            processLockToken: "token-1",
            processLockUntil: new Date("2026-12-21T01:05:00.000Z"),
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 101,
            studentId: 10,
            mentorId: null,
            startAt,
            endAt,
            status: "PENDING",
          },
        ]);

      txMock.mentor.findUnique
        .mockResolvedValueOnce({
          id: 5,
          userId: 205,
          user: { fullName: "Mentor Lima" },
        })
        .mockResolvedValueOnce({
          id: 5,
          user: { classschedule: [] },
        });
      txMock.student.findUnique.mockResolvedValueOnce({
        id: 10,
        userId: 110,
        user: { fullName: "Mahasiswa Sepuluh" },
      });

      txMock.assignment.findFirst.mockResolvedValueOnce({ id: 999 });

      await expect(
        assignMentorToAssignment({
          assignmentId: 101,
          mentorId: 5,
          processLockToken: "token-1",
          now,
        }),
      ).rejects.toMatchObject({
        code: "MENTOR_NOT_AVAILABLE",
      });

      expect(txMock.assignment.updateMany).not.toHaveBeenCalled();
    });

    it("menetapkan mentor dengan status Assignment tetap PENDING dan proses menjadi COMPLETED", async () => {
      const now = new Date("2026-12-21T01:00:00.000Z");
      const startAt = new Date("2026-12-21T02:00:00.000Z");
      const endAt = new Date("2026-12-21T04:00:00.000Z");

      txMock.$queryRaw
        .mockResolvedValueOnce([
          {
            id: "proc-1",
            assignmentId: 101,
            status: "PROCESSING",
            processLockToken: "token-1",
            processLockUntil: new Date("2026-12-21T01:05:00.000Z"),
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 101,
            studentId: 10,
            mentorId: null,
            startAt,
            endAt,
            status: "PENDING",
          },
        ]);

      txMock.mentor.findUnique
        .mockResolvedValueOnce({
          id: 5,
          userId: 205,
          user: { fullName: "Mentor Lima" },
        })
        .mockResolvedValueOnce({
          id: 5,
          user: { classschedule: [] },
        });
      txMock.student.findUnique.mockResolvedValueOnce({
        id: 10,
        userId: 110,
        user: { fullName: "Mahasiswa Sepuluh" },
      });

      txMock.assignment.findFirst.mockResolvedValueOnce(null);
      txMock.assignment.updateMany.mockResolvedValueOnce({ count: 1 });
      txMock.initialMatchingProcess.updateMany.mockResolvedValueOnce({
        count: 1,
      });

      const outcome = await assignMentorToAssignment({
        assignmentId: 101,
        mentorId: 5,
        processLockToken: "token-1",
        now,
      });

      expect(outcome).toEqual({
        outcome: "ASSIGNED",
        processId: "proc-1",
        assignmentId: 101,
        mentorId: 5,
        eventId: "ASSIGNMENT_ASSIGNED:101",
      });

      // Status Assignment tetap PENDING (tidak diubah ke ACCEPTED)
      expect(txMock.assignment.updateMany).toHaveBeenCalledWith({
        where: {
          id: 101,
          mentorId: null,
          status: "PENDING",
        },
        data: {
          mentorId: 5,
          mentorAcceptedAt: null,
        },
      });
    });

    it("memfinalisasi UNFULFILLED dengan unfulfilledReason NO_MENTOR_AVAILABLE saat H-15", async () => {
      const now = new Date("2026-12-21T01:45:00.000Z");
      const startAt = new Date("2026-12-21T02:00:00.000Z");

      txMock.$queryRaw
        .mockResolvedValueOnce([
          {
            id: "proc-1",
            assignmentId: 101,
            status: "PROCESSING",
            processLockToken: "token-1",
            processLockUntil: new Date("2026-12-21T01:50:00.000Z"),
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 101,
            studentId: 10,
            mentorId: null,
            startAt,
            status: "PENDING",
          },
        ]);

      txMock.assignment.updateMany.mockResolvedValueOnce({ count: 1 });
      txMock.initialMatchingProcess.updateMany.mockResolvedValueOnce({
        count: 1,
      });
      txMock.student.findUnique.mockResolvedValueOnce({
        id: 10,
        userId: 110,
        user: { fullName: "Mahasiswa Sepuluh" },
      });
      txMock.user.findFirst.mockResolvedValueOnce({ id: 9001 });

      const result = await finalizeInitialMatchingWithoutMentor({
        assignmentId: 101,
        processLockToken: "token-1",
        now,
      });

      expect(result).toEqual({
        outcome: "UNFULFILLED",
        processId: "proc-1",
        assignmentId: 101,
        reason: "NO_MENTOR_AVAILABLE",
        eventId: "ASSIGNMENT_UNFULFILLED:101",
      });

      expect(txMock.assignment.updateMany).toHaveBeenCalledWith({
        where: {
          id: 101,
          mentorId: null,
          status: "PENDING",
        },
        data: {
          status: "UNFULFILLED",
          unfulfilledReason: "NO_MENTOR_AVAILABLE",
        },
      });
    });
  });

  describe("createInitialMatchingPersistenceAdapter() + runInitialMatchingWorker()", () => {
    it("menerjemahkan due, claim berbasis processId, candidate selection, dan assign", async () => {
      const now = new Date("2026-12-21T01:00:00.000Z");
      const startAt = new Date("2026-12-21T02:00:00.000Z");
      const endAt = new Date("2026-12-21T04:00:00.000Z");

      const mockFns = {
        getDueInitialMatchingAssignments: vi.fn(async () => [
          {
            processId: "proc-1",
            assignmentId: 101,
            processStatus: "PENDING" as const,
            nextRetryAt: null,
            processLockUntil: null,
            studentId: 10,
            classScheduleId: 20,
            occurrenceDate: new Date("2026-12-21T00:00:00.000Z"),
            startAt,
            endAt,
            location: "Ruang A",
            assignmentStatus: "PENDING",
          },
        ]),
        claimInitialMatching: vi.fn(async () => ({
          processId: "proc-1",
          assignmentId: 101,
          processLockToken: "lock-1",
          processLockUntil: new Date(now.getTime() + 60_000),
          cutoffReached: false,
        })),
        getAvailableMentorCandidates: vi.fn(async () => [{ mentorId: 7 }]),
        scheduleInitialMatchingRetry: vi.fn(),
        assignMentorToAssignment: vi.fn(async () => ({
          outcome: "ASSIGNED" as const,
          processId: "proc-1",
          assignmentId: 101,
          mentorId: 7,
          eventId: "ASSIGNMENT_ASSIGNED:101",
        })),
        finalizeInitialMatchingWithoutMentor: vi.fn(),
        releaseInitialMatchingClaim: vi.fn(),
        findProcessById: vi.fn(async () => ({
          id: "proc-1",
          assignmentId: 101,
          assignment: {
            id: 101,
            studentId: 10,
            classScheduleId: 20,
            occurrenceDate: new Date("2026-12-21T00:00:00.000Z"),
            startAt,
            endAt,
            location: "Ruang A",
          },
        })),
      };

      const adapter = createInitialMatchingPersistenceAdapter(mockFns, {
        lockDurationMs: 60_000,
        now: () => now,
      });

      const result = await runInitialMatchingWorker(adapter, { now });

      expect(result).toEqual({
        status: "COMPLETED",
        totalDue: 1,
        claimed: 1,
        assigned: 1,
        alreadyAssigned: 0,
        retryScheduled: 0,
        unfulfilled: 0,
        skipped: 0,
        failed: 0,
        errors: [],
      });

      expect(mockFns.claimInitialMatching).toHaveBeenCalledWith({
        assignmentId: 101,
        lockDurationMs: 60_000,
        now,
      });
      expect(mockFns.assignMentorToAssignment).toHaveBeenCalledWith({
        assignmentId: 101,
        mentorId: 7,
        processLockToken: "lock-1",
        now,
      });
    });

    it("menjadwalkan retry sebelum H-15 dan memfinalisasi UNFULFILLED saat H-15", async () => {
      const startAt = new Date("2026-12-21T02:00:00.000Z");
      const endAt = new Date("2026-12-21T04:00:00.000Z");

      const mockFns = {
        getDueInitialMatchingAssignments: vi.fn(async () => [
          {
            processId: "proc-retry",
            assignmentId: 102,
            processStatus: "PENDING" as const,
            nextRetryAt: null,
            processLockUntil: null,
            studentId: 10,
            classScheduleId: 21,
            occurrenceDate: new Date("2026-12-21T00:00:00.000Z"),
            startAt,
            endAt,
            location: null,
            assignmentStatus: "PENDING",
          },
        ]),
        claimInitialMatching: vi.fn(async () => ({
          processId: "proc-retry",
          assignmentId: 102,
          processLockToken: "lock-2",
          processLockUntil: new Date("2026-12-21T01:30:00.000Z"),
          cutoffReached: false,
        })),
        getAvailableMentorCandidates: vi.fn(async () => []),
        scheduleInitialMatchingRetry: vi.fn(async () => ({
          outcome: "RETRY_SCHEDULED" as const,
          processId: "proc-retry",
          assignmentId: 102,
          nextRetryAt: new Date("2026-12-21T01:30:00.000Z"),
        })),
        assignMentorToAssignment: vi.fn(),
        finalizeInitialMatchingWithoutMentor: vi.fn(async () => ({
          outcome: "UNFULFILLED" as const,
          processId: "proc-retry",
          assignmentId: 102,
          reason: "NO_MENTOR_AVAILABLE" as const,
          eventId: "ASSIGNMENT_UNFULFILLED:102",
        })),
        releaseInitialMatchingClaim: vi.fn(),
        findProcessById: vi.fn(async () => ({
          id: "proc-retry",
          assignmentId: 102,
          assignment: {
            id: 102,
            studentId: 10,
            classScheduleId: 21,
            occurrenceDate: new Date("2026-12-21T00:00:00.000Z"),
            startAt,
            endAt,
            location: null,
          },
        })),
      };

      // Sebelum H-15 (01:00 UTC = H-60 menit)
      const beforeCutoff = new Date("2026-12-21T01:00:00.000Z");
      const adapterBefore = createInitialMatchingPersistenceAdapter(mockFns, {
        now: () => beforeCutoff,
      });

      const retryRes = await runInitialMatchingWorker(adapterBefore, {
        now: beforeCutoff,
      });
      expect(retryRes.retryScheduled).toBe(1);
      expect(mockFns.scheduleInitialMatchingRetry).toHaveBeenCalledTimes(1);

      // Tepat H-15 (01:45 UTC)
      const atCutoff = new Date("2026-12-21T01:45:00.000Z");
      const adapterAtCutoff = createInitialMatchingPersistenceAdapter(mockFns, {
        now: () => atCutoff,
      });

      const cutoffRes = await runInitialMatchingWorker(adapterAtCutoff, {
        now: atCutoff,
      });
      expect(cutoffRes.unfulfilled).toBe(1);
      expect(mockFns.finalizeInitialMatchingWithoutMentor).toHaveBeenCalledTimes(1);
    });

    it("menjadwalkan retry jika assign ditolak karena MENTOR_NOT_AVAILABLE dan tetap meneruskan now worker ke persistence", async () => {
      const now = new Date("2026-12-21T01:00:00.000Z");
      const startAt = new Date("2026-12-21T02:00:00.000Z");
      const endAt = new Date("2026-12-21T04:00:00.000Z");

      const mockFns = {
        getDueInitialMatchingAssignments: vi.fn(async () => [
          {
            processId: "proc-race",
            assignmentId: 103,
            processStatus: "PENDING" as const,
            nextRetryAt: null,
            processLockUntil: null,
            studentId: 10,
            classScheduleId: 22,
            occurrenceDate: new Date("2026-12-21T00:00:00.000Z"),
            startAt,
            endAt,
            location: null,
            assignmentStatus: "PENDING",
          },
        ]),
        claimInitialMatching: vi.fn(async () => ({
          processId: "proc-race",
          assignmentId: 103,
          processLockToken: "lock-race",
          processLockUntil: new Date(now.getTime() + 60_000),
          cutoffReached: false,
        })),
        getAvailableMentorCandidates: vi.fn(async () => [{ mentorId: 9 }]),
        scheduleInitialMatchingRetry: vi.fn(async () => ({
          outcome: "RETRY_SCHEDULED" as const,
          processId: "proc-race",
          assignmentId: 103,
          nextRetryAt: new Date(now.getTime() + 30 * 60_000),
        })),
        assignMentorToAssignment: vi.fn(async () => {
          throw new InitialMatchingPersistenceError(
            "MENTOR_NOT_AVAILABLE",
            "Bentrok saat transaksi",
          );
        }),
        finalizeInitialMatchingWithoutMentor: vi.fn(),
        releaseInitialMatchingClaim: vi.fn(async () => ({
          outcome: "RELEASED" as const,
          assignmentId: 103,
        })),
        findProcessById: vi.fn(async () => ({
          id: "proc-race",
          assignmentId: 103,
          assignment: {
            id: 103,
            studentId: 10,
            classScheduleId: 22,
            occurrenceDate: new Date("2026-12-21T00:00:00.000Z"),
            startAt,
            endAt,
            location: null,
          },
        })),
      };

      // Sengaja tidak menyetel options.now pada adapter agar memverifikasi
      // bahwa now dari worker tetap diteruskan konsisten ke seluruh operasi persistence.
      const adapter = createInitialMatchingPersistenceAdapter(mockFns);

      const res = await runInitialMatchingWorker(adapter, { now });
      expect(res.retryScheduled).toBe(1);
      expect(res.assigned).toBe(0);
      expect(res.failed).toBe(0);
      expect(mockFns.scheduleInitialMatchingRetry).toHaveBeenCalledWith({
        assignmentId: 103,
        processLockToken: "lock-race",
        nextRetryAt: new Date("2026-12-21T01:30:00.000Z"),
        now,
      });
      expect(mockFns.releaseInitialMatchingClaim).not.toHaveBeenCalled();

      // Uji terjemahan PROCESS_NOT_DUE saat claim
      mockFns.claimInitialMatching.mockRejectedValueOnce(
        new InitialMatchingPersistenceError("PROCESS_NOT_DUE"),
      );
      const claimBlocked = await adapter.claimInitialMatching({
        processId: "proc-race",
        now,
      });
      expect(claimBlocked).toEqual({ claimed: false, reason: "NOT_DUE" });

      // Uji terjemahan error persistence pada assign, retry, dan finalisasi
      mockFns.assignMentorToAssignment.mockRejectedValueOnce(
        new InitialMatchingPersistenceError("PROCESS_LOCK_INVALID"),
      );
      expect(
        await adapter.assignMentorToAssignment({
          processId: "proc-race",
          claimToken: "lock-race",
          assignmentId: 103,
          mentorId: 9,
        }),
      ).toBe("CLAIM_LOST");

      mockFns.scheduleInitialMatchingRetry.mockRejectedValueOnce(
        new InitialMatchingPersistenceError("PROCESS_NOT_DUE"),
      );
      expect(
        await adapter.scheduleInitialMatchingRetry({
          processId: "proc-race",
          claimToken: "lock-race",
          nextRetryAt: new Date(now.getTime() + 60_000),
          reason: "NO_ELIGIBLE_MENTOR",
        }),
      ).toBe("ALREADY_FINALIZED");

      mockFns.finalizeInitialMatchingWithoutMentor.mockRejectedValueOnce(
        new InitialMatchingPersistenceError("PROCESS_LOCK_INVALID"),
      );
      expect(
        await adapter.finalizeInitialMatchingWithoutMentor({
          processId: "proc-race",
          claimToken: "lock-race",
          assignmentId: 103,
          reason: "NO_MENTOR_AVAILABLE",
        }),
      ).toBe("CLAIM_LOST");
    });

    it("memfinalisasi UNFULFILLED saat cutoff H-15 meskipun mentor tersedia melalui adapter", async () => {
      const startAt = new Date("2026-12-21T02:00:00.000Z");
      const endAt = new Date("2026-12-21T04:00:00.000Z");
      const atCutoff = new Date("2026-12-21T01:45:00.000Z");

      const mockFns = {
        getDueInitialMatchingAssignments: vi.fn(async () => [
          {
            processId: "proc-cutoff",
            assignmentId: 104,
            processStatus: "RETRY_WAIT" as const,
            nextRetryAt: atCutoff,
            processLockUntil: null,
            studentId: 10,
            classScheduleId: 23,
            occurrenceDate: new Date("2026-12-21T00:00:00.000Z"),
            startAt,
            endAt,
            location: null,
            assignmentStatus: "PENDING",
          },
        ]),
        claimInitialMatching: vi.fn(async () => ({
          processId: "proc-cutoff",
          assignmentId: 104,
          processLockToken: "lock-cutoff",
          processLockUntil: new Date(atCutoff.getTime() + 60_000),
          cutoffReached: true,
        })),
        getAvailableMentorCandidates: vi.fn(async () => [{ mentorId: 11 }]),
        scheduleInitialMatchingRetry: vi.fn(),
        assignMentorToAssignment: vi.fn(),
        finalizeInitialMatchingWithoutMentor: vi.fn(async () => ({
          outcome: "UNFULFILLED" as const,
          processId: "proc-cutoff",
          assignmentId: 104,
          reason: "NO_MENTOR_AVAILABLE" as const,
          eventId: "ASSIGNMENT_UNFULFILLED:104",
        })),
        releaseInitialMatchingClaim: vi.fn(),
        findProcessById: vi.fn(async () => ({
          id: "proc-cutoff",
          assignmentId: 104,
          assignment: {
            id: 104,
            studentId: 10,
            classScheduleId: 23,
            occurrenceDate: new Date("2026-12-21T00:00:00.000Z"),
            startAt,
            endAt,
            location: null,
          },
        })),
      };

      const adapter = createInitialMatchingPersistenceAdapter(mockFns);
      const res = await runInitialMatchingWorker(adapter, { now: atCutoff });

      expect(res.unfulfilled).toBe(1);
      expect(res.assigned).toBe(0);
      expect(res.failed).toBe(0);
      expect(mockFns.getAvailableMentorCandidates).not.toHaveBeenCalled();
      expect(mockFns.assignMentorToAssignment).not.toHaveBeenCalled();
      expect(mockFns.finalizeInitialMatchingWithoutMentor).toHaveBeenCalledWith({
        assignmentId: 104,
        processLockToken: "lock-cutoff",
        now: atCutoff,
      });
    });
  });
});
