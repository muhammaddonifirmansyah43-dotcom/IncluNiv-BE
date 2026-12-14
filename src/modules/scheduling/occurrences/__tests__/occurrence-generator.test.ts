
import test from "node:test";
import assert from "node:assert/strict";

import { generateWeeklyOccurrenceCandidates } from "../occurrence-generator.service.js";

test("menghasilkan occurrence untuk minggu berikutnya", () => {
  const results = generateWeeklyOccurrenceCandidates(
    new Date("2026-12-13T03:00:00.000Z"), // Minggu, 10.00 WIB
    {
      id: 1,
      startDate: new Date("2026-12-01T00:00:00.000Z"),
      endDate: new Date("2027-01-31T00:00:00.000Z"),
    },
    [
      {
        id: 10,
        studentId: 1,
        dayOfWeek: 1,
        startTime: "08:00",
        endTime: "09:00",
        location: "Ruang A",
      },
      {
        id: 11,
        studentId: 1,
        dayOfWeek: 0,
        startTime: "10:00",
        endTime: "11:00",
        location: "Ruang B",
      },
    ],
  );

  assert.equal(results.length, 2);

  assert.equal(
    results[0].occurrenceDate.toISOString(),
    "2026-12-14T00:00:00.000Z",
  );

  assert.equal(
    results[0].startAt.toISOString(),
    "2026-12-14T01:00:00.000Z",
  );

  assert.equal(
    results[1].occurrenceDate.toISOString(),
    "2026-12-20T00:00:00.000Z",
  );

  assert.equal(
    results[1].startAt.toISOString(),
    "2026-12-20T03:00:00.000Z",
  );
});

test("tidak menghasilkan occurrence di luar periode semester", () => {
  const results = generateWeeklyOccurrenceCandidates(
    new Date("2026-12-13T03:00:00.000Z"),
    {
      id: 1,
      startDate: new Date("2026-12-15T00:00:00.000Z"),
      endDate: new Date("2026-12-19T00:00:00.000Z"),
    },
    [
      {
        id: 10,
        studentId: 1,
        dayOfWeek: 1,
        startTime: "08:00",
        endTime: "09:00",
        location: null,
      },
      {
        id: 11,
        studentId: 1,
        dayOfWeek: 0,
        startTime: "10:00",
        endTime: "11:00",
        location: null,
      },
    ],
  );

  assert.equal(results.length, 0);
});

test("menolak format waktu yang tidak valid", () => {
  assert.throws(() => {
    generateWeeklyOccurrenceCandidates(
      new Date("2026-12-13T03:00:00.000Z"),
      {
        id: 1,
        startDate: new Date("2026-12-01T00:00:00.000Z"),
        endDate: new Date("2027-01-31T00:00:00.000Z"),
      },
      [
        {
          id: 10,
          studentId: 1,
          dayOfWeek: 1,
          startTime: "25:00",
          endTime: "26:00",
          location: null,
        },
      ],
    );
  }, /Format waktu jadwal tidak valid/);
});

test("menolak waktu selesai yang lebih awal dari waktu mulai", () => {
  assert.throws(() => {
    generateWeeklyOccurrenceCandidates(
      new Date("2026-12-13T03:00:00.000Z"),
      {
        id: 1,
        startDate: new Date("2026-12-01T00:00:00.000Z"),
        endDate: new Date("2027-01-31T00:00:00.000Z"),
      },
      [
        {
          id: 10,
          studentId: 1,
          dayOfWeek: 1,
          startTime: "10:00",
          endTime: "09:00",
          location: null,
        },
      ],
    );
  }, /Rentang waktu jadwal kuliah tidak valid/);
});



test("menghasilkan occurrence pada hari Sabtu dan Minggu", () => {
  const results = generateWeeklyOccurrenceCandidates(
    new Date("2026-12-13T03:00:00.000Z"),
    {
      id: 1,
      startDate: new Date("2026-12-01T00:00:00.000Z"),
      endDate: new Date("2027-01-31T00:00:00.000Z"),
    },
    [
      {
        id: 12,
        studentId: 1,
        dayOfWeek: 6,
        startTime: "08:00",
        endTime: "09:00",
        location: null,
      },
      {
        id: 13,
        studentId: 1,
        dayOfWeek: 0,
        startTime: "10:00",
        endTime: "11:00",
        location: null,
      },
    ],
  );

  assert.equal(results.length, 2);
});

test("menghasilkan occurrence hanya dalam rentang semester", () => {
  const results = generateWeeklyOccurrenceCandidates(
    new Date("2026-12-13T03:00:00.000Z"),
    {
      id: 1,
      startDate: new Date("2026-12-15T00:00:00.000Z"),
      endDate: new Date("2026-12-16T00:00:00.000Z"),
    },
    [
      {
        id: 14,
        studentId: 1,
        dayOfWeek: 2,
        startTime: "08:00",
        endTime: "09:00",
        location: null,
      },
      {
        id: 15,
        studentId: 1,
        dayOfWeek: 3,
        startTime: "09:00",
        endTime: "10:00",
        location: null,
      },
    ],
  );

  assert.equal(results.length, 2);
});


test("menolak dayOfWeek di luar rentang 0 sampai 6", () => {
  assert.throws(() => {
    generateWeeklyOccurrenceCandidates(
      new Date("2026-12-13T03:00:00.000Z"),
      {
        id: 1,
        startDate: new Date("2026-12-01T00:00:00.000Z"),
        endDate: new Date("2027-01-31T00:00:00.000Z"),
      },
      [
        {
          id: 16,
          studentId: 1,
          dayOfWeek: 7,
          startTime: "08:00",
          endTime: "09:00",
          location: null,
        },
      ],
    );
  }, /Hari jadwal kuliah tidak valid/);
});



test("menolak format waktu tidak valid meskipun hari tidak masuk minggu berikutnya", () => {
  assert.throws(() => {
    generateWeeklyOccurrenceCandidates(
      new Date("2026-12-13T03:00:00.000Z"),
      {
        id: 1,
        startDate: new Date("2026-12-01T00:00:00.000Z"),
        endDate: new Date("2027-01-31T00:00:00.000Z"),
      },
      [
        {
          id: 17,
          studentId: 1,
          dayOfWeek: 3,
          startTime: "25:00",
          endTime: "26:00",
          location: null,
        },
      ],
    );
  }, /Format waktu jadwal tidak valid/);
});
