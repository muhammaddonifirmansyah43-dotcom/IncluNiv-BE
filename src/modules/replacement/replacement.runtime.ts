import {
  claimReplacementProcess,
  getAttemptedMentorIds,
  getDueReplacementProcesses,
  getEligibleMentorCandidates,
  recordReplacementAttempt,
  recordTechnicalRetry,
  releaseAssignmentMentorWithoutReplacement,
  releaseReplacementProcessClaim,
  revalidateReplacementContext,
  revalidateTechnicalRecoveryCandidate,
  saveInitialCandidateSnapshot,
  scheduleReplacementRetry,
  transferAssignmentMentor,
} from "../replacements/replacement.persistence.js";
import { replacementMatcherAdapter } from "./replacement.matcher.adapter.js";
import { createReplacementPersistenceAdapter } from "./replacement.persistence.adapter.js";
import type { ReplacementOrchestratorDependencies } from "./replacement.ports.js";
import {
  startReplacementScheduler,
  type ReplacementSchedulerOptions,
  type ReplacementWorkerRunner,
} from "./replacement.scheduler.js";
import {
  runReplacementWorker,
  type ReplacementWorkerOptions,
  type ReplacementWorkerPersistence,
} from "./replacement.worker.js";

/**
 * Membangun implementasi ReplacementWorkerPersistence konkret
 * yang terhubung ke modul Persistence Replacement.
 */
export function createReplacementWorkerPersistence(): ReplacementWorkerPersistence {
  return {
    getDueReplacementProcesses,
    claimReplacementProcess,
    releaseReplacementProcessClaim,
  };
}

/**
 * Membangun dependency konkret Replacement Orchestrator
 * menggunakan Persistence Adapter dan replacementMatcherAdapter.
 */
export function createReplacementOrchestratorDependencies(
  getNow?: () => Date,
): ReplacementOrchestratorDependencies {
  return {
    persistence: createReplacementPersistenceAdapter({
      revalidateReplacementContext: (input) =>
        revalidateReplacementContext(input, getNow?.()),
      getAttemptedMentorIds,
      saveInitialCandidateSnapshot,
      getEligibleMentorCandidates,
      recordReplacementAttempt,
      revalidateTechnicalRecoveryCandidate: (input) =>
        revalidateTechnicalRecoveryCandidate(input, getNow?.()),
      recordTechnicalRetry,
      scheduleReplacementRetry: (input) =>
        scheduleReplacementRetry(input, getNow?.()),
      transferAssignmentMentor: (input) =>
        transferAssignmentMentor(input, getNow?.()),
      releaseAssignmentMentorWithoutReplacement: (input) =>
        releaseAssignmentMentorWithoutReplacement(input, getNow?.()),
    }),
    matcher: replacementMatcherAdapter,
  };
}

/**
 * Membuat runner Replacement Worker dengan dependency database nyata.
 */
export function createReplacementWorkerRunner(
  options: ReplacementWorkerOptions = {},
): ReplacementWorkerRunner {
  const getNow =
    options.clock ?? (options.now ? () => options.now as Date : undefined);
  const workerPersistence = createReplacementWorkerPersistence();
  const dependencies = createReplacementOrchestratorDependencies(getNow);

  return () => runReplacementWorker(workerPersistence, dependencies, options);
}

export interface ReplacementRuntimeOptions extends ReplacementSchedulerOptions {
  workerOptions?: ReplacementWorkerOptions;
}

/**
 * Mengaktifkan Replacement Worker Scheduler dengan dependency nyata.
 */
export function startReplacementWorkerRuntime(
  options: ReplacementRuntimeOptions,
): () => void {
  const runner = createReplacementWorkerRunner(options.workerOptions);

  return startReplacementScheduler(runner, {
    pollIntervalMs: options.pollIntervalMs,
    runImmediately: options.runImmediately,
  });
}
