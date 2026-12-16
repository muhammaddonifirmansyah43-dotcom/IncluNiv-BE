import {
  handleReplacementRetry,
  handleReplacementCutoff,
} from "./replacement.orchestrator";

import type {
  ReplacementOrchestratorDependencies,
} from "./replacement.ports";

import type {
  ReplacementOrchestratorOptions,
} from "./replacement.orchestrator";

import type {
  HandleReplacementRetryInput,
  HandleReplacementCutoffInput,
  ReplacementOutcome,
} from "./replacement.types";

/**
 * Tugas Replacement yang sudah berhasil diklaim.
 *
 * Kontrak internal sementara, bukan bentuk tabel atau DTO Persistence.
 * Claim dan penyediaan processLockToken tetap menjadi tanggung jawab
 * Persistence Adapter setelah kontrak Naura tersedia.
 */
export type ClaimedReplacementTask =
  | {
      kind: "RETRY";
      input: HandleReplacementRetryInput;
    }
  | {
      kind: "CUTOFF";
      input: HandleReplacementCutoffInput;
    };

/**
 * Memproses satu ReplacementProcess yang sudah diklaim.
 *
 * Worker hanya mengarahkan tugas ke Orchestrator.
 * Perubahan database, transfer, retry, dan finalisasi tetap
 * ditangani Orchestrator melalui Persistence Port.
 *
 * Error yang tidak dapat ditangani Orchestrator diteruskan
 * kepada pemanggil. Worker tidak membuat keputusan claim/recovery
 * sendiri karena mekanismenya menunggu kontrak Persistence final.
 */
export async function processClaimedReplacementTask(
  task: ClaimedReplacementTask,
  dependencies: ReplacementOrchestratorDependencies,
  options: ReplacementOrchestratorOptions = {},
): Promise<ReplacementOutcome> {
  if (
    !task ||
    !task.input ||
    typeof task.input.replacementProcessId !== "string" ||
    task.input.replacementProcessId.trim().length === 0 ||
    typeof task.input.processLockToken !== "string" ||
    task.input.processLockToken.trim().length === 0
  ) {
    throw new TypeError("Claimed Replacement task tidak valid.");
  }

  switch (task.kind) {
    case "RETRY":
      return handleReplacementRetry(
        task.input,
        dependencies,
        options,
      );

    case "CUTOFF":
      return handleReplacementCutoff(
        task.input,
        dependencies,
        options,
      );

    default: {
      const exhaustiveCheck: never = task;
      throw new Error(
        `Jenis Replacement task tidak dikenal: ${String(exhaustiveCheck)}`,
      );
    }
  }
}

export const DEFAULT_REPLACEMENT_WORKER_LIMIT = 20;
export const DEFAULT_REPLACEMENT_LOCK_DURATION_MS = 60_000;

export interface DueReplacementProcessSummary {
  replacementProcessId: string;
  assignmentId: number;
  triggerType: "PERMISSION" | "ACTIVITY_CONFLICT";
  status: "PENDING" | "PROCESSING" | "RETRY_WAIT";
  nextRetryAt: Date | null;
  processLockUntil: Date | null;
  startAt: Date;
  cutoffReached: boolean;
}

export type ClaimReplacementProcessResult =
  | {
      claimed: true;
      task: ClaimedReplacementTask;
      assignmentId: number;
      replacementLockToken: string;
      lockUntil: Date;
    }
  | {
      claimed: false;
      reason:
        | "NOT_FOUND"
        | "ALREADY_COMPLETED"
        | "ALREADY_CLAIMED"
        | "ASSIGNMENT_LOCKED_BY_OTHER_PROCESS"
        | "NOT_DUE";
    };

export interface ReplacementWorkerPersistence {
  getDueReplacementProcesses(input?: {
    limit?: number;
    now?: Date;
  }): Promise<DueReplacementProcessSummary[]>;

  claimReplacementProcess(input: {
    replacementProcessId: string;
    lockDurationMs: number;
    now?: Date;
  }): Promise<ClaimReplacementProcessResult>;

  releaseReplacementProcessClaim(input: {
    replacementProcessId: string;
    processLockToken: string;
    retryDelayMs?: number;
    now?: Date;
  }): Promise<"RELEASED" | "CLAIM_LOST" | "ALREADY_COMPLETED">;
}

export interface ReplacementWorkerOptions {
  limit?: number;
  lockDurationMs?: number;
  now?: Date;
  clock?: () => Date;
}

export interface ReplacementWorkerRunResult {
  status: "COMPLETED";
  totalDue: number;
  claimed: number;
  replaced: number;
  waitingForRetry: number;
  releasedWithoutReplacement: number;
  superseded: number;
  lockLost: number;
  waitingForCutoff: number;
  skipped: number;
  failed: number;
  errors: string[];
}

function getErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }

  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

/**
 * Menjalankan satu siklus Replacement Worker:
 * mengambil proses yang jatuh tempo (RETRY / CUTOFF / stale lock),
 * melakukan claim atomik, lalu menjalankan Replacement Orchestrator.
 */
export async function runReplacementWorker(
  workerPersistence: ReplacementWorkerPersistence,
  dependencies: ReplacementOrchestratorDependencies,
  options: ReplacementWorkerOptions = {},
): Promise<ReplacementWorkerRunResult> {
  const limit = options.limit ?? DEFAULT_REPLACEMENT_WORKER_LIMIT;
  const lockDurationMs =
    options.lockDurationMs ?? DEFAULT_REPLACEMENT_LOCK_DURATION_MS;

  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError("limit harus berupa bilangan bulat minimal 1.");
  }

  if (!Number.isInteger(lockDurationMs) || lockDurationMs < 1) {
    throw new RangeError(
      "lockDurationMs harus berupa bilangan bulat positif.",
    );
  }

  if (
    options.now !== undefined &&
    (!(options.now instanceof Date) || Number.isNaN(options.now.getTime()))
  ) {
    throw new RangeError("now harus berupa tanggal yang valid.");
  }

  const getCurrentTime =
    options.clock ??
    (() => (options.now ? new Date(options.now.getTime()) : new Date()));

  const dueProcesses = await workerPersistence.getDueReplacementProcesses({
    limit,
    now: getCurrentTime(),
  });

  let claimed = 0;
  let replaced = 0;
  let waitingForRetry = 0;
  let releasedWithoutReplacement = 0;
  let superseded = 0;
  let lockLost = 0;
  let waitingForCutoff = 0;
  let skipped = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const due of dueProcesses) {
    let claimedTask: ClaimedReplacementTask | null = null;
    let ownershipResolved = false;

    try {
      const claimResult = await workerPersistence.claimReplacementProcess({
        replacementProcessId: due.replacementProcessId,
        lockDurationMs,
        now: getCurrentTime(),
      });

      if (!claimResult.claimed) {
        skipped++;
        continue;
      }

      claimed++;
      claimedTask = claimResult.task;

      const outcome = await processClaimedReplacementTask(
        claimedTask,
        dependencies,
        { now: getCurrentTime },
      );

      switch (outcome.status) {
        case "REPLACED":
          replaced++;
          ownershipResolved = true;
          break;

        case "WAITING_FOR_RETRY":
          waitingForRetry++;
          ownershipResolved = true;
          break;

        case "RELEASED_WITHOUT_REPLACEMENT":
          releasedWithoutReplacement++;
          ownershipResolved = true;
          break;

        case "SUPERSEDED":
          superseded++;
          ownershipResolved = true;
          break;

        case "LOCK_LOST":
          lockLost++;
          ownershipResolved = true;
          break;

        case "WAITING_FOR_CUTOFF":
          waitingForCutoff++;
          break;
      }

      if (!ownershipResolved && claimedTask) {
        await workerPersistence.releaseReplacementProcessClaim({
          replacementProcessId: claimedTask.input.replacementProcessId,
          processLockToken: claimedTask.input.processLockToken,
          now: getCurrentTime(),
        });
      }
    } catch (error) {
      if (getErrorCode(error) === "PROCESS_ALREADY_COMPLETED") {
        skipped++;
        continue;
      }

      failed++;
      errors.push(
        `ReplacementProcess ${due.replacementProcessId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );

      if (claimedTask && !ownershipResolved) {
        try {
          await workerPersistence.releaseReplacementProcessClaim({
            replacementProcessId: claimedTask.input.replacementProcessId,
            processLockToken: claimedTask.input.processLockToken,
            now: getCurrentTime(),
          });
        } catch (releaseError) {
          errors.push(
            `Gagal melepaskan claim ${claimedTask.input.replacementProcessId}: ${
              releaseError instanceof Error
                ? releaseError.message
                : String(releaseError)
            }`,
          );
        }
      }
    }
  }

  return {
    status: "COMPLETED",
    totalDue: dueProcesses.length,
    claimed,
    replaced,
    waitingForRetry,
    releasedWithoutReplacement,
    superseded,
    lockLost,
    waitingForCutoff,
    skipped,
    failed,
    errors,
  };
}
