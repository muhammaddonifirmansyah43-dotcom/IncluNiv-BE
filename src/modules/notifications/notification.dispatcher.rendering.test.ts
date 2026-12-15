import test from "node:test";
import assert from "node:assert/strict";

import {
  dispatchNotificationEvent,
  NotificationTemplateRenderError,
} from "./notification.dispatcher";

import type { NotificationWorkerEvent } from "./notification.types";

const assignmentId = 101;

const events: NotificationWorkerEvent[] = [
  {
    eventType: "PERMISSION_SUBMITTED",
    payload: {
      permissionId: 1,
      assignmentId,
      recipientUserIds: [10],
      mentorName: "Doni",
      studentName: "Naura",
    },
  },
  {
    eventType: "REPLACEMENT_STARTED",
    payload: {},
  },
  {
    eventType: "REPLACEMENT_COMPLETED",
    payload: {
      assignmentId,
      recipients: [
        {
          userId: 11,
          templateKey: "REPLACEMENT_COMPLETED_OLD_MENTOR",
          data: {},
        },
        {
          userId: 12,
          templateKey: "REPLACEMENT_COMPLETED_NEW_MENTOR",
          data: { studentName: "Naura" },
        },
        {
          userId: 13,
          templateKey: "REPLACEMENT_COMPLETED_STUDENT",
          data: { replacementMentorName: "Doni" },
        },
        {
          userId: 14,
          templateKey: "REPLACEMENT_COMPLETED_ADMIN",
          data: {
            studentName: "Naura",
            oldMentorName: "Luki",
            replacementMentorName: "Doni",
          },
        },
      ],
    },
  },
  {
    eventType: "REPLACEMENT_UNFULFILLED",
    payload: {
      assignmentId,
      recipients: [
        {
          userId: 15,
          templateKey: "REPLACEMENT_UNFULFILLED_OLD_MENTOR",
          data: {},
        },
        {
          userId: 16,
          templateKey: "REPLACEMENT_UNFULFILLED_STUDENT",
          data: {},
        },
        {
          userId: 17,
          templateKey: "REPLACEMENT_UNFULFILLED_ADMIN",
          data: { studentName: "Naura" },
        },
      ],
    },
  },
  {
    eventType: "ASSIGNMENT_ASSIGNED",
    payload: {
      assignmentId,
      recipients: [
        {
          userId: 18,
          templateKey: "ASSIGNMENT_ASSIGNED_STUDENT",
          data: { mentorName: "Doni" },
        },
        {
          userId: 19,
          templateKey: "ASSIGNMENT_ASSIGNED_MENTOR",
          data: { studentName: "Naura" },
        },
      ],
    },
  },
  {
    eventType: "ASSIGNMENT_UNFULFILLED",
    payload: {
      assignmentId,
      recipients: [
        {
          userId: 20,
          templateKey: "ASSIGNMENT_UNFULFILLED_STUDENT",
          data: {},
        },
        {
          userId: 21,
          templateKey: "ASSIGNMENT_UNFULFILLED_ADMIN",
          data: {
            assignmentId,
            studentName: "Naura",
          },
        },
      ],
    },
  },
  {
    eventType: "ASSIGNMENT_STARTED",
    payload: {
      assignmentId,
      recipients: [
        {
          userId: 22,
          templateKey: "ASSIGNMENT_STARTED_ADMIN",
          data: {
            mentorName: "Doni",
            assignmentId,
          },
        },
      ],
    },
  },
  {
    eventType: "ASSIGNMENT_ATTENDANCE_UNCONFIRMED",
    payload: {
      assignmentId,
      recipients: [
        {
          userId: 23,
          templateKey: "ASSIGNMENT_ATTENDANCE_UNCONFIRMED_ADMIN",
          data: { studentName: "Naura" },
        },
      ],
    },
  },
  {
    eventType: "ASSIGNMENT_UPCOMING",
    payload: {
      assignmentId,
      recipients: [
        {
          userId: 24,
          templateKey: "ASSIGNMENT_UPCOMING_STUDENT",
          data: {
            startAt: "2026-12-16T08:00:00+07:00",
            mentorName: "Doni",
          },
        },
      ],
    },
  },
];

const expectedDrafts = [
  {
    userId: 10,
    type: "PERMISSION_SUBMITTED",
    title: "Pengajuan Izin Pendamping Baru",
    body: "Pendamping Doni mengajukan izin untuk jadwal mahasiswa Naura. Pengajuan sedang diproses.",
  },
  {
    userId: 11,
    type: "REPLACEMENT_COMPLETED",
    title: "Pengajuan Izin Disetujui",
    body: "Pengajuan izin Anda telah disetujui. Pendamping pengganti telah ditemukan untuk jadwal tersebut.",
  },
  {
    userId: 12,
    type: "REPLACEMENT_COMPLETED",
    title: "Penugasan Pengganti Baru",
    body: "Anda resmi menjadi Pendamping pengganti untuk mahasiswa Naura. Jadwal pendampingan telah ditambahkan ke daftar jadwal Anda.",
  },
  {
    userId: 13,
    type: "REPLACEMENT_COMPLETED",
    title: "Pendamping Pengganti Ditemukan",
    body: "Pendamping untuk jadwal Anda telah dialihkan kepada Doni.",
  },
  {
    userId: 14,
    type: "REPLACEMENT_COMPLETED",
    title: "Pendamping Pengganti Ditetapkan",
    body: "Jadwal mahasiswa Naura telah dialihkan dari Luki kepada Doni.",
  },
  {
    userId: 15,
    type: "REPLACEMENT_UNFULFILLED",
    title: "Pengajuan Izin Disetujui",
    body: "Pengajuan izin Anda disetujui. Namun, Pendamping pengganti tidak ditemukan hingga batas waktu pencarian.",
  },
  {
    userId: 16,
    type: "REPLACEMENT_UNFULFILLED",
    title: "Jadwal Pendampingan Belum Terpenuhi",
    body: "Jadwal pendampingan Anda belum dapat dipenuhi karena Pendamping pengganti tidak ditemukan.",
  },
  {
    userId: 17,
    type: "REPLACEMENT_UNFULFILLED",
    title: "Jadwal Pendampingan Belum Terpenuhi",
    body: "Jadwal mahasiswa Naura belum terpenuhi karena tidak ditemukan Pendamping pengganti.",
  },
  {
    userId: 18,
    type: "ASSIGNMENT_ASSIGNED",
    title: "Pendamping Berhasil Ditetapkan",
    body: "Pendamping Doni telah resmi ditetapkan untuk jadwal pendampingan Anda.",
  },
  {
    userId: 19,
    type: "ASSIGNMENT_ASSIGNED",
    title: "Penugasan Pendampingan Baru",
    body: "Anda mendapatkan penugasan pendampingan untuk mahasiswa Naura. Silakan periksa jadwal pendampingan Anda.",
  },
  {
    userId: 20,
    type: "ASSIGNMENT_UNFULFILLED",
    title: "Jadwal Pendampingan Belum Terpenuhi",
    body: "Jadwal pendampingan Anda belum dapat dipenuhi karena tidak ditemukan pendamping sampai batas waktu pencarian.",
  },
  {
    userId: 21,
    type: "ASSIGNMENT_UNFULFILLED",
    title: "Jadwal Pendampingan Belum Terpenuhi",
    body: "Penugasan #101 untuk mahasiswa Naura tidak terpenuhi karena tidak ditemukan pendamping sampai cutoff H-15.",
  },
  {
    userId: 22,
    type: "ASSIGNMENT_STARTED",
    title: "Pendamping Mulai Bertugas",
    body: "Doni telah mengonfirmasi dimulainya pelaksanaan penugasan #101.",
  },
  {
    userId: 23,
    type: "ASSIGNMENT_ATTENDANCE_UNCONFIRMED",
    title: "Jadwal Pendampingan Belum Terpenuhi",
    body: "Jadwal pendampingan mahasiswa Naura belum terpenuhi karena tanggal pelaksanaan telah lewat tanpa konfirmasi kehadiran.",
  },
];

test("dispatcher merender 14 template dengan isi yang tepat", () => {
  const drafts = events.flatMap(dispatchNotificationEvent);
  const nonUpcomingDrafts = drafts.filter(
    (draft) => draft.type !== "ASSIGNMENT_UPCOMING"
  );

  assert.equal(nonUpcomingDrafts.length, expectedDrafts.length);

  for (let index = 0; index < expectedDrafts.length; index++) {
    const actual = nonUpcomingDrafts[index];
    const expected = expectedDrafts[index];

    assert.equal(actual.userId, expected.userId);
    assert.equal(actual.type, expected.type);
    assert.equal(actual.title, expected.title);
    assert.equal(actual.body, expected.body);
    assert.equal(actual.referenceId, assignmentId);

    assert.doesNotMatch(actual.body, /\{\{[^}]+\}\}/);
  }
});

test("15 template menghasilkan 15 draft dengan penerima yang benar", () => {
  const drafts = events.flatMap(dispatchNotificationEvent);

  assert.equal(drafts.length, 15);

  assert.deepEqual(
    drafts.map((draft) => draft.userId),
    [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]
  );

  for (const draft of drafts) {
    assert.equal(draft.referenceId, assignmentId);
    assert.ok(draft.title.length > 0);
    assert.ok(draft.body.length > 0);
  }
});

test("ASSIGNMENT_UPCOMING menghasilkan tanggal dan jam Jakarta yang benar", () => {
  const event = events.find(
    (item) => item.eventType === "ASSIGNMENT_UPCOMING"
  );

  assert.ok(event);

  const [draft] = dispatchNotificationEvent(event);

  assert.equal(draft.userId, 24);
  assert.equal(draft.type, "ASSIGNMENT_UPCOMING");
  assert.equal(draft.title, "Jadwal Pendampingan Akan Segera Dimulai");
  assert.match(draft.body, /16 Desember 2026/);
  assert.match(draft.body, /08\.00/);
  assert.match(draft.body, /WIB/);
  assert.match(draft.body, /Doni/);
});

test("REPLACEMENT_STARTED tidak menghasilkan draft", () => {
  const event = events.find(
    (item) => item.eventType === "REPLACEMENT_STARTED"
  );

  assert.ok(event);
  assert.deepEqual(dispatchNotificationEvent(event), []);
});

test("dispatcher menolak data placeholder yang hilang", () => {
  const invalidEvent = {
    eventType: "ASSIGNMENT_ASSIGNED",
    payload: {
      assignmentId,
      recipients: [
        {
          userId: 18,
          templateKey: "ASSIGNMENT_ASSIGNED_STUDENT",
          data: {},
        },
      ],
    },
  } as unknown as NotificationWorkerEvent;

  assert.throws(
    () => dispatchNotificationEvent(invalidEvent),
    NotificationTemplateRenderError
  );
});

test("dispatcher menolak tipe data placeholder yang tidak didukung", () => {
  const invalidEvent = {
    eventType: "ASSIGNMENT_ASSIGNED",
    payload: {
      assignmentId,
      recipients: [
        {
          userId: 18,
          templateKey: "ASSIGNMENT_ASSIGNED_STUDENT",
          data: {
            mentorName: { name: "Doni" },
          },
        },
      ],
    },
  } as unknown as NotificationWorkerEvent;

  assert.throws(
    () => dispatchNotificationEvent(invalidEvent),
    NotificationTemplateRenderError
  );
});

test("dispatcher menolak startAt yang bukan tanggal valid", () => {
  const invalidEvent = {
    eventType: "ASSIGNMENT_UPCOMING",
    payload: {
      assignmentId,
      recipients: [
        {
          userId: 24,
          templateKey: "ASSIGNMENT_UPCOMING_STUDENT",
          data: {
            startAt: "bukan-tanggal-valid",
            mentorName: "Doni",
          },
        },
      ],
    },
  } as unknown as NotificationWorkerEvent;

  assert.throws(
    () => dispatchNotificationEvent(invalidEvent),
    NotificationTemplateRenderError
  );
});
