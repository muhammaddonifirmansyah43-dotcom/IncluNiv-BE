import test from "node:test";
import assert from "node:assert/strict";

import {
  validateNotificationWorkerEvent,
  NotificationPayloadValidationError,
} from "./notification.validator";

import { dispatchNotificationEvent } from "./notification.dispatcher";

import type { NotificationWorkerEvent } from "./notification.types";

const validEvents: NotificationWorkerEvent[] = [
  {
    eventType: "PERMISSION_SUBMITTED",
    payload: {
      permissionId: 1,
      assignmentId: 101,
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
      assignmentId: 101,
      recipients: [
        {
          userId: 10,
          templateKey: "REPLACEMENT_COMPLETED_OLD_MENTOR",
          data: {},
        },
        {
          userId: 11,
          templateKey: "REPLACEMENT_COMPLETED_NEW_MENTOR",
          data: { studentName: "Naura" },
        },
        {
          userId: 12,
          templateKey: "REPLACEMENT_COMPLETED_STUDENT",
          data: { replacementMentorName: "Doni" },
        },
        {
          userId: 1,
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
      assignmentId: 101,
      recipients: [
        {
          userId: 10,
          templateKey: "REPLACEMENT_UNFULFILLED_OLD_MENTOR",
          data: {},
        },
        {
          userId: 12,
          templateKey: "REPLACEMENT_UNFULFILLED_STUDENT",
          data: {},
        },
        {
          userId: 1,
          templateKey: "REPLACEMENT_UNFULFILLED_ADMIN",
          data: { studentName: "Naura" },
        },
      ],
    },
  },
  {
    eventType: "ASSIGNMENT_ASSIGNED",
    payload: {
      assignmentId: 101,
      recipients: [
        {
          userId: 12,
          templateKey: "ASSIGNMENT_ASSIGNED_STUDENT",
          data: { mentorName: "Doni" },
        },
        {
          userId: 10,
          templateKey: "ASSIGNMENT_ASSIGNED_MENTOR",
          data: { studentName: "Naura" },
        },
      ],
    },
  },
  {
    eventType: "ASSIGNMENT_UNFULFILLED",
    payload: {
      assignmentId: 101,
      recipients: [
        {
          userId: 12,
          templateKey: "ASSIGNMENT_UNFULFILLED_STUDENT",
          data: {},
        },
        {
          userId: 1,
          templateKey: "ASSIGNMENT_UNFULFILLED_ADMIN",
          data: {
            assignmentId: 101,
            studentName: "Naura",
          },
        },
      ],
    },
  },
  {
    eventType: "ASSIGNMENT_STARTED",
    payload: {
      assignmentId: 101,
      recipients: [
        {
          userId: 1,
          templateKey: "ASSIGNMENT_STARTED_ADMIN",
          data: {
            mentorName: "Doni",
            assignmentId: 101,
          },
        },
      ],
    },
  },
  {
    eventType: "ASSIGNMENT_ATTENDANCE_UNCONFIRMED",
    payload: {
      assignmentId: 101,
      recipients: [
        {
          userId: 1,
          templateKey: "ASSIGNMENT_ATTENDANCE_UNCONFIRMED_ADMIN",
          data: { studentName: "Naura" },
        },
      ],
    },
  },
  {
    eventType: "ASSIGNMENT_UPCOMING",
    payload: {
      assignmentId: 101,
      recipients: [
        {
          userId: 12,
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

const invalidEvents: Array<{ name: string; input: unknown }> = [
  {
    name: "Unknown event type",
    input: {
      eventType: "UNKNOWN_EVENT",
      payload: {},
    },
  },
  {
    name: "Invalid recipient ID",
    input: {
      eventType: "ASSIGNMENT_ASSIGNED",
      payload: {
        assignmentId: 101,
        recipients: [
          {
            userId: 0,
            templateKey: "ASSIGNMENT_ASSIGNED_STUDENT",
            data: { mentorName: "Doni" },
          },
          {
            userId: 10,
            templateKey: "ASSIGNMENT_ASSIGNED_MENTOR",
            data: { studentName: "Naura" },
          },
        ],
      },
    },
  },
  {
    name: "Mismatched template and event",
    input: {
      eventType: "ASSIGNMENT_ASSIGNED",
      payload: {
        assignmentId: 101,
        recipients: [
          {
            userId: 12,
            templateKey: "REPLACEMENT_COMPLETED_STUDENT",
            data: { replacementMentorName: "Doni" },
          },
          {
            userId: 10,
            templateKey: "ASSIGNMENT_ASSIGNED_MENTOR",
            data: { studentName: "Naura" },
          },
        ],
      },
    },
  },
  {
    name: "Missing required template data",
    input: {
      eventType: "ASSIGNMENT_ASSIGNED",
      payload: {
        assignmentId: 101,
        recipients: [
          {
            userId: 12,
            templateKey: "ASSIGNMENT_ASSIGNED_STUDENT",
            data: {},
          },
          {
            userId: 10,
            templateKey: "ASSIGNMENT_ASSIGNED_MENTOR",
            data: { studentName: "Naura" },
          },
        ],
      },
    },
  },
  {
    name: "Duplicate recipient user",
    input: {
      eventType: "ASSIGNMENT_ASSIGNED",
      payload: {
        assignmentId: 101,
        recipients: [
          {
            userId: 12,
            templateKey: "ASSIGNMENT_ASSIGNED_STUDENT",
            data: { mentorName: "Doni" },
          },
          {
            userId: 12,
            templateKey: "ASSIGNMENT_ASSIGNED_MENTOR",
            data: { studentName: "Naura" },
          },
        ],
      },
    },
  },
  {
    name: "Mismatched assignment reference",
    input: {
      eventType: "ASSIGNMENT_STARTED",
      payload: {
        assignmentId: 101,
        recipients: [
          {
            userId: 1,
            templateKey: "ASSIGNMENT_STARTED_ADMIN",
            data: {
              mentorName: "Doni",
              assignmentId: 999,
            },
          },
        ],
      },
    },
  },
  {
    name: "Invalid permission recipient count",
    input: {
      eventType: "PERMISSION_SUBMITTED",
      payload: {
        permissionId: 1,
        assignmentId: 101,
        recipientUserIds: [1, 2],
        mentorName: "Doni",
        studentName: "Naura",
      },
    },
  },
];

const expectedDraftCounts: Record<
  NotificationWorkerEvent["eventType"],
  number
> = {
  PERMISSION_SUBMITTED: 1,
  REPLACEMENT_STARTED: 0,
  REPLACEMENT_COMPLETED: 4,
  REPLACEMENT_UNFULFILLED: 3,
  ASSIGNMENT_ASSIGNED: 2,
  ASSIGNMENT_UNFULFILLED: 2,
  ASSIGNMENT_STARTED: 1,
  ASSIGNMENT_ATTENDANCE_UNCONFIRMED: 1,
  ASSIGNMENT_UPCOMING: 1,
};

test("validator menerima seluruh 9 jenis event yang valid", () => {
  for (const event of validEvents) {
    assert.doesNotThrow(
      () => validateNotificationWorkerEvent(event),
      "Event " + event.eventType + " seharusnya valid."
    );
  }
});

test("validator menolak seluruh 7 payload yang tidak valid", () => {
  for (const invalidEvent of invalidEvents) {
    assert.throws(
      () => validateNotificationWorkerEvent(invalidEvent.input),
      NotificationPayloadValidationError,
      invalidEvent.name + " seharusnya ditolak."
    );
  }
});

test("dispatcher menghasilkan jumlah draft sesuai kontrak setiap event", () => {
  for (const event of validEvents) {
    const drafts = dispatchNotificationEvent(event);

    assert.equal(
      drafts.length,
      expectedDraftCounts[event.eventType],
      "Jumlah draft event " + event.eventType + " tidak sesuai."
    );

    for (const draft of drafts) {
      assert.ok(draft.userId > 0, "userId harus positif.");
      assert.ok(draft.title.length > 0, "Title tidak boleh kosong.");
      assert.ok(draft.body.length > 0, "Body tidak boleh kosong.");
      assert.equal(draft.referenceId, 101);
      assert.doesNotMatch(draft.body, /\{\{[^}]+\}\}/);
    }
  }
});

test("REPLACEMENT_STARTED tidak menghasilkan notifikasi", () => {
  const event = validEvents.find(
    (item) => item.eventType === "REPLACEMENT_STARTED"
  );

  assert.ok(event);
  assert.deepEqual(dispatchNotificationEvent(event), []);
});

test("PERMISSION_SUBMITTED menghasilkan notifikasi admin yang benar", () => {
  const event = validEvents.find(
    (item) => item.eventType === "PERMISSION_SUBMITTED"
  );

  assert.ok(event);

  const [draft] = dispatchNotificationEvent(event);

  assert.equal(draft.userId, 10);
  assert.equal(draft.type, "PERMISSION_SUBMITTED");
  assert.equal(draft.referenceId, 101);
  assert.equal(draft.title, "Pengajuan Izin Pendamping Baru");
  assert.match(draft.body, /Doni/);
  assert.match(draft.body, /Naura/);
});

test("ASSIGNMENT_UPCOMING memformat waktu dalam WIB", () => {
  const event = validEvents.find(
    (item) => item.eventType === "ASSIGNMENT_UPCOMING"
  );

  assert.ok(event);

  const [draft] = dispatchNotificationEvent(event);

  assert.match(draft.body, /Doni/);
  assert.match(draft.body, /WIB/);
});
