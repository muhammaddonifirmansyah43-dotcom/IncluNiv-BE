import { describe, it, afterEach, mock } from "node:test";
import assert from "node:assert/strict";

import {
  startWeeklySchedulingScheduler,
} from "./weekly-scheduling.scheduler.js";

describe("Weekly Scheduling Scheduler", () => {
  afterEach(() => {
    mock.timers.reset();
  });

  it("menjalankan Worker pada Minggu pukul 15.00 WIB", async () => {
    mock.timers.enable({
      apis: ["setTimeout", "Date"],
      now: new Date("2026-12-13T07:59:59.000Z"),
    });

    let calls = 0;

    const stop = startWeeklySchedulingScheduler(async () => {
      calls++;
      return { failed: 0 };
    });

    mock.timers.tick(1000);
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(calls, 1);
    stop();
  });

  it("mencoba ulang setelah 5 menit jika Worker gagal", async () => {
    mock.timers.enable({
      apis: ["setTimeout", "Date"],
      now: new Date("2026-12-13T07:59:59.000Z"),
    });

    let calls = 0;

    const stop = startWeeklySchedulingScheduler(async () => {
      calls++;
      return { failed: calls === 1 ? 1 : 0 };
    });

    mock.timers.tick(1000);
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(calls, 1);

    mock.timers.tick(5 * 60 * 1000);
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(calls, 2);
    stop();
  });

  it("tidak melakukan retry lagi setelah Worker berhasil", async () => {
    mock.timers.enable({
      apis: ["setTimeout", "Date"],
      now: new Date("2026-12-13T07:59:59.000Z"),
    });

    let calls = 0;

    const stop = startWeeklySchedulingScheduler(async () => {
      calls++;
      return { failed: calls === 1 ? 1 : 0 };
    });

    mock.timers.tick(1000);
    await Promise.resolve();
    await Promise.resolve();

    mock.timers.tick(5 * 60 * 1000);
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(calls, 2);

    mock.timers.tick(5 * 60 * 1000);
    await Promise.resolve();

    assert.equal(calls, 2);
    stop();
  });
});
