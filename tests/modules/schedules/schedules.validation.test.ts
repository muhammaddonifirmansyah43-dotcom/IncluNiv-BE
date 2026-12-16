import { describe, expect, it } from "vitest";
import { validateCreateSchedule } from "../../../src/modules/schedules/schedules.validation";

describe("validateCreateSchedule()", () => {
  it("menerima dayOfWeek Senin (1) sampai Jumat (5)", () => {
    for (const dayOfWeek of [1, 2, 3, 4, 5]) {
      const result = validateCreateSchedule({
        courseName: "  Algoritma  ",
        dayOfWeek,
        startTime: "08:00",
        endTime: "10:00",
        location: "  Ruang A  ",
      });

      expect(result).toEqual({
        courseName: "Algoritma",
        dayOfWeek,
        startTime: "08:00",
        endTime: "10:00",
        location: "Ruang A",
      });
    }
  });

  it("menolak dayOfWeek 0 (Minggu), 6 (Sabtu), dan nilai di luar 1-5", () => {
    for (const invalidDay of [0, 6, -1, 7, 1.5, "1", null, undefined]) {
      expect(() =>
        validateCreateSchedule({
          courseName: "Basis Data",
          dayOfWeek: invalidDay,
          startTime: "08:00",
          endTime: "10:00",
        }),
      ).toThrow("dayOfWeek harus angka 1-5 (1 = Senin, 5 = Jumat)");
    }
  });

  it("menolak format waktu tidak valid atau startTime >= endTime", () => {
    expect(() =>
      validateCreateSchedule({
        courseName: "Basis Data",
        dayOfWeek: 1,
        startTime: "25:00",
        endTime: "26:00",
      }),
    ).toThrow("startTime harus berformat HH:mm");

    expect(() =>
      validateCreateSchedule({
        courseName: "Basis Data",
        dayOfWeek: 1,
        startTime: "10:00",
        endTime: "10:00",
      }),
    ).toThrow("startTime harus lebih awal dari endTime");
  });
});
