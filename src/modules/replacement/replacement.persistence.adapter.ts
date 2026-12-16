import type {
  ReplacementPersistencePort,
} from "./replacement.ports";

/**
 * Lima operasi Candidate Persistence yang sudah disiapkan
 * dalam kontrak ReplacementPersistencePort.
 *
 * Interface ini masih mengikuti kontrak Doni dan perlu
 * dicocokkan dengan implementasi final Naura.
 */
export type ReplacementCandidatePersistenceOperations = Pick<
  ReplacementPersistencePort,
  | "saveInitialCandidateSnapshot"
  | "getAttemptedMentorIds"
  | "getEligibleMentorCandidates"
  | "recordReplacementAttempt"
  | "recordTechnicalRetry"
>;

/**
 * Adapter untuk menghubungkan Candidate Persistence
 * dengan Replacement Orchestrator.
 *
 * Tidak menjalankan query database secara langsung.
 * Error dan hasil Persistence diteruskan apa adanya.
 */
export function createReplacementCandidatePersistenceAdapter(
  persistence: ReplacementCandidatePersistenceOperations,
): ReplacementCandidatePersistenceOperations {
  return {
    saveInitialCandidateSnapshot: (input) =>
      persistence.saveInitialCandidateSnapshot(input),

    getAttemptedMentorIds: (input) =>
      persistence.getAttemptedMentorIds(input),

    getEligibleMentorCandidates: (input) =>
      persistence.getEligibleMentorCandidates(input),

    recordReplacementAttempt: (input) =>
      persistence.recordReplacementAttempt(input),

    recordTechnicalRetry: (input) =>
      persistence.recordTechnicalRetry(input),
  };
}
