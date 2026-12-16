import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startInitialMatchingScheduler } from "../../../src/modules/scheduling/schedulers/initial-matching.scheduler";
import type { InitialMatchingWorkerResult } from "../../../src/modules/scheduling/workers/initial-matching.worker";

function createEmptyResult(): InitialMatchingWorkerResult {
  return {
    status: "COMPLETED",
    totalDue: 0,
    claimed: 0,
    assigned: 0,
    alreadyAssigned: 0,
    retryScheduled: 0,
    unfulfilled: 0,
    skipped: 0,
    failed: 0,
    errors: [],
  };
}

describe("startInitialMatchingScheduler()", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("menolak pollIntervalMs yang tidak valid", () => {
    const runner = vi.fn(async () => createEmptyResult());

    expect(() =>
      startInitialMatchingScheduler(runner, { pollIntervalMs: 0 }),
    ).toThrow(RangeError);

    expect(() =>
      startInitialMatchingScheduler(runner, { pollIntervalMs: -100 }),
    ).toThrow(RangeError);
  });

  it("langsung menjalankan worker jika runImmediately true dan tidak overlap", async () => {
    let resolveFirstRun: (() => void) | null = null;
    const runner = vi.fn(
      () =>
        new Promise<InitialMatchingWorkerResult>((resolve) => {
          resolveFirstRun = () => resolve(createEmptyResult());
        }),
    );

    const stop = startInitialMatchingScheduler(runner, {
      pollIntervalMs: 500,
      runImmediately: true,
    });

    expect(runner).toHaveBeenCalledTimes(1);

    // Maju melebihi interval saat run pertama belum selesai -> tidak boleh overlap
    await vi.advanceTimersByTimeAsync(1_500);
    expect(runner).toHaveBeenCalledTimes(1);

    // Selesaikan run pertama -> polling berikutnya dijadwalkan setelah 500 ms
    resolveFirstRun?.();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(500);
    expect(runner).toHaveBeenCalledTimes(2);

    stop();
  });

  it("menunggu interval jika runImmediately false dan berhenti saat stop() dipanggil", async () => {
    const runner = vi.fn(async () => createEmptyResult());

    const stop = startInitialMatchingScheduler(runner, {
      pollIntervalMs: 1_000,
      runImmediately: false,
    });

    expect(runner).toHaveBeenCalledTimes(0);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(runner).toHaveBeenCalledTimes(1);

    stop();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it("tetap menjadwalkan polling berikutnya jika worker melempar error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const runner = vi
      .fn<() => Promise<InitialMatchingWorkerResult>>()
      .mockRejectedValueOnce(new Error("DB timeout"))
      .mockResolvedValueOnce(createEmptyResult());

    const stop = startInitialMatchingScheduler(runner, {
      pollIntervalMs: 500,
      runImmediately: true,
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(runner).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);
    expect(runner).toHaveBeenCalledTimes(2);

    stop();
  });
});
