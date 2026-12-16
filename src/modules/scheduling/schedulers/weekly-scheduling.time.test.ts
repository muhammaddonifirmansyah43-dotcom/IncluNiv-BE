import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  getNextWeeklySchedulingRun,
} from "./weekly-scheduling.time.js";

describe("Weekly Scheduling Time", () => {
  it("memilih Minggu berikutnya jika sekarang Sabtu", () => {
    const now = new Date("2026-12-12T08:00:00.000Z");
    const result = getNextWeeklySchedulingRun(now);

    assert.equal(result.toISOString(), "2026-12-13T08:00:00.000Z");
  });

  it("memilih hari Minggu yang sama jika sebelum pukul 15.00 WIB", () => {
    const now = new Date("2026-12-13T07:00:00.000Z");
    const result = getNextWeeklySchedulingRun(now);

    assert.equal(result.toISOString(), "2026-12-13T08:00:00.000Z");
  });

  it("memilih Minggu berikutnya jika pukul 15.00 WIB sudah lewat", () => {
    const now = new Date("2026-12-13T09:00:00.000Z");
    const result = getNextWeeklySchedulingRun(now);

    assert.equal(result.toISOString(), "2026-12-20T08:00:00.000Z");
  });

  it("memilih Minggu berikutnya jika tepat pukul 15.00 WIB", () => {
    const now = new Date("2026-12-13T08:00:00.000Z");
    const result = getNextWeeklySchedulingRun(now);

    assert.equal(result.toISOString(), "2026-12-20T08:00:00.000Z");
  });
});
