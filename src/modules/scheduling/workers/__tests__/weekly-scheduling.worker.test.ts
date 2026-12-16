import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  runWeeklySchedulingWorker,
  type WeeklySchedulingPersistence,
} from "../weekly-scheduling.worker.js";

import type {
  ActiveSemester,
  StudentClassSchedule,
} from "../../occurrences/occurrence-generator.types.js";

const semester: ActiveSemester = {
  id: 1,
  startDate: new Date("2026-12-01T00:00:00.000Z"),
  endDate: new Date("2027-01-31T00:00:00.000Z"),
};

const schedules: StudentClassSchedule[] = [
  {
    id: 10,
    studentId: 100,
    dayOfWeek: 1,
    startTime: "08:00",
    endTime: "10:00",
    location: null,
  },
];

const testNow = new Date("2026-12-13T08:00:00.000Z");

function createMockPersistence(
  overrides: Partial<WeeklySchedulingPersistence> = {},
): WeeklySchedulingPersistence {
  return {
    getActiveSemester: async () => semester,
    getStudentClassSchedulesForSemester: async () => schedules,
    createAssignmentWithoutMentor: async () => ({
      outcome: "CREATED",
      assignmentId: 1,
      initialMatchingProcessId: "process-1",
    }),
    ...overrides,
  };
}

describe("Weekly Scheduling Worker", () => {
  it("mengembalikan NO_ACTIVE_SEMESTER jika tidak ada semester aktif", async () => {
    let scheduleQueryCalled = false;

    const persistence = createMockPersistence({
      getActiveSemester: async () => null,
      getStudentClassSchedulesForSemester: async () => {
        scheduleQueryCalled = true;
        return schedules;
      },
    });

    const result = await runWeeklySchedulingWorker(
      persistence,
      testNow,
    );

    assert.equal(result.status, "NO_ACTIVE_SEMESTER");
    assert.equal(result.totalOccurrences, 0);
    assert.equal(result.created, 0);
    assert.equal(scheduleQueryCalled, false);
  });

  it("membuat Assignment untuk occurrence yang dihasilkan", async () => {
    const createdInputs: unknown[] = [];

    const persistence = createMockPersistence({
      createAssignmentWithoutMentor: async (input) => {
        createdInputs.push(input);

        return {
          outcome: "CREATED",
          assignmentId: 101,
          initialMatchingProcessId: "process-101",
        };
      },
    });

    const result = await runWeeklySchedulingWorker(
      persistence,
      testNow,
    );

    assert.equal(result.status, "COMPLETED");
    assert.equal(result.totalOccurrences, 1);
    assert.equal(result.created, 1);
    assert.equal(result.alreadyExists, 0);
    assert.equal(result.failed, 0);
    assert.equal(createdInputs.length, 1);
  });

  it("menghitung occurrence yang sudah ada sebagai ALREADY_EXISTS", async () => {
    const persistence = createMockPersistence({
      createAssignmentWithoutMentor: async () => ({
        outcome: "ALREADY_EXISTS",
        assignmentId: 101,
        initialMatchingProcessId: null,
      }),
    });

    const result = await runWeeklySchedulingWorker(
      persistence,
      testNow,
    );

    assert.equal(result.totalOccurrences, 1);
    assert.equal(result.created, 0);
    assert.equal(result.alreadyExists, 1);
    assert.equal(result.failed, 0);
  });

  it("tetap memproses occurrence berikutnya jika satu pembuatan gagal", async () => {
    const twoSchedules: StudentClassSchedule[] = [
      ...schedules,
      {
        id: 11,
        studentId: 101,
        dayOfWeek: 1,
        startTime: "13:00",
        endTime: "15:00",
        location: null,
      },
    ];

    let callCount = 0;

    const persistence = createMockPersistence({
      getStudentClassSchedulesForSemester: async () => twoSchedules,
      createAssignmentWithoutMentor: async () => {
        callCount++;

        if (callCount === 1) {
          throw new Error("Database connection failed");
        }

        return {
          outcome: "CREATED",
          assignmentId: 102,
          initialMatchingProcessId: "process-102",
        };
      },
    });

    const result = await runWeeklySchedulingWorker(
      persistence,
      testNow,
    );

    assert.equal(result.totalOccurrences, 2);
    assert.equal(result.created, 1);
    assert.equal(result.failed, 1);
    assert.equal(result.errors.length, 1);
    assert.equal(callCount, 2);
  });
});
