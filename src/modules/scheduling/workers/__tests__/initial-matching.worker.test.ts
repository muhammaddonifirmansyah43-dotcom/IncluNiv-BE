import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  runInitialMatchingWorker,
  type InitialMatchingAssignment,
  type InitialMatchingPersistence,
} from "../initial-matching.worker.js";

const testNow = new Date("2026-12-15T08:00:00.000Z");

const assignment: InitialMatchingAssignment = {
  assignmentId: 101,
  initialMatchingProcessId: "process-101",
  studentId: 1001,
  classScheduleId: 10,
  startAt: new Date("2026-12-15T10:00:00.000Z"),
  endAt: new Date("2026-12-15T11:00:00.000Z"),
  occurrenceDate: new Date("2026-12-15T00:00:00.000Z"),
  location: "Ruang A",
};

function createMockPersistence(
  overrides: Partial<InitialMatchingPersistence> = {},
  dueAssignments: InitialMatchingAssignment[] = [assignment],
): InitialMatchingPersistence {
  return {
    getDueInitialMatchingAssignments: async () => dueAssignments,

    claimInitialMatching: async ({ processId }) => {
      const currentAssignment =
        dueAssignments.find(
          (item) =>
            item.initialMatchingProcessId === processId,
        ) ?? assignment;

      return {
        claimed: true,
        claim: {
          assignmentId: currentAssignment.assignmentId,
          processId,
          claimToken: `claim-${processId}`,
          lockUntil: new Date(
            testNow.getTime() + 5 * 60 * 1000,
          ),
        },
        assignment: currentAssignment,
      };
    },

    getAvailableMentorCandidates: async () => [
      { mentorId: 201 },
    ],

    scheduleInitialMatchingRetry: async () => "SCHEDULED",

    assignMentorToAssignment: async () => "ASSIGNED",

    finalizeInitialMatchingWithoutMentor: async () =>
      "UNFULFILLED",

    releaseInitialMatchingClaim: async () => "RELEASED",

    ...overrides,
  };
}

describe("Initial Matching Worker", () => {
  it("mengembalikan hasil COMPLETED ketika tidak ada assignment due", async () => {
    const persistence = createMockPersistence({}, []);

    const result = await runInitialMatchingWorker(
      persistence,
      { now: testNow },
    );

    assert.equal(result.status, "COMPLETED");
    assert.equal(result.totalDue, 0);
    assert.equal(result.claimed, 0);
    assert.equal(result.assigned, 0);
    assert.equal(result.failed, 0);
  });

  it("menetapkan mentor ketika kandidat tersedia", async () => {
    const assignedInputs: unknown[] = [];

    const persistence = createMockPersistence({
      assignMentorToAssignment: async (input) => {
        assignedInputs.push(input);
        return "ASSIGNED";
      },
    });

    const result = await runInitialMatchingWorker(
      persistence,
      { now: testNow },
    );

    assert.equal(result.claimed, 1);
    assert.equal(result.assigned, 1);
    assert.equal(result.failed, 0);
    assert.equal(assignedInputs.length, 1);

    assert.deepEqual(assignedInputs[0], {
      processId: "process-101",
      claimToken: "claim-process-101",
      assignmentId: 101,
      mentorId: 201,
    });
  });

  it("menjadwalkan retry ketika kandidat kosong sebelum cutoff", async () => {
    const retryInputs: unknown[] = [];

    const persistence = createMockPersistence({
      getAvailableMentorCandidates: async () => [],
      scheduleInitialMatchingRetry: async (input) => {
        retryInputs.push(input);
        return "SCHEDULED";
      },
    });

    const result = await runInitialMatchingWorker(
      persistence,
      { now: testNow },
    );

    assert.equal(result.retryScheduled, 1);
    assert.equal(result.unfulfilled, 0);
    assert.equal(result.failed, 0);

    assert.equal(retryInputs.length, 1);

    const retryInput = retryInputs[0] as {
      nextRetryAt: Date;
      reason: string;
    };

    assert.equal(
      retryInput.nextRetryAt.toISOString(),
      "2026-12-15T08:30:00.000Z",
    );
    assert.equal(retryInput.reason, "NO_ELIGIBLE_MENTOR");
  });

  it("membatasi waktu retry agar tidak melewati cutoff H-15", async () => {
    const retryInputs: Array<{ nextRetryAt: Date }> = [];

    const nearCutoffAssignment: InitialMatchingAssignment = {
      ...assignment,
      startAt: new Date("2026-12-15T08:20:00.000Z"),
      endAt: new Date("2026-12-15T09:20:00.000Z"),
    };

    const persistence = createMockPersistence(
      {
        getAvailableMentorCandidates: async () => [],
        scheduleInitialMatchingRetry: async (input) => {
          retryInputs.push(input);
          return "SCHEDULED";
        },
      },
      [nearCutoffAssignment],
    );

    const result = await runInitialMatchingWorker(
      persistence,
      { now: testNow },
    );

    assert.equal(result.retryScheduled, 1);
    assert.equal(retryInputs.length, 1);

    assert.equal(
      retryInputs[0].nextRetryAt.toISOString(),
      "2026-12-15T08:05:00.000Z",
    );
  });

  it("memfinalisasi assignment menjadi UNFULFILLED tepat saat cutoff H-15", async () => {
    const cutoffNow = new Date("2026-12-15T08:00:00.000Z");

    const cutoffAssignment: InitialMatchingAssignment = {
      ...assignment,
      startAt: new Date("2026-12-15T08:15:00.000Z"),
      endAt: new Date("2026-12-15T09:15:00.000Z"),
    };

    const finalizedInputs: unknown[] = [];

    const persistence = createMockPersistence(
      {
        getAvailableMentorCandidates: async () => [],
        finalizeInitialMatchingWithoutMentor: async (input) => {
          finalizedInputs.push(input);
          return "UNFULFILLED";
        },
      },
      [cutoffAssignment],
    );

    const result = await runInitialMatchingWorker(
      persistence,
      { now: cutoffNow },
    );

    assert.equal(result.unfulfilled, 1);
    assert.equal(result.retryScheduled, 0);
    assert.equal(finalizedInputs.length, 1);

    assert.deepEqual(finalizedInputs[0], {
      processId: "process-101",
      claimToken: "claim-process-101",
      assignmentId: 101,
      reason: "NO_MENTOR_AVAILABLE",
    });
  });

  it("tidak melanjutkan proses ketika claim ditolak", async () => {
    let candidateQueryCalled = false;
    let releaseCalled = false;

    const persistence = createMockPersistence({
      claimInitialMatching: async () => ({
        claimed: false,
        reason: "ALREADY_CLAIMED",
      }),
      getAvailableMentorCandidates: async () => {
        candidateQueryCalled = true;
        return [{ mentorId: 201 }];
      },
      releaseInitialMatchingClaim: async () => {
        releaseCalled = true;
        return "RELEASED";
      },
    });

    const result = await runInitialMatchingWorker(
      persistence,
      { now: testNow },
    );

    assert.equal(result.skipped, 1);
    assert.equal(result.assigned, 0);
    assert.equal(candidateQueryCalled, false);
    assert.equal(releaseCalled, false);
  });

  it("memproses ulang assignment dengan claim baru setelah lock lama kedaluwarsa", async () => {
    let receivedClaimToken = "";

    const persistence = createMockPersistence({
      // Persistence mengembalikan proses PROCESSING
      // yang sebelumnya memiliki lock kedaluwarsa.
      getDueInitialMatchingAssignments: async () => [assignment],

      // Claim baru berhasil dengan token yang baru.
      claimInitialMatching: async ({ processId }) => ({
        claimed: true,
        claim: {
          assignmentId: 101,
          processId,
          claimToken: "fresh-claim-token",
          lockUntil: new Date(
            testNow.getTime() + 5 * 60 * 1000,
          ),
        },
        assignment,
      }),

      assignMentorToAssignment: async (input) => {
        receivedClaimToken = input.claimToken;
        return "ASSIGNED";
      },
    });

    const result = await runInitialMatchingWorker(
      persistence,
      { now: testNow },
    );

    assert.equal(result.assigned, 1);
    assert.equal(receivedClaimToken, "fresh-claim-token");
  });

  it("tidak melepaskan claim jika assignment sudah memiliki mentor", async () => {
    let releaseCalled = false;

    const persistence = createMockPersistence({
      assignMentorToAssignment: async () => "ALREADY_ASSIGNED",
      releaseInitialMatchingClaim: async () => {
        releaseCalled = true;
        return "RELEASED";
      },
    });

    const result = await runInitialMatchingWorker(
      persistence,
      { now: testNow },
    );

    assert.equal(result.alreadyAssigned, 1);
    assert.equal(result.failed, 0);
    assert.equal(releaseCalled, false);
  });

  it("tidak melepaskan claim tambahan ketika assignment tidak ditemukan", async () => {
    let releaseCalled = false;

    const persistence = createMockPersistence({
      assignMentorToAssignment: async () => "NOT_FOUND",
      releaseInitialMatchingClaim: async () => {
        releaseCalled = true;
        return "RELEASED";
      },
    });

    const result = await runInitialMatchingWorker(
      persistence,
      { now: testNow },
    );

    assert.equal(result.skipped, 1);
    assert.equal(result.failed, 0);
    assert.equal(releaseCalled, false);
  });

  it("tidak menggunakan claim lama ketika ownership hilang", async () => {
    let releaseCalled = false;

    const persistence = createMockPersistence({
      assignMentorToAssignment: async () => "CLAIM_LOST",
      releaseInitialMatchingClaim: async () => {
        releaseCalled = true;
        return "RELEASED";
      },
    });

    const result = await runInitialMatchingWorker(
      persistence,
      { now: testNow },
    );

    assert.equal(result.skipped, 1);
    assert.equal(result.assigned, 0);
    assert.equal(releaseCalled, false);
  });

  it("memfinalisasi assignment menjadi UNFULFILLED saat cutoff H-15 meskipun kandidat tersedia", async () => {
    const cutoffNow = new Date("2026-12-15T08:00:00.000Z");

    const cutoffAssignment: InitialMatchingAssignment = {
      ...assignment,
      startAt: new Date("2026-12-15T08:15:00.000Z"),
      endAt: new Date("2026-12-15T09:15:00.000Z"),
    };

    let candidateQueryCalled = false;
    let assignCalled = false;
    const finalizedInputs: unknown[] = [];

    const persistence = createMockPersistence(
      {
        getAvailableMentorCandidates: async () => {
          candidateQueryCalled = true;
          return [{ mentorId: 201 }];
        },
        assignMentorToAssignment: async () => {
          assignCalled = true;
          return "ASSIGNED";
        },
        finalizeInitialMatchingWithoutMentor: async (input) => {
          finalizedInputs.push(input);
          return "UNFULFILLED";
        },
      },
      [cutoffAssignment],
    );

    const result = await runInitialMatchingWorker(
      persistence,
      { now: cutoffNow },
    );

    assert.equal(result.unfulfilled, 1);
    assert.equal(result.assigned, 0);
    assert.equal(result.failed, 0);
    assert.equal(candidateQueryCalled, false);
    assert.equal(assignCalled, false);
    assert.equal(finalizedInputs.length, 1);
  });

  it("menjadwalkan retry jika kandidat tidak lagi valid saat revalidasi dalam transaksi sebelum cutoff", async () => {
    const retryInputs: Array<{ nextRetryAt: Date; reason: string }> = [];
    let releaseCalled = false;

    const persistence = createMockPersistence({
      getAvailableMentorCandidates: async () => [{ mentorId: 201 }],
      assignMentorToAssignment: async () => "MENTOR_NOT_AVAILABLE",
      scheduleInitialMatchingRetry: async (input) => {
        retryInputs.push({
          nextRetryAt: input.nextRetryAt,
          reason: input.reason,
        });
        return "SCHEDULED";
      },
      releaseInitialMatchingClaim: async () => {
        releaseCalled = true;
        return "RELEASED";
      },
    });

    const result = await runInitialMatchingWorker(
      persistence,
      { now: testNow },
    );

    assert.equal(result.assigned, 0);
    assert.equal(result.retryScheduled, 1);
    assert.equal(result.failed, 0);
    assert.equal(releaseCalled, false);
    assert.equal(retryInputs.length, 1);
    assert.equal(retryInputs[0].reason, "MENTOR_NOT_AVAILABLE");
    assert.equal(
      retryInputs[0].nextRetryAt.toISOString(),
      "2026-12-15T08:30:00.000Z",
    );
  });

  it("melepaskan claim jika terjadi error sebelum operasi penyelesaian", async () => {
    let releaseCalled = false;

    const persistence = createMockPersistence({
      getAvailableMentorCandidates: async () => {
        throw new Error("Database connection failed");
      },
      releaseInitialMatchingClaim: async () => {
        releaseCalled = true;
        return "RELEASED";
      },
    });

    const result = await runInitialMatchingWorker(
      persistence,
      { now: testNow },
    );

    assert.equal(result.failed, 1);
    assert.equal(result.errors.length, 1);
    assert.equal(releaseCalled, true);
  });
});
