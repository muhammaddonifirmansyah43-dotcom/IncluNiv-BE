import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startScheduleChangeScheduler } from "../../../src/modules/scheduling/schedulers/schedule-change.scheduler";
import type { ScheduleChangeProcessorResult } from "../../../src/modules/scheduling/workers/schedule-change.processor";

function createEmptyResult(): ScheduleChangeProcessorResult {
  return {
    status: "COMPLETED",
    claimedEvents: 0,
    completedEvents: 0,
    cancelledEvents: 0,
    claimLostEvents: 0,
    retriedEvents: 0,
    failedEvents: 0,
    deletedEvents: 0,
    candidates: 0,
    created: 0,
    alreadyExists: 0,
    deferred: 0,
    superseded: 0,
    errors: [],
  };
}

describe("startScheduleChangeScheduler()", () => {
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
      startScheduleChangeScheduler(runner, { pollIntervalMs: 0 }),
    ).toThrow(RangeError);

    expect(() =>
      startScheduleChangeScheduler(runner, { pollIntervalMs: -50 }),
    ).toThrow(RangeError);
  });

  it("langsung menjalankan processor jika runImmediately true dan mencegah overlap", async () => {
    let resolveFirstRun: (() => void) | null = null;
    const runner = vi.fn(
      () =>
        new Promise<ScheduleChangeProcessorResult>((resolve) => {
          resolveFirstRun = () => resolve(createEmptyResult());
        }),
    );

    const stop = startScheduleChangeScheduler(runner, {
      pollIntervalMs: 500,
      runImmediately: true,
    });

    expect(runner).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1_500);
    expect(runner).toHaveBeenCalledTimes(1);

    resolveFirstRun?.();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(500);
    expect(runner).toHaveBeenCalledTimes(2);

    stop();
  });

  it("menunggu interval jika runImmediately false dan berhenti saat stop() dipanggil", async () => {
    const runner = vi.fn(async () => createEmptyResult());

    const stop = startScheduleChangeScheduler(runner, {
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

  it("tetap menjadwalkan polling berikutnya jika processor melempar error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const runner = vi
      .fn<() => Promise<ScheduleChangeProcessorResult>>()
      .mockRejectedValueOnce(new Error("Simulated processor error"))
      .mockResolvedValueOnce(createEmptyResult());

    const stop = startScheduleChangeScheduler(runner, {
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
