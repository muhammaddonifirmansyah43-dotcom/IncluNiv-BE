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
