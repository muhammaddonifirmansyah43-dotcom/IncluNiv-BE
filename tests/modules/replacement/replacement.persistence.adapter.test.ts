import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createReplacementCandidatePersistenceAdapter,
  createReplacementPersistenceAdapter,
} from "../../../src/modules/replacement/replacement.persistence.adapter";

import type {
  ReplacementCandidatePersistenceOperations,
} from "../../../src/modules/replacement/replacement.persistence.adapter";
import * as replacementPersistenceModule from "../../../src/modules/replacements/replacement.persistence";

const persistenceMock = {
  saveInitialCandidateSnapshot: vi.fn(),
  getAttemptedMentorIds: vi.fn(),
  getEligibleMentorCandidates: vi.fn(),
  recordReplacementAttempt: vi.fn(),
  recordTechnicalRetry: vi.fn(),
};

const persistence =
  persistenceMock as unknown as ReplacementCandidatePersistenceOperations;

const candidateInput = {
  replacementProcessId: "process-123",
  processLockToken: "process-lock-123",
  replacementLockToken: "assignment-lock-123",
  assignmentId: 101,
  candidateMentorIds: [20, 30],
  excludedMentorIds: [10],
};

beforeEach(() => {
  vi.clearAllMocks();

  persistenceMock.saveInitialCandidateSnapshot.mockResolvedValue([20, 30]);
  persistenceMock.getAttemptedMentorIds.mockResolvedValue([30]);
  persistenceMock.getEligibleMentorCandidates.mockResolvedValue([
    {
      mentorId: 20,
      userId: 120,
      fullName: "Mentor Pengganti",
    },
  ]);
  persistenceMock.recordReplacementAttempt.mockResolvedValue(undefined);
  persistenceMock.recordTechnicalRetry.mockResolvedValue({
    mentorId: 20,
    technicalRetryCount: 1,
    technicalRecoveryPending: false,
  });
});

describe("Replacement Candidate Persistence Adapter", () => {
  it("meneruskan input dan hasil saveInitialCandidateSnapshot", async () => {
    const adapter =
      createReplacementCandidatePersistenceAdapter(persistence);

    const input = {
      replacementProcessId: "process-123",
      processLockToken: "process-lock-123",
    };

    const result = await adapter.saveInitialCandidateSnapshot(input);

    expect(result).toEqual([20, 30]);
    expect(
      persistenceMock.saveInitialCandidateSnapshot,
    ).toHaveBeenCalledOnce();
    expect(
      persistenceMock.saveInitialCandidateSnapshot,
    ).toHaveBeenCalledWith(input);
  });

  it("meneruskan input dan hasil getAttemptedMentorIds", async () => {
    const adapter =
      createReplacementCandidatePersistenceAdapter(persistence);

    const input = {
      replacementProcessId: "process-123",
      processLockToken: "process-lock-123",
    };

    const result = await adapter.getAttemptedMentorIds(input);

    expect(result).toEqual([30]);
    expect(
      persistenceMock.getAttemptedMentorIds,
    ).toHaveBeenCalledOnce();
    expect(
      persistenceMock.getAttemptedMentorIds,
    ).toHaveBeenCalledWith(input);
  });

  it("meneruskan input dan hasil getEligibleMentorCandidates", async () => {
    const adapter =
      createReplacementCandidatePersistenceAdapter(persistence);

    const result =
      await adapter.getEligibleMentorCandidates(candidateInput);

    expect(result).toEqual([
      {
        mentorId: 20,
        userId: 120,
        fullName: "Mentor Pengganti",
      },
    ]);

    expect(
      persistenceMock.getEligibleMentorCandidates,
    ).toHaveBeenCalledOnce();
    expect(
      persistenceMock.getEligibleMentorCandidates,
    ).toHaveBeenCalledWith(candidateInput);
  });

  it("meneruskan input recordReplacementAttempt", async () => {
    const adapter =
      createReplacementCandidatePersistenceAdapter(persistence);

    const input = {
      replacementProcessId: "process-123",
      processLockToken: "process-lock-123",
      mentorId: 30,
      status: "REJECTED" as const,
      failureReason: "CANDIDATE_INVALID" as const,
    };

    await expect(
      adapter.recordReplacementAttempt(input),
    ).resolves.toBeUndefined();

    expect(
      persistenceMock.recordReplacementAttempt,
    ).toHaveBeenCalledOnce();
    expect(
      persistenceMock.recordReplacementAttempt,
    ).toHaveBeenCalledWith(input);
  });

  it("meneruskan input dan hasil recordTechnicalRetry", async () => {
    const adapter =
      createReplacementCandidatePersistenceAdapter(persistence);

    const input = {
      replacementProcessId: "process-123",
      processLockToken: "process-lock-123",
      mentorId: 20,
    };

    const result = await adapter.recordTechnicalRetry(input);

    expect(result).toEqual({
      mentorId: 20,
      technicalRetryCount: 1,
      technicalRecoveryPending: false,
    });

    expect(
      persistenceMock.recordTechnicalRetry,
    ).toHaveBeenCalledOnce();
    expect(
      persistenceMock.recordTechnicalRetry,
    ).toHaveBeenCalledWith(input);
  });

  it("meneruskan error Persistence tanpa mengubahnya", async () => {
    const adapter =
      createReplacementCandidatePersistenceAdapter(persistence);

    const persistenceError = Object.assign(
      new Error("REPLACEMENT_PROCESS_LOCK_LOST"),
      { code: "REPLACEMENT_PROCESS_LOCK_LOST" },
    );

    persistenceMock.getAttemptedMentorIds.mockRejectedValue(
      persistenceError,
    );

    await expect(
      adapter.getAttemptedMentorIds({
        replacementProcessId: "process-123",
        processLockToken: "expired-lock",
      }),
    ).rejects.toBe(persistenceError);
  });

  it("createReplacementPersistenceAdapter memenuhi seluruh 10 kontrak ReplacementPersistencePort dari modul persistence aktual", () => {
    const port = createReplacementPersistenceAdapter(replacementPersistenceModule);

    expect(typeof port.revalidateReplacementContext).toBe("function");
    expect(typeof port.getAttemptedMentorIds).toBe("function");
    expect(typeof port.saveInitialCandidateSnapshot).toBe("function");
    expect(typeof port.getEligibleMentorCandidates).toBe("function");
    expect(typeof port.recordReplacementAttempt).toBe("function");
    expect(typeof port.revalidateTechnicalRecoveryCandidate).toBe("function");
    expect(typeof port.recordTechnicalRetry).toBe("function");
    expect(typeof port.scheduleReplacementRetry).toBe("function");
    expect(typeof port.transferAssignmentMentor).toBe("function");
    expect(typeof port.releaseAssignmentMentorWithoutReplacement).toBe("function");
  });
});
