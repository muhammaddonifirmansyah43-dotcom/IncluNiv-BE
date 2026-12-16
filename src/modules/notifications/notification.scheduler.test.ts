import { describe, it, afterEach, mock } from "node:test";
import assert from "node:assert/strict";

import {
  startNotificationScheduler,
} from "./notification.scheduler.js";

import type {
  NotificationWorkerRunResult,
} from "./notification.worker.js";

const POLL_INTERVAL_MS = 100;

function createResult(
  overrides: Partial<NotificationWorkerRunResult> = {},
): NotificationWorkerRunResult {
  return {
    claimed: 0,
    completed: 0,
    cancelled: 0,
    claimLost: 0,
    retryScheduled: 0,
    failed: 0,
    persistenceErrors: 0,
    events: [],
    ...overrides,
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("Notification Scheduler", () => {
  afterEach(() => {
    mock.timers.reset();
  });

  it("langsung menjalankan Worker secara default", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });

    let calls = 0;

    const stop = startNotificationScheduler(
      async () => {
        calls++;
        return createResult();
      },
      { pollIntervalMs: POLL_INTERVAL_MS },
    );

    assert.equal(calls, 1);

    await flushMicrotasks();

    stop();
  });

  it("menunggu interval sebelum menjalankan polling pertama jika runImmediately false", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });

    let calls = 0;

    const stop = startNotificationScheduler(
      async () => {
        calls++;
        return createResult();
      },
      {
        pollIntervalMs: POLL_INTERVAL_MS,
        runImmediately: false,
      },
    );

    assert.equal(calls, 0);

    mock.timers.tick(POLL_INTERVAL_MS - 1);
    assert.equal(calls, 0);

    mock.timers.tick(1);
    await flushMicrotasks();

    assert.equal(calls, 1);

    stop();
  });

  it("menjalankan polling berikutnya setelah interval sejak Worker selesai", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });

    let calls = 0;

    const stop = startNotificationScheduler(
      async () => {
        calls++;
        return createResult();
      },
      { pollIntervalMs: POLL_INTERVAL_MS },
    );

    assert.equal(calls, 1);

    await flushMicrotasks();

    mock.timers.tick(POLL_INTERVAL_MS - 1);
    assert.equal(calls, 1);

    mock.timers.tick(1);
    await flushMicrotasks();

    assert.equal(calls, 2);

    stop();
  });

  it("tidak menjalankan Worker secara bersamaan", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });

    let calls = 0;
    let resolveWorker!: (result: NotificationWorkerRunResult) => void;

    const pendingWorker = new Promise<NotificationWorkerRunResult>(
      (resolve) => {
        resolveWorker = resolve;
      },
    );

    const stop = startNotificationScheduler(
      () => {
        calls++;
        return pendingWorker;
      },
      { pollIntervalMs: POLL_INTERVAL_MS },
    );

    assert.equal(calls, 1);

    mock.timers.tick(POLL_INTERVAL_MS * 3);
    assert.equal(calls, 1);

    resolveWorker(createResult());
    await flushMicrotasks();

    mock.timers.tick(POLL_INTERVAL_MS - 1);
    assert.equal(calls, 1);

    mock.timers.tick(1);
    assert.equal(calls, 2);

    stop();
  });

  it("tetap menjadwalkan polling berikutnya setelah Worker melempar error", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });

    let calls = 0;

    const stop = startNotificationScheduler(
      async () => {
        calls++;

        if (calls === 1) {
          throw new Error("Simulated worker error");
        }

        return createResult();
      },
      { pollIntervalMs: POLL_INTERVAL_MS },
    );

    assert.equal(calls, 1);

    await flushMicrotasks();

    mock.timers.tick(POLL_INTERVAL_MS);
    await flushMicrotasks();

    assert.equal(calls, 2);

    stop();
  });

  it("menghentikan polling terjadwal setelah stop dipanggil", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });

    let calls = 0;

    const stop = startNotificationScheduler(
      async () => {
        calls++;
        return createResult();
      },
      {
        pollIntervalMs: POLL_INTERVAL_MS,
        runImmediately: false,
      },
    );

    stop();

    mock.timers.tick(POLL_INTERVAL_MS * 3);
    await flushMicrotasks();

    assert.equal(calls, 0);
  });

  it("tidak menjadwalkan polling baru jika stop dipanggil saat Worker berjalan", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });

    let calls = 0;
    let resolveWorker!: (result: NotificationWorkerRunResult) => void;

    const pendingWorker = new Promise<NotificationWorkerRunResult>(
      (resolve) => {
        resolveWorker = resolve;
      },
    );

    const stop = startNotificationScheduler(
      () => {
        calls++;
        return pendingWorker;
      },
      { pollIntervalMs: POLL_INTERVAL_MS },
    );

    assert.equal(calls, 1);

    stop();
    resolveWorker(createResult());

    await flushMicrotasks();

    mock.timers.tick(POLL_INTERVAL_MS * 3);
    assert.equal(calls, 1);
  });

  it("menolak pollIntervalMs yang tidak valid", () => {
    const runner = async () => createResult();

    assert.throws(
      () => startNotificationScheduler(runner, { pollIntervalMs: 0 }),
      RangeError,
    );

    assert.throws(
      () => startNotificationScheduler(runner, { pollIntervalMs: -1 }),
      RangeError,
    );

    assert.throws(
      () => startNotificationScheduler(runner, { pollIntervalMs: 1.5 }),
      RangeError,
    );

    assert.throws(
      () => startNotificationScheduler(
        runner,
        { pollIntervalMs: Number.MAX_SAFE_INTEGER + 1 },
      ),
      RangeError,
    );

    assert.throws(
      () => startNotificationScheduler(
        runner,
        { pollIntervalMs: 100, runImmediately: "yes" as unknown as boolean },
      ),
      TypeError,
    );

    assert.throws(
      () => startNotificationScheduler(
        null as unknown as () => Promise<NotificationWorkerRunResult>,
        { pollIntervalMs: 100 },
      ),
      TypeError,
    );
  });
});
