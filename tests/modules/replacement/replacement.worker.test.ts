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
} from "../../../src/modules/replacement/replacement.worker";

import type {
  ClaimedReplacementTask,
} from "../../../src/modules/replacement/replacement.worker";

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
