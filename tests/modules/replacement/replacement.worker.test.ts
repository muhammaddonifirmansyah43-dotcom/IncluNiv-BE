import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  handleReplacementRetryMock,
  handleReplacementCutoffMock,
} = vi.hoisted(() => ({
  handleReplacementRetryMock: vi.fn(),
  handleReplacementCutoffMock: vi.fn(),
}));

vi.mock("../../../src/modules/replacement/replacement.orchestrator", () => ({
  handleReplacementRetry: handleReplacementRetryMock,
  handleReplacementCutoff: handleReplacementCutoffMock,
}));

import {
  processClaimedReplacementTask,
  runReplacementWorker,
} from "../../../src/modules/replacement/replacement.worker";

import type {
  ClaimedReplacementTask,
  DueReplacementProcessSummary,
  ReplacementWorkerPersistence,
} from "../../../src/modules/replacement/replacement.worker";

import { startReplacementScheduler } from "../../../src/modules/replacement/replacement.scheduler";

import type {
  ReplacementOrchestratorDependencies,
} from "../../../src/modules/replacement/replacement.ports";

import type {
  ReplacementOutcome,
} from "../../../src/modules/replacement/replacement.types";

import type {
  ReplacementOrchestratorOptions,
} from "../../../src/modules/replacement/replacement.orchestrator";

const dependencies = {} as ReplacementOrchestratorDependencies;

const options: ReplacementOrchestratorOptions = {
  now: () => new Date("2026-12-16T02:00:00.000Z"),
};

const retryOutcome: ReplacementOutcome = {
  status: "REPLACED",
  replacementProcessId: "process-123",
  assignmentId: 101,
  replacementMentorId: 20,
};

const cutoffOutcome: ReplacementOutcome = {
  status: "RELEASED_WITHOUT_REPLACEMENT",
  replacementProcessId: "process-456",
  assignmentId: 102,
  triggerType: "PERMISSION",
};

beforeEach(() => {
  vi.clearAllMocks();

  handleReplacementRetryMock.mockResolvedValue(retryOutcome);
  handleReplacementCutoffMock.mockResolvedValue(cutoffOutcome);
});

describe("Replacement Worker", () => {
  it("mengarahkan task RETRY ke handleReplacementRetry", async () => {
    const task: ClaimedReplacementTask = {
      kind: "RETRY",
      input: {
        replacementProcessId: "process-123",
        processLockToken: "lock-123",
      },
    };

    const result = await processClaimedReplacementTask(
      task,
      dependencies,
      options,
    );

    expect(result).toEqual(retryOutcome);

    expect(handleReplacementRetryMock).toHaveBeenCalledWith(
      task.input,
      dependencies,
      options,
    );

    expect(handleReplacementCutoffMock).not.toHaveBeenCalled();
  });

  it("mengarahkan task CUTOFF ke handleReplacementCutoff", async () => {
    const task: ClaimedReplacementTask = {
      kind: "CUTOFF",
      input: {
        replacementProcessId: "process-456",
        processLockToken: "lock-456",
      },
    };

    const result = await processClaimedReplacementTask(
      task,
      dependencies,
      options,
    );

    expect(result).toEqual(cutoffOutcome);

    expect(handleReplacementCutoffMock).toHaveBeenCalledWith(
      task.input,
      dependencies,
      options,
    );

    expect(handleReplacementRetryMock).not.toHaveBeenCalled();
  });

  it("menggunakan options default jika tidak diberikan", async () => {
    const task: ClaimedReplacementTask = {
      kind: "RETRY",
      input: {
        replacementProcessId: "process-123",
        processLockToken: "lock-123",
      },
    };

    await processClaimedReplacementTask(task, dependencies);

    expect(handleReplacementRetryMock).toHaveBeenCalledWith(
      task.input,
      dependencies,
      {},
    );
  });

  it.each([
    ["task null", null],
    ["input tidak tersedia", { kind: "RETRY" }],
    ["input null", { kind: "RETRY", input: null }],
    [
      "replacementProcessId kosong",
      {
        kind: "RETRY",
        input: {
          replacementProcessId: " ",
          processLockToken: "lock-123",
        },
      },
    ],
    [
      "processLockToken kosong",
      {
        kind: "RETRY",
        input: {
          replacementProcessId: "process-123",
          processLockToken: " ",
        },
      },
    ],
  ])("menolak %s", async (_scenario, task) => {
    await expect(
      processClaimedReplacementTask(
        task as ClaimedReplacementTask,
        dependencies,
      ),
    ).rejects.toThrow(TypeError);

    expect(handleReplacementRetryMock).not.toHaveBeenCalled();
    expect(handleReplacementCutoffMock).not.toHaveBeenCalled();
  });

  it("menolak jenis task yang tidak dikenal", async () => {
    const task = {
      kind: "UNKNOWN",
      input: {
        replacementProcessId: "process-123",
        processLockToken: "lock-123",
      },
    } as unknown as ClaimedReplacementTask;

    await expect(
      processClaimedReplacementTask(task, dependencies),
    ).rejects.toThrow("Jenis Replacement task tidak dikenal");

    expect(handleReplacementRetryMock).not.toHaveBeenCalled();
    expect(handleReplacementCutoffMock).not.toHaveBeenCalled();
  });

  it("meneruskan error dari Replacement Retry Orchestrator", async () => {
    handleReplacementRetryMock.mockRejectedValue(
      new Error("Simulated retry error"),
    );

    const task: ClaimedReplacementTask = {
      kind: "RETRY",
      input: {
        replacementProcessId: "process-123",
        processLockToken: "lock-123",
      },
    };

    await expect(
      processClaimedReplacementTask(task, dependencies),
    ).rejects.toThrow("Simulated retry error");
  });

  it("meneruskan error dari Replacement Cutoff Orchestrator", async () => {
    handleReplacementCutoffMock.mockRejectedValue(
      new Error("Simulated cutoff error"),
    );

    const task: ClaimedReplacementTask = {
      kind: "CUTOFF",
      input: {
        replacementProcessId: "process-456",
        processLockToken: "lock-456",
      },
    };

    await expect(
      processClaimedReplacementTask(task, dependencies),
    ).rejects.toThrow("Simulated cutoff error");
  });
});

function createWorkerPersistenceMock(
  dueProcesses: DueReplacementProcessSummary[] = [],
  overrides: Partial<ReplacementWorkerPersistence> = {},
): ReplacementWorkerPersistence {
  return {
    getDueReplacementProcesses: vi.fn().mockResolvedValue(dueProcesses),
    claimReplacementProcess: vi.fn().mockResolvedValue({
      claimed: true,
      task: {
        kind: "RETRY",
        input: {
          replacementProcessId: "process-1",
          processLockToken: "lock-1",
        },
      },
      assignmentId: 101,
      replacementLockToken: "assign-lock-1",
      lockUntil: new Date("2026-12-16T02:05:00.000Z"),
    }),
    releaseReplacementProcessClaim: vi.fn().mockResolvedValue("RELEASED"),
    ...overrides,
  };
}

describe("runReplacementWorker()", () => {
  const dueRetry: DueReplacementProcessSummary = {
    replacementProcessId: "process-1",
    assignmentId: 101,
    triggerType: "PERMISSION",
    status: "PENDING",
    nextRetryAt: null,
    processLockUntil: null,
    startAt: new Date("2026-12-16T05:00:00.000Z"),
    cutoffReached: false,
  };

  it("mengembalikan COMPLETED dengan nol proses jika tidak ada task due", async () => {
    const workerPersistence = createWorkerPersistenceMock([]);

    const result = await runReplacementWorker(workerPersistence, dependencies, {
      now: new Date("2026-12-16T02:00:00.000Z"),
    });

    expect(result).toEqual({
      status: "COMPLETED",
      totalDue: 0,
      claimed: 0,
      replaced: 0,
      waitingForRetry: 0,
      releasedWithoutReplacement: 0,
      superseded: 0,
      lockLost: 0,
      waitingForCutoff: 0,
      skipped: 0,
      failed: 0,
      errors: [],
    });
  });

  it("melakukan claim task RETRY dan menghitung hasil REPLACED", async () => {
    const workerPersistence = createWorkerPersistenceMock([dueRetry]);

    const result = await runReplacementWorker(workerPersistence, dependencies, {
      limit: 10,
      lockDurationMs: 60_000,
      now: new Date("2026-12-16T02:00:00.000Z"),
    });

    expect(result.claimed).toBe(1);
    expect(result.replaced).toBe(1);
    expect(result.failed).toBe(0);
    expect(workerPersistence.releaseReplacementProcessClaim).not.toHaveBeenCalled();
  });

  it("melakukan claim task CUTOFF dan menghitung hasil RELEASED_WITHOUT_REPLACEMENT", async () => {
    const dueCutoff: DueReplacementProcessSummary = {
      ...dueRetry,
      replacementProcessId: "process-456",
      cutoffReached: true,
    };

    const workerPersistence = createWorkerPersistenceMock([dueCutoff], {
      claimReplacementProcess: vi.fn().mockResolvedValue({
        claimed: true,
        task: {
          kind: "CUTOFF",
          input: {
            replacementProcessId: "process-456",
            processLockToken: "lock-456",
          },
        },
        assignmentId: 102,
        replacementLockToken: "assign-lock-456",
        lockUntil: new Date("2026-12-16T02:05:00.000Z"),
      }),
    });

    const result = await runReplacementWorker(workerPersistence, dependencies, {
      now: new Date("2026-12-16T02:00:00.000Z"),
    });

    expect(result.claimed).toBe(1);
    expect(result.releasedWithoutReplacement).toBe(1);
    expect(handleReplacementCutoffMock).toHaveBeenCalledOnce();
  });

  it("melewati proses jika claim ditolak worker lain", async () => {
    const workerPersistence = createWorkerPersistenceMock([dueRetry], {
      claimReplacementProcess: vi.fn().mockResolvedValue({
        claimed: false,
        reason: "ALREADY_CLAIMED",
      }),
    });

    const result = await runReplacementWorker(workerPersistence, dependencies, {
      now: new Date("2026-12-16T02:00:00.000Z"),
    });

    expect(result.claimed).toBe(0);
    expect(result.skipped).toBe(1);
    expect(handleReplacementRetryMock).not.toHaveBeenCalled();
  });

  it("melepaskan claim jika Orchestrator melempar error", async () => {
    handleReplacementRetryMock.mockRejectedValue(new Error("DB transient failure"));

    const workerPersistence = createWorkerPersistenceMock([dueRetry]);

    const result = await runReplacementWorker(workerPersistence, dependencies, {
      now: new Date("2026-12-16T02:00:00.000Z"),
    });

    expect(result.claimed).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(workerPersistence.releaseReplacementProcessClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        replacementProcessId: "process-1",
        processLockToken: "lock-1",
      }),
    );
  });

  it("melepaskan claim jika outcome WAITING_FOR_CUTOFF", async () => {
    handleReplacementCutoffMock.mockResolvedValue({
      status: "WAITING_FOR_CUTOFF",
    });

    const workerPersistence = createWorkerPersistenceMock([dueRetry], {
      claimReplacementProcess: vi.fn().mockResolvedValue({
        claimed: true,
        task: {
          kind: "CUTOFF",
          input: {
            replacementProcessId: "process-1",
            processLockToken: "lock-1",
          },
        },
        assignmentId: 101,
        replacementLockToken: "assign-lock-1",
        lockUntil: new Date("2026-12-16T02:05:00.000Z"),
      }),
    });

    const result = await runReplacementWorker(workerPersistence, dependencies, {
      now: new Date("2026-12-16T02:00:00.000Z"),
    });

    expect(result.waitingForCutoff).toBe(1);
    expect(workerPersistence.releaseReplacementProcessClaim).toHaveBeenCalledOnce();
  });

  it("menolak limit dan lockDurationMs tidak valid", async () => {
    const workerPersistence = createWorkerPersistenceMock([]);

    await expect(
      runReplacementWorker(workerPersistence, dependencies, { limit: 0 }),
    ).rejects.toThrow(RangeError);

    await expect(
      runReplacementWorker(workerPersistence, dependencies, { lockDurationMs: 0 }),
    ).rejects.toThrow(RangeError);
  });
});

describe("startReplacementScheduler()", () => {
  it("menjalankan worker dan dapat dihentikan dengan stop()", async () => {
    vi.useFakeTimers();
    const runner = vi.fn().mockResolvedValue({
      status: "COMPLETED",
      totalDue: 0,
      claimed: 0,
      replaced: 0,
      waitingForRetry: 0,
      releasedWithoutReplacement: 0,
      superseded: 0,
      lockLost: 0,
      waitingForCutoff: 0,
      skipped: 0,
      failed: 0,
      errors: [],
    });

    const stop = startReplacementScheduler(runner, {
      pollIntervalMs: 1000,
      runImmediately: true,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(runner).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(runner).toHaveBeenCalledTimes(2);

    stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(runner).toHaveBeenCalledTimes(2);

    vi.useRealTimers();
  });
});
