export type ReplacementTriggerType =
  | "PERMISSION"
  | "ACTIVITY_CONFLICT";

export type ReplacementProcessStatus =
  | "PENDING"
  | "PROCESSING"
  | "RETRY_WAIT"
  | "REPLACED"
  | "RELEASED_WITHOUT_REPLACEMENT"
  | "SUPERSEDED";

export type ReplacementAttemptStatus =
  | "REJECTED"
  | "TRANSFERRED";

export type AssignmentReplacementStatus =
  | "PENDING"
  | "ACCEPTED"
  | "ONGOING"
  | "COMPLETED"
  | "CANCELLED"
  | "UNFULFILLED";

export type ReplacementFinalizeReason =
  | "NO_REPLACEMENT_FOUND"
  | "MENTOR_SCHEDULE_CONFLICT_NO_REPLACEMENT";

export type ReplacementErrorCode =
  | "PROCESS_NOT_FOUND"
  | "ASSIGNMENT_NOT_FOUND"
  | "PROCESS_LOCK_INVALID"
  | "INVALID_REPLACEMENT_PROCESS_LOCK_INPUT"
  | "ASSIGNMENT_LOCK_INVALID"
  | "ASSIGNMENT_OWNED_BY_OTHER_PROCESS"
  | "PROCESS_ALREADY_COMPLETED"
  | "CUTOFF_REACHED"
  | "CUTOFF_NOT_REACHED"
  | "TRIGGER_MISMATCH"
  | "INVALID_FINALIZATION_REASON"
  | "INVALID_UNFULFILLED_REASON_FOR_TRIGGER"
  | "CANDIDATE_INVALID"
  | "SERIALIZATION_CONFLICT"
  | "ATTEMPT_ALREADY_EXISTS"
  | "REPLACEMENT_CANDIDATE_SNAPSHOT_NOT_FOUND"
  | "INVALID_REPLACEMENT_CANDIDATE_INPUT"
  | "INVALID_REPLACEMENT_ATTEMPT_INPUT"
  | "INVALID_TECHNICAL_RETRY_INPUT"
  | "TECHNICAL_RETRY_STATE_INVALID"
  | "INVALID_ACTIVITY_CONFLICT_INPUT";

export type ReplacementWaitingReason =
  | "NO_ELIGIBLE_MENTOR"
  | "CANDIDATES_EXHAUSTED"
  | "SERIALIZATION_RETRY"
  | "SERIALIZATION_RETRY_EXHAUSTED";

/**
 * Input dari Replacement Retry Worker.
 */
export interface HandleReplacementRetryInput {
  replacementProcessId: string;
  processLockToken: string;
}

/**
 * Input dari Replacement Cutoff Worker.
 */
export interface HandleReplacementCutoffInput {
  replacementProcessId: string;
  processLockToken: string;
}

/**
 * Hasil akhir Replacement Orchestrator.
 */
export type ReplacementOutcome =
  | {
      status: "REPLACED";
      replacementProcessId: string;
      assignmentId: number;
      replacementMentorId: number;
    }
  | {
      status: "WAITING_FOR_RETRY";
      replacementProcessId: string;
      assignmentId: number;
      nextRetryAt: Date;
      reason: ReplacementWaitingReason;
    }
  | {
      status: "RELEASED_WITHOUT_REPLACEMENT";
      replacementProcessId: string;
      assignmentId: number;
      triggerType: ReplacementTriggerType;
    }
  | {
      status: "SUPERSEDED";
      replacementProcessId: string;
      assignmentId: number;
    }
  | {
      status: "LOCK_LOST";
    }
  | {
      status: "WAITING_FOR_CUTOFF";
    };
/**
 * Konteks Assignment dari Persistence.
 */
export interface AssignmentReplacementContext {
  assignmentId: number;
  status: AssignmentReplacementStatus;
  startAt: Date;
  endAt: Date;

  student: {
    studentId: number;
    userId: number;
    fullName: string;
  };

  currentMentor: {
    mentorId: number;
    userId: number;
    fullName: string;
  } | null;
}


/**
 * Konteks Assignment yang sudah divalidasi Persistence.
 * READY menjamin currentMentor tidak null.
 */
export interface RevalidatedReplacementContext
  extends Omit<AssignmentReplacementContext, "currentMentor"> {
  currentMentor: NonNullable<
    AssignmentReplacementContext["currentMentor"]
  >;

  triggerType: ReplacementTriggerType;
  permissionId: number | null;
  replacementLockToken: string;
  technicalRetryMentorId: number | null;
}

export type RevalidateReplacementContextResult =
  | {
      status: "READY";
      context: RevalidatedReplacementContext;
    }
  | {
      status: "SUPERSEDED";
      assignmentId: number;
    }
  | {
      status: "LOCK_LOST";
    };

/**
 * Kandidat eligible yang diterima Matcher.
 */
export interface EligibleMentorCandidate {
  mentorId: number;
}

/**
 * Hasil pemilihan kandidat oleh Matcher.
 */
export type MatcherResult =
  | {
      status: "FOUND";
      mentorId: number;
    }
  | {
      status: "NO_ELIGIBLE_MENTOR";
      mentorId: null;
    };

/**
 * Struktur kandidat lengkap dari Persistence.
 */
export interface MentorCandidate {
  mentorId: number;
  userId: number;
  fullName: string;
}


