import { beforeEach, describe, expect, it, vi } from "vitest";

const { schedulesPersistenceMock, initialMatchingPersistenceMock } = vi.hoisted(
  () => ({
    schedulesPersistenceMock: {
      getActiveSemester: vi.fn(),
      getStudentClassSchedulesForSemester: vi.fn(),
    },
    initialMatchingPersistenceMock: {
      createAssignmentWithoutMentor: vi.fn(),
    },
  }),
);

vi.mock(
  "../../../src/modules/schedules/schedules.persistence",
  () => schedulesPersistenceMock,
);

vi.mock(
  "../../../src/modules/assignments/initial-matching.persistence",
  () => initialMatchingPersistenceMock,
);

import {
  createWeeklySchedulingPersistence,
  startWeeklySchedulingRuntime,
} from "../../../src/modules/scheduling/workers/weekly-scheduling.runtime";
import { runWeeklySchedulingWorker } from "../../../src/modules/scheduling/workers/weekly-scheduling.worker";

describe("Weekly Scheduling Runtime Wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("menghubungkan WeeklySchedulingPersistence ke schedules.persistence dan initial-matching.persistence", () => {
    const persistence = createWeeklySchedulingPersistence();

    expect(persistence.getActiveSemester).toBe(
      schedulesPersistenceMock.getActiveSemester,
    );
    expect(persistence.getStudentClassSchedulesForSemester).toBe(
      schedulesPersistenceMock.getStudentClassSchedulesForSemester,
    );
    expect(persistence.createAssignmentWithoutMentor).toBe(
      initialMatchingPersistenceMock.createAssignmentWithoutMentor,
    );
  });

  it("menjalankan Weekly Scheduling untuk 1 minggu berikutnya (Senin-Jumat WIB), menghormati batas semester, dan mencegah duplikasi occurrence", async () => {
    // Minggu 2026-12-20 15:00 WIB = 08:00 UTC
    const sunday1500Wib = new Date("2026-12-20T08:00:00.000Z");

    schedulesPersistenceMock.getActiveSemester.mockResolvedValueOnce({
      id: 1,
      name: "Ganjil 2026/2027",
      // Semester berakhir Rabu 2026-12-23 -> jadwal Kamis/Jumat harus dilewati
      startDate: new Date("2026-09-01T00:00:00.000Z"),
      endDate: new Date("2026-12-23T16:59:59.000Z"),
    });

    schedulesPersistenceMock.getStudentClassSchedulesForSemester.mockResolvedValueOnce(
      [
        {
          id: 10,
          studentId: 101,
          dayOfWeek: 1, // Senin 2026-12-21 -> masuk semester
          startTime: "08:00",
          endTime: "10:00",
          location: "R-101",
        },
        {
          id: 11,
          studentId: 101,
          dayOfWeek: 3, // Rabu 2026-12-23 -> masuk semester (simulasi ALREADY_EXISTS)
          startTime: "13:00",
          endTime: "15:00",
          location: "R-102",
        },
        {
          id: 12,
          studentId: 101,
          dayOfWeek: 5, // Jumat 2026-12-25 -> di luar batas semester
          startTime: "09:00",
          endTime: "11:00",
          location: "R-103",
        },
      ],
    );

    initialMatchingPersistenceMock.createAssignmentWithoutMentor
      .mockResolvedValueOnce({
        outcome: "CREATED",
        assignmentId: 501,
        processId: "imp-501",
      })
      .mockResolvedValueOnce({
        outcome: "ALREADY_EXISTS",
        assignmentId: 502,
        processId: "imp-502",
      });

    const persistence = createWeeklySchedulingPersistence();
    const result = await runWeeklySchedulingWorker(persistence, sunday1500Wib);

    expect(result).toEqual({
      status: "COMPLETED",
      totalOccurrences: 2,
      created: 1,
      alreadyExists: 1,
      failed: 0,
      errors: [],
    });

    expect(
      initialMatchingPersistenceMock.createAssignmentWithoutMentor,
    ).toHaveBeenCalledTimes(2);

    // Senin 08:00-10:00 WIB = 01:00-03:00 UTC
    expect(
      initialMatchingPersistenceMock.createAssignmentWithoutMentor,
    ).toHaveBeenNthCalledWith(1, {
      studentId: 101,
      classScheduleId: 10,
      occurrenceDate: new Date("2026-12-21T00:00:00.000Z"),
      startAt: new Date("2026-12-21T01:00:00.000Z"),
      endAt: new Date("2026-12-21T03:00:00.000Z"),
      location: "R-101",
    });
  });

  it("dapat memulai dan menghentikan startWeeklySchedulingRuntime tanpa error", () => {
    const stop = startWeeklySchedulingRuntime();
    expect(typeof stop).toBe("function");
    stop();
  });
});
