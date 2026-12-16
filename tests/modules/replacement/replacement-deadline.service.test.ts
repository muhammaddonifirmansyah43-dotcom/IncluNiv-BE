import { describe, expect, it } from "vitest";

import {
  getReplacementSearchDeadline,
  hasReplacementSearchDeadlinePassed,
} from "../../../src/modules/replacement/replacement-deadline.service";

describe("Replacement Deadline Service", () => {
  const startAt = new Date("2026-12-11T03:00:00.000Z");
  const deadline = new Date("2026-12-11T02:45:00.000Z");

  it("menghitung deadline 15 menit sebelum assignment dimulai", () => {
    expect(getReplacementSearchDeadline(startAt).getTime())
      .toBe(deadline.getTime());
  });

  it("mengizinkan pencarian sebelum deadline", () => {
    const now = new Date("2026-12-11T02:44:59.999Z");

    expect(hasReplacementSearchDeadlinePassed(startAt, now))
      .toBe(false);
  });

  it("menghentikan pencarian tepat pada deadline", () => {
    expect(hasReplacementSearchDeadlinePassed(startAt, deadline))
      .toBe(true);
  });

  it("tetap menghentikan pencarian setelah deadline", () => {
    const now = new Date("2026-12-11T02:50:00.000Z");

    expect(hasReplacementSearchDeadlinePassed(startAt, now))
      .toBe(true);
  });

  it("menolak tanggal startAt yang tidak valid", () => {
    expect(() =>
      getReplacementSearchDeadline(new Date("invalid"))
    ).toThrow("Waktu mulai assignment tidak valid");
  });

  it("menolak tanggal pemeriksaan yang tidak valid", () => {
    expect(() =>
      hasReplacementSearchDeadlinePassed(
        startAt,
        new Date("invalid")
      )
    ).toThrow("Waktu pemeriksaan tidak valid");
  });
});
