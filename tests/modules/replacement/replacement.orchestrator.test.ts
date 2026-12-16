import { describe, expect, it, vi } from "vitest";

import {
  handleReplacementRetry,
  handleReplacementCutoff,
} from "../../../src/modules/replacement/replacement.orchestrator";

import type {
  ReplacementOrchestratorDependencies,
} from "../../../src/modules/replacement/replacement.ports";

import type {
  RevalidatedReplacementContext,
} from "../../../src/modules/replacement/replacement.types";

const context: RevalidatedReplacementContext = {
  assignmentId: 1,
  status: "ACCEPTED",
  startAt: new Date("2026-12-13T10:00:00.000Z"),
  endAt: new Date("2026-12-13T11:00:00.000Z"),
  student: {
    studentId: 1,
    userId: 101,
    fullName: "Mahasiswa Test",
  },
  currentMentor: {
    mentorId: 10,
    userId: 110,
    fullName: "Mentor Lama",
  },
  triggerType: "PERMISSION",
  permissionId: 5,
  replacementLockToken: "replacement-lock-123",
  technicalRetryMentorId: null,
};

function createDependencies() {
  return {
    persistence: {
      revalidateReplacementContext: vi.fn().mockResolvedValue({
        status: "READY",
        context,
      }),
      getAttemptedMentorIds: vi.fn().mockResolvedValue([]),
      saveInitialCandidateSnapshot: vi.fn().mockResolvedValue([20, 30]),
      getEligibleMentorCandidates: vi.fn().mockResolvedValue([
        {
          mentorId: 20,
          userId: 120,
          fullName: "Mentor Pengganti",
        },
      ]),
      recordReplacementAttempt: vi.fn().mockResolvedValue(undefined),
      revalidateTechnicalRecoveryCandidate: vi.fn(),
      recordTechnicalRetry: vi.fn(),
      scheduleReplacementRetry: vi.fn(),
      transferAssignmentMentor: vi.fn().mockResolvedValue({
        assignmentId: 1,
        previousMentorId: 10,
        replacementMentorId: 20,
      }),
      releaseAssignmentMentorWithoutReplacement: vi.fn(),
    },
    matcher: {
      matchMentor: vi.fn().mockReturnValue({
        status: "FOUND",
        mentorId: 20,
      }),
    },
  };
}

describe("Replacement Orchestrator", () => {
  describe("handleReplacementRetry()", () => {
    it("berhasil mengganti mentor jika kandidat eligible tersedia", async () => {
      const dependencies = createDependencies();

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "process-lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "REPLACED",
        replacementProcessId: "process-123",
        assignmentId: 1,
        replacementMentorId: 20,
      });

      expect(
        dependencies.matcher.matchMentor
      ).toHaveBeenCalledWith([{ mentorId: 20 }]);

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          replacementProcessId: "process-123",
          processLockToken: "process-lock-123",
          replacementLockToken: "replacement-lock-123",
          assignmentId: 1,
          currentMentorId: 10,
          replacementMentorId: 20,
          triggerType: "PERMISSION",
          permissionId: 5,
        })
      );

      expect(
        dependencies.persistence.scheduleReplacementRetry
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.releaseAssignmentMentorWithoutReplacement
      ).not.toHaveBeenCalled();
    });
  });

    it("melakukan finalisasi jika cutoff tercapai saat menjadwalkan retry", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.transferAssignmentMentor
        .mockRejectedValue({
          code: "SERIALIZATION_CONFLICT",
        });

      dependencies.persistence.recordTechnicalRetry
        .mockResolvedValue({
          mentorId: 20,
          technicalRetryCount: 1,
          technicalRecoveryPending: false,
        });

      dependencies.persistence.scheduleReplacementRetry
        .mockRejectedValue({
          code: "CUTOFF_REACHED",
        });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "process-lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "RELEASED_WITHOUT_REPLACEMENT",
        replacementProcessId: "process-123",
        assignmentId: 1,
        triggerType: "PERMISSION",
      });

      expect(
        dependencies.persistence.releaseAssignmentMentorWithoutReplacement
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          replacementProcessId: "process-123",
          processLockToken: "process-lock-123",
          replacementLockToken: "replacement-lock-123",
          reason: "NO_REPLACEMENT_FOUND",
        })
      );

      expect(
        dependencies.persistence.scheduleReplacementRetry
      ).toHaveBeenCalledTimes(1);
    });

    it("menghentikan proses ketika process lock sudah hilang", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.revalidateReplacementContext
        .mockResolvedValue({
          status: "LOCK_LOST",
        });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "expired-lock",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "LOCK_LOST",
      });

      expect(
        dependencies.matcher.matchMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.scheduleReplacementRetry
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.releaseAssignmentMentorWithoutReplacement
      ).not.toHaveBeenCalled();
    });

    it.each([
      "PROCESS_LOCK_INVALID",
      "ASSIGNMENT_LOCK_INVALID",
      "ASSIGNMENT_OWNED_BY_OTHER_PROCESS",
    ])(
      "mengembalikan LOCK_LOST ketika Persistence melempar %s",
      async (code) => {
        const dependencies = createDependencies();

        dependencies.persistence.revalidateReplacementContext
          .mockRejectedValue({ code });

        const result = await handleReplacementRetry(
          {
            replacementProcessId: "process-123",
            processLockToken: "process-lock-123",
          },
          dependencies as unknown as ReplacementOrchestratorDependencies,
          {
            now: () => new Date("2026-12-13T09:00:00.000Z"),
          }
        );

        expect(result).toEqual({
          status: "LOCK_LOST",
        });

        expect(dependencies.matcher.matchMentor).not.toHaveBeenCalled();
        expect(
          dependencies.persistence.transferAssignmentMentor
        ).not.toHaveBeenCalled();
        expect(
          dependencies.persistence.scheduleReplacementRetry
        ).not.toHaveBeenCalled();
        expect(
          dependencies.persistence.releaseAssignmentMentorWithoutReplacement
        ).not.toHaveBeenCalled();
      }
    );
    it("meneruskan INVALID_REPLACEMENT_PROCESS_LOCK_INPUT dari Persistence", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.saveInitialCandidateSnapshot
        .mockRejectedValue({
          code: "INVALID_REPLACEMENT_PROCESS_LOCK_INPUT",
        });

      await expect(
        handleReplacementRetry(
          {
            replacementProcessId: "process-123",
            processLockToken: "process-lock-123",
          },
          dependencies as unknown as ReplacementOrchestratorDependencies,
          {
            now: () => new Date("2026-12-13T09:00:00.000Z"),
          }
        )
      ).rejects.toMatchObject({
        code: "INVALID_REPLACEMENT_PROCESS_LOCK_INPUT",
      });

      expect(
        dependencies.persistence.saveInitialCandidateSnapshot
      ).toHaveBeenCalledTimes(1);

      expect(dependencies.matcher.matchMentor).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.scheduleReplacementRetry
      ).not.toHaveBeenCalled();
    });
    it("menghentikan proses ketika assignment sudah superseded", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.revalidateReplacementContext
        .mockResolvedValue({
          status: "SUPERSEDED",
          assignmentId: 1,
        });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "process-lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "SUPERSEDED",
        replacementProcessId: "process-123",
        assignmentId: 1,
      });

      expect(
        dependencies.matcher.matchMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.scheduleReplacementRetry
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.releaseAssignmentMentorWithoutReplacement
      ).not.toHaveBeenCalled();
    });

    it("meneruskan error Persistence saat mencatat attempt REJECTED", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.transferAssignmentMentor
        .mockRejectedValue({
          code: "CANDIDATE_INVALID",
        });

      dependencies.persistence.recordReplacementAttempt
        .mockRejectedValue({
          code: "INVALID_REPLACEMENT_ATTEMPT_INPUT",
        });

      await expect(
        handleReplacementRetry(
          {
            replacementProcessId: "process-123",
            processLockToken: "process-lock-123",
          },
          dependencies as unknown as ReplacementOrchestratorDependencies,
          {
            now: () => new Date("2026-12-13T09:00:00.000Z"),
          }
        )
      ).rejects.toMatchObject({
        code: "INVALID_REPLACEMENT_ATTEMPT_INPUT",
      });

      expect(
        dependencies.persistence.recordReplacementAttempt
      ).toHaveBeenCalledTimes(1);

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).toHaveBeenCalledTimes(1);

      expect(
        dependencies.persistence.scheduleReplacementRetry
      ).not.toHaveBeenCalled();
    });
    it("mencoba kandidat berikutnya setelah kandidat pertama invalid", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.getEligibleMentorCandidates
        .mockResolvedValueOnce([
          { mentorId: 20, userId: 120, fullName: "Mentor A" },
        ])
        .mockResolvedValueOnce([
          { mentorId: 30, userId: 130, fullName: "Mentor B" },
        ]);

      dependencies.matcher.matchMentor
        .mockReturnValueOnce({
          status: "FOUND",
          mentorId: 20,
        })
        .mockReturnValueOnce({
          status: "FOUND",
          mentorId: 30,
        });

      dependencies.persistence.transferAssignmentMentor
        .mockRejectedValueOnce({
          code: "CANDIDATE_INVALID",
        })
        .mockResolvedValueOnce({
          assignmentId: 1,
          previousMentorId: 10,
          replacementMentorId: 30,
        });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "process-lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "REPLACED",
        replacementProcessId: "process-123",
        assignmentId: 1,
        replacementMentorId: 30,
      });

      expect(
        dependencies.persistence.recordReplacementAttempt
      ).toHaveBeenCalledWith({
        replacementProcessId: "process-123",
        processLockToken: "process-lock-123",
        mentorId: 20,
        status: "REJECTED",
        failureReason: "CANDIDATE_INVALID",
      });

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).toHaveBeenCalledTimes(2);

      expect(
        dependencies.matcher.matchMentor
      ).toHaveBeenCalledTimes(2);
    });

    it("mengecualikan mentor saat ini dan mentor yang sudah REJECTED", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.getAttemptedMentorIds
        .mockResolvedValue([20]);

      await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "process-lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(
        dependencies.persistence.getEligibleMentorCandidates
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          candidateMentorIds: [20, 30],
          excludedMentorIds: [10, 20],
        })
      );
    });

    it("menjadwalkan technical retry ketika terjadi serialization conflict", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.transferAssignmentMentor
        .mockRejectedValue({
          code: "SERIALIZATION_CONFLICT",
        });

      dependencies.persistence.recordTechnicalRetry
        .mockResolvedValue({
          mentorId: 20,
          technicalRetryCount: 1,
          technicalRecoveryPending: false,
        });

      dependencies.persistence.scheduleReplacementRetry
        .mockResolvedValue({
          nextRetryAt: new Date("2026-12-13T09:05:00.000Z"),
        });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "process-lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "WAITING_FOR_RETRY",
        replacementProcessId: "process-123",
        assignmentId: 1,
        nextRetryAt: new Date("2026-12-13T09:05:00.000Z"),
        reason: "SERIALIZATION_RETRY",
      });

      expect(
        dependencies.persistence.recordTechnicalRetry
      ).toHaveBeenCalledWith({
        replacementProcessId: "process-123",
        processLockToken: "process-lock-123",
        mentorId: 20,
      });

      expect(
        dependencies.persistence.recordReplacementAttempt
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.scheduleReplacementRetry
      ).toHaveBeenCalledWith({
        replacementProcessId: "process-123",
        processLockToken: "process-lock-123",
        reason: "SERIALIZATION_RETRY",
      });
    });

    it.each([
      "INVALID_TECHNICAL_RETRY_INPUT",
      "TECHNICAL_RETRY_STATE_INVALID",
    ])(
      "meneruskan error %s ketika mencatat technical retry",
      async (code) => {
        const dependencies = createDependencies();

        dependencies.persistence.transferAssignmentMentor
          .mockRejectedValue({
            code: "SERIALIZATION_CONFLICT",
          });

        dependencies.persistence.recordTechnicalRetry
          .mockRejectedValue({ code });

        await expect(
          handleReplacementRetry(
            {
              replacementProcessId: "process-123",
              processLockToken: "process-lock-123",
            },
            dependencies as unknown as ReplacementOrchestratorDependencies,
            {
              now: () => new Date("2026-12-13T09:00:00.000Z"),
            }
          )
        ).rejects.toMatchObject({ code });

        expect(
          dependencies.persistence.recordTechnicalRetry
        ).toHaveBeenCalledTimes(1);

        expect(
          dependencies.persistence.scheduleReplacementRetry
        ).not.toHaveBeenCalled();

        expect(
          dependencies.persistence.recordReplacementAttempt
        ).not.toHaveBeenCalled();
      }
    );
    it("menjadwalkan technical recovery setelah tiga kegagalan teknis", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.transferAssignmentMentor
        .mockRejectedValue({
          code: "SERIALIZATION_CONFLICT",
        });

      dependencies.persistence.recordTechnicalRetry
        .mockResolvedValue({
          mentorId: 20,
          technicalRetryCount: 2,
          technicalRecoveryPending: true,
        });

      dependencies.persistence.scheduleReplacementRetry
        .mockResolvedValue({
          nextRetryAt: new Date("2026-12-13T09:05:00.000Z"),
        });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "process-lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "WAITING_FOR_RETRY",
        replacementProcessId: "process-123",
        assignmentId: 1,
        nextRetryAt: new Date("2026-12-13T09:05:00.000Z"),
        reason: "SERIALIZATION_RETRY_EXHAUSTED",
      });

      expect(
        dependencies.persistence.recordReplacementAttempt
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.scheduleReplacementRetry
      ).toHaveBeenCalledWith({
        replacementProcessId: "process-123",
        processLockToken: "process-lock-123",
        reason: "SERIALIZATION_RETRY_EXHAUSTED",
      });
    });

    it("memprioritaskan mentor yang sama saat technical recovery", async () => {
      const dependencies = createDependencies();

      const recoveryContext = {
        ...context,
        technicalRetryMentorId: 20,
      };

      dependencies.persistence.revalidateReplacementContext
        .mockResolvedValue({
          status: "READY",
          context: recoveryContext,
        });

      dependencies.persistence.revalidateTechnicalRecoveryCandidate
        .mockResolvedValue({
          status: "ELIGIBLE",
          mentorId: 20,
        });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "recovery-lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "REPLACED",
        replacementProcessId: "process-123",
        assignmentId: 1,
        replacementMentorId: 20,
      });

      expect(
        dependencies.persistence.revalidateTechnicalRecoveryCandidate
      ).toHaveBeenCalledWith({
        replacementProcessId: "process-123",
        processLockToken: "recovery-lock-123",
        replacementLockToken: "replacement-lock-123",
        assignmentId: 1,
        mentorId: 20,
      });

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).toHaveBeenCalledTimes(1);

      expect(
        dependencies.matcher.matchMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.saveInitialCandidateSnapshot
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.recordReplacementAttempt
      ).not.toHaveBeenCalled();
    });

    it("melanjutkan pencarian kandidat jika mentor technical recovery ditolak", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.revalidateReplacementContext
        .mockResolvedValue({
          status: "READY",
          context: {
            ...context,
            technicalRetryMentorId: 20,
          },
        });

      dependencies.persistence.revalidateTechnicalRecoveryCandidate
        .mockResolvedValue({
          status: "REJECTED",
          mentorId: 20,
          reason: "SCHEDULE_CONFLICT",
        });

      dependencies.persistence.getAttemptedMentorIds
        .mockResolvedValue([20]);

      dependencies.persistence.getEligibleMentorCandidates
        .mockResolvedValue([
          { mentorId: 30, userId: 130, fullName: "Mentor B" },
        ]);

      dependencies.matcher.matchMentor
        .mockReturnValue({
          status: "FOUND",
          mentorId: 30,
        });

      dependencies.persistence.transferAssignmentMentor
        .mockResolvedValue({
          assignmentId: 1,
          previousMentorId: 10,
          replacementMentorId: 30,
        });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "recovery-lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "REPLACED",
        replacementProcessId: "process-123",
        assignmentId: 1,
        replacementMentorId: 30,
      });

      expect(
        dependencies.matcher.matchMentor
      ).toHaveBeenCalledWith([{ mentorId: 30 }]);

      expect(
        dependencies.persistence.recordReplacementAttempt
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).toHaveBeenCalledTimes(1);
    });

    it("tidak mencatat REJECTED dua kali ketika transfer technical recovery CANDIDATE_INVALID", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.revalidateReplacementContext
        .mockResolvedValue({
          status: "READY",
          context: {
            ...context,
            technicalRetryMentorId: 20,
          },
        });

      dependencies.persistence.revalidateTechnicalRecoveryCandidate
        .mockResolvedValue({
          status: "ELIGIBLE",
          mentorId: 20,
        });

      dependencies.persistence.getAttemptedMentorIds
        .mockResolvedValue([20]);

      dependencies.persistence.getEligibleMentorCandidates
        .mockResolvedValue([
          { mentorId: 30, userId: 130, fullName: "Mentor B" },
        ]);

      dependencies.matcher.matchMentor
        .mockReturnValue({
          status: "FOUND",
          mentorId: 30,
        });

      dependencies.persistence.transferAssignmentMentor
        .mockRejectedValueOnce({ code: "CANDIDATE_INVALID" })
        .mockResolvedValueOnce({
          assignmentId: 1,
          previousMentorId: 10,
          replacementMentorId: 30,
        });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "recovery-lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "REPLACED",
        replacementProcessId: "process-123",
        assignmentId: 1,
        replacementMentorId: 30,
      });

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).toHaveBeenCalledTimes(2);

      expect(
        dependencies.persistence.recordReplacementAttempt
      ).not.toHaveBeenCalled();

      expect(
        dependencies.matcher.matchMentor
      ).toHaveBeenCalledWith([{ mentorId: 30 }]);
    });

    it("menunggu jika handleReplacementCutoff dipanggil sebelum cutoff", async () => {
      const dependencies = createDependencies();

      const result = await handleReplacementCutoff(
        {
          replacementProcessId: "process-123",
          processLockToken: "lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "WAITING_FOR_CUTOFF",
      });

      expect(
        dependencies.persistence.releaseAssignmentMentorWithoutReplacement
      ).not.toHaveBeenCalled();

      expect(
        dependencies.matcher.matchMentor
      ).not.toHaveBeenCalled();
    });

    it("melakukan finalisasi ketika cutoff sudah tercapai", async () => {
      const dependencies = createDependencies();

      const result = await handleReplacementCutoff(
        {
          replacementProcessId: "process-123",
          processLockToken: "lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:45:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "RELEASED_WITHOUT_REPLACEMENT",
        replacementProcessId: "process-123",
        assignmentId: 1,
        triggerType: "PERMISSION",
      });

      expect(
        dependencies.persistence.releaseAssignmentMentorWithoutReplacement
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          replacementProcessId: "process-123",
          processLockToken: "lock-123",
          replacementLockToken: "replacement-lock-123",
          assignmentId: 1,
          currentMentorId: 10,
          triggerType: "PERMISSION",
          permissionId: 5,
          reason: "NO_REPLACEMENT_FOUND",
        })
      );

      expect(
        dependencies.matcher.matchMentor
      ).not.toHaveBeenCalled();
    });

    it("menggunakan alasan finalisasi yang benar untuk ACTIVITY_CONFLICT", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.revalidateReplacementContext
        .mockResolvedValue({
          status: "READY",
          context: {
            ...context,
            triggerType: "ACTIVITY_CONFLICT",
            permissionId: null,
          },
        });

      const result = await handleReplacementCutoff(
        {
          replacementProcessId: "process-123",
          processLockToken: "lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:45:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "RELEASED_WITHOUT_REPLACEMENT",
        replacementProcessId: "process-123",
        assignmentId: 1,
        triggerType: "ACTIVITY_CONFLICT",
      });

      expect(
        dependencies.persistence.releaseAssignmentMentorWithoutReplacement
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          replacementProcessId: "process-123",
          processLockToken: "lock-123",
          replacementLockToken: "replacement-lock-123",
          assignmentId: 1,
          currentMentorId: 10,
          triggerType: "ACTIVITY_CONFLICT",
          permissionId: null,
          reason: "MENTOR_SCHEDULE_CONFLICT_NO_REPLACEMENT",
        })
      );

      expect(
        dependencies.matcher.matchMentor
      ).not.toHaveBeenCalled();
    });

    it("tidak melakukan finalisasi cutoff jika process lock hilang", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.revalidateReplacementContext
        .mockResolvedValue({
          status: "LOCK_LOST",
        });

      const result = await handleReplacementCutoff(
        {
          replacementProcessId: "process-123",
          processLockToken: "expired-lock",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:45:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "LOCK_LOST",
      });

      expect(
        dependencies.persistence.releaseAssignmentMentorWithoutReplacement
      ).not.toHaveBeenCalled();

      expect(
        dependencies.matcher.matchMentor
      ).not.toHaveBeenCalled();
    });

    it("tidak melakukan finalisasi cutoff jika assignment sudah superseded", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.revalidateReplacementContext
        .mockResolvedValue({
          status: "SUPERSEDED",
        });

      const result = await handleReplacementCutoff(
        {
          replacementProcessId: "process-123",
          processLockToken: "lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:45:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "SUPERSEDED",
        replacementProcessId: "process-123",
        assignmentId: undefined,
      });

      expect(
        dependencies.persistence.releaseAssignmentMentorWithoutReplacement
      ).not.toHaveBeenCalled();

      expect(
        dependencies.matcher.matchMentor
      ).not.toHaveBeenCalled();
    });

    it("mengembalikan WAITING_FOR_CUTOFF jika Persistence menolak finalisasi", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.releaseAssignmentMentorWithoutReplacement
        .mockRejectedValue({
          code: "CUTOFF_NOT_REACHED",
        });

      const result = await handleReplacementCutoff(
        {
          replacementProcessId: "process-123",
          processLockToken: "lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:45:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "WAITING_FOR_CUTOFF",
      });

      expect(
        dependencies.persistence.releaseAssignmentMentorWithoutReplacement
      ).toHaveBeenCalledTimes(1);
    });

    it("meneruskan error Persistence yang tidak dikenal saat cutoff", async () => {
      const dependencies = createDependencies();
      const persistenceError = {
        code: "DATABASE_ERROR",
      };

      dependencies.persistence.releaseAssignmentMentorWithoutReplacement
        .mockRejectedValue(persistenceError);

      await expect(
        handleReplacementCutoff(
          {
            replacementProcessId: "process-123",
            processLockToken: "lock-123",
          },
          dependencies as unknown as ReplacementOrchestratorDependencies,
          {
            now: () => new Date("2026-12-13T09:45:00.000Z"),
          }
        )
      ).rejects.toBe(persistenceError);
    });

    it("melakukan finalisasi jika cutoff tercapai saat tidak ada kandidat eligible", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.getEligibleMentorCandidates
        .mockResolvedValue([]);

      dependencies.persistence.scheduleReplacementRetry
        .mockRejectedValue({
          code: "CUTOFF_REACHED",
        });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "RELEASED_WITHOUT_REPLACEMENT",
        replacementProcessId: "process-123",
        assignmentId: 1,
        triggerType: "PERMISSION",
      });

      expect(
        dependencies.matcher.matchMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.releaseAssignmentMentorWithoutReplacement
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          reason: "NO_REPLACEMENT_FOUND",
        })
      );
    });

    it("menjadwalkan retry ketika Matcher tidak menemukan mentor eligible", async () => {
      const dependencies = createDependencies();

      dependencies.matcher.matchMentor.mockReturnValue({
        status: "NO_ELIGIBLE_MENTOR",
        mentorId: null,
      });

      dependencies.persistence.scheduleReplacementRetry
        .mockResolvedValue({
          nextRetryAt: new Date("2026-12-13T09:05:00.000Z"),
        });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toMatchObject({
        status: "WAITING_FOR_RETRY",
        reason: "NO_ELIGIBLE_MENTOR",
      });

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.scheduleReplacementRetry
      ).toHaveBeenCalledWith({
        replacementProcessId: "process-123",
        processLockToken: "lock-123",
        reason: "NO_ELIGIBLE_MENTOR",
      });
    });

    it.each([
      "REPLACEMENT_CANDIDATE_SNAPSHOT_NOT_FOUND",
      "INVALID_REPLACEMENT_CANDIDATE_INPUT",
    ])("meneruskan error Persistence %s saat pencarian kandidat", async (code) => {
      const dependencies = createDependencies();

      dependencies.persistence.getEligibleMentorCandidates
        .mockRejectedValue({ code });

      await expect(
        handleReplacementRetry(
          {
            replacementProcessId: "process-123",
            processLockToken: "process-lock-123",
          },
          dependencies as unknown as ReplacementOrchestratorDependencies,
          {
            now: () => new Date("2026-12-13T09:00:00.000Z"),
          }
        )
      ).rejects.toMatchObject({ code });

      expect(
        dependencies.matcher.matchMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.scheduleReplacementRetry
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.recordReplacementAttempt
      ).not.toHaveBeenCalled();
    });
    it("meneruskan error Persistence yang tidak dikenal saat pencarian kandidat", async () => {
      const dependencies = createDependencies();
      const databaseError = { code: "DATABASE_ERROR" };

      dependencies.persistence.getEligibleMentorCandidates
        .mockRejectedValue(databaseError);

      await expect(
        handleReplacementRetry(
          {
            replacementProcessId: "process-123",
            processLockToken: "lock-123",
          },
          dependencies as unknown as ReplacementOrchestratorDependencies,
          {
            now: () => new Date("2026-12-13T09:00:00.000Z"),
          }
        )
      ).rejects.toBe(databaseError);

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.scheduleReplacementRetry
      ).not.toHaveBeenCalled();
    });

    it("menolak hasil Matcher yang memilih mentor di luar kandidat eligible", async () => {
      const dependencies = createDependencies();

      dependencies.matcher.matchMentor.mockReturnValue({
        status: "FOUND",
        mentorId: 99,
      });

      await expect(
        handleReplacementRetry(
          {
            replacementProcessId: "process-123",
            processLockToken: "lock-123",
          },
          dependencies as unknown as ReplacementOrchestratorDependencies,
          {
            now: () => new Date("2026-12-13T09:00:00.000Z"),
          }
        )
      ).rejects.toThrow(
        "Matcher memilih mentor yang tidak terdapat dalam kandidat eligible"
      );

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.scheduleReplacementRetry
      ).not.toHaveBeenCalled();
    });

    it("menolak mentorId tidak valid dari Matcher", async () => {
      const dependencies = createDependencies();

      dependencies.matcher.matchMentor.mockReturnValue({
        status: "FOUND",
        mentorId: 0,
      });

      await expect(
        handleReplacementRetry(
          {
            replacementProcessId: "process-123",
            processLockToken: "lock-123",
          },
          dependencies as unknown as ReplacementOrchestratorDependencies,
          {
            now: () => new Date("2026-12-13T09:00:00.000Z"),
          }
        )
      ).rejects.toThrow(
        "Matcher memilih mentor yang tidak terdapat dalam kandidat eligible"
      );

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).not.toHaveBeenCalled();
    });

    it("menjadwalkan retry ketika snapshot kandidat kosong", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.saveInitialCandidateSnapshot
        .mockResolvedValue([]);

      dependencies.persistence.scheduleReplacementRetry
        .mockResolvedValue({
          nextRetryAt: new Date("2026-12-13T09:05:00.000Z"),
        });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toMatchObject({
        status: "WAITING_FOR_RETRY",
        reason: "NO_ELIGIBLE_MENTOR",
      });

      expect(
        dependencies.matcher.matchMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).not.toHaveBeenCalled();
    });

    it("menjadwalkan retry ketika seluruh kandidat sudah ditolak", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.getAttemptedMentorIds
        .mockResolvedValue([20, 30]);

      dependencies.persistence.scheduleReplacementRetry
        .mockResolvedValue({
          nextRetryAt: new Date("2026-12-13T09:05:00.000Z"),
        });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toMatchObject({
        status: "WAITING_FOR_RETRY",
        reason: "CANDIDATES_EXHAUSTED",
      });

      expect(
        dependencies.matcher.matchMentor
      ).not.toHaveBeenCalled();

      expect(
        dependencies.persistence.transferAssignmentMentor
      ).not.toHaveBeenCalled();
    });

    it("mengembalikan WAITING_FOR_CUTOFF ketika retry ditolak karena cutoff belum tercapai", async () => {
      const dependencies = createDependencies();

      dependencies.persistence.getEligibleMentorCandidates
        .mockResolvedValue([]);

      dependencies.persistence.scheduleReplacementRetry
        .mockRejectedValue({ code: "CUTOFF_NOT_REACHED" });

      const result = await handleReplacementRetry(
        {
          replacementProcessId: "process-123",
          processLockToken: "lock-123",
        },
        dependencies as unknown as ReplacementOrchestratorDependencies,
        {
          now: () => new Date("2026-12-13T09:00:00.000Z"),
        }
      );

      expect(result).toEqual({
        status: "WAITING_FOR_CUTOFF",
      });

      expect(
        dependencies.persistence.releaseAssignmentMentorWithoutReplacement
      ).not.toHaveBeenCalled();
    });
});

