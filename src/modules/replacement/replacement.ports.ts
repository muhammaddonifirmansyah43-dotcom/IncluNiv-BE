import type {
  EligibleMentorCandidate,
  MatcherResult,
  MentorCandidate,
  RevalidateReplacementContextResult,
  ReplacementErrorCode,
  ReplacementFinalizeReason,
  ReplacementTriggerType,
  ReplacementWaitingReason,
} from "./replacement.types";

export interface RevalidateReplacementContextInput {
  replacementProcessId: string;
  processLockToken: string;
}

export interface SaveInitialCandidateSnapshotInput {
  replacementProcessId: string;
  processLockToken: string;
}

export interface RecordReplacementAttemptInput {
  replacementProcessId: string;
  processLockToken: string;
  mentorId: number;
  status: "REJECTED";
  failureReason: "CANDIDATE_INVALID";
}

export interface TechnicalRetryState {
  mentorId: number;
  technicalRetryCount: number;
  technicalRecoveryPending: boolean;
}

export interface RecordTechnicalRetryInput {
  replacementProcessId: string;
  processLockToken: string;
  mentorId: number;
}

export interface ScheduleReplacementRetryInput {
  replacementProcessId: string;
  processLockToken: string;
  reason: ReplacementWaitingReason;
}

export interface ScheduleReplacementRetryResult {
  nextRetryAt: Date;
}

export interface GetEligibleMentorCandidatesInput {
  replacementProcessId: string;
  processLockToken: string;
  replacementLockToken: string;
  assignmentId: number;
  candidateMentorIds: number[];
  excludedMentorIds: number[];
}

export interface RevalidateTechnicalRecoveryCandidateInput {
  replacementProcessId: string;
  processLockToken: string;
  replacementLockToken: string;
  assignmentId: number;
  mentorId: number;
}

export type RevalidateTechnicalRecoveryCandidateResult =
  | {
      status: "ELIGIBLE";
      mentorId: number;
    }
  | {
      status: "REJECTED";
      mentorId: number;
      reason: "SCHEDULE_CONFLICT" | "ASSIGNMENT_CONFLICT";
    };
export interface TransferAssignmentMentorInput {
  replacementProcessId: string;
  processLockToken: string;
  replacementLockToken: string;
  assignmentId: number;
  currentMentorId: number;
  replacementMentorId: number;
  triggerType: ReplacementTriggerType;
  permissionId: number | null;
}

export interface TransferAssignmentMentorResult {
  assignmentId: number;
  previousMentorId: number;
  replacementMentorId: number;
}

export interface ReleaseAssignmentWithoutReplacementInput {
  replacementProcessId: string;
  processLockToken: string;
  replacementLockToken: string;
  assignmentId: number;
  currentMentorId: number;
  triggerType: ReplacementTriggerType;
  permissionId: number | null;
  reason: ReplacementFinalizeReason;
}

export interface ReplacementPersistencePort {
  revalidateReplacementContext(
    input: RevalidateReplacementContextInput
  ): Promise<RevalidateReplacementContextResult>;


  getAttemptedMentorIds(input: {
    replacementProcessId: string;
    processLockToken: string;
  }): Promise<number[]>;

  saveInitialCandidateSnapshot(
    input: SaveInitialCandidateSnapshotInput
  ): Promise<number[]>;

  getEligibleMentorCandidates(
    input: GetEligibleMentorCandidatesInput
  ): Promise<MentorCandidate[]>;

  recordReplacementAttempt(
    input: RecordReplacementAttemptInput
  ): Promise<void>;

  /**
   * Memvalidasi ulang kandidat technical recovery.
   * Jika REJECTED, Persistence secara atomik mencatat REJECTED
   * dan mereset technicalRetryMentorId, technicalRetryCount,
   * serta technicalRecoveryPending.
   */
  revalidateTechnicalRecoveryCandidate(
    input: RevalidateTechnicalRecoveryCandidateInput
  ): Promise<RevalidateTechnicalRecoveryCandidateResult>;

  /**
   * Memperbarui state technical retry saja.
   * Tidak mengubah status ReplacementProcess maupun lock.
   */
  recordTechnicalRetry(
    input: RecordTechnicalRetryInput
  ): Promise<TechnicalRetryState>;

  /**
   * Menjadwalkan retry dengan validasi cutoff H-15 secara atomik.
   * Jika cutoff sudah tercapai, lempar CUTOFF_REACHED
   * tanpa mengubah status, jadwal retry, atau lock.
   */
  scheduleReplacementRetry(
    input: ScheduleReplacementRetryInput
  ): Promise<ScheduleReplacementRetryResult>;

  transferAssignmentMentor(
    input: TransferAssignmentMentorInput
  ): Promise<TransferAssignmentMentorResult>;

  releaseAssignmentMentorWithoutReplacement(
    input: ReleaseAssignmentWithoutReplacementInput
  ): Promise<void>;
}

export interface ReplacementMatcherPort {
  matchMentor(
    candidates: EligibleMentorCandidate[]
  ): MatcherResult;
}

export interface ReplacementOrchestratorDependencies {
  persistence: ReplacementPersistencePort;
  matcher: ReplacementMatcherPort;
}

export interface ReplacementPersistenceError extends Error {
  code: ReplacementErrorCode;
}



