import test from "node:test";
import assert from "node:assert/strict";

import { validateNotificationWorkerEvent } from "./notification.validator";

type RecipientFixture = {
  userId: number;
  templateKey: string;
  data: Record<string, unknown>;
};

type RecipientEventCase = {
  eventType: string;
  requiredKeys: string[];
  exactlyOneKeys: string[];
};

const templateData: Record<string, Record<string, unknown>> = {
  REPLACEMENT_COMPLETED_OLD_MENTOR: {},
  REPLACEMENT_COMPLETED_NEW_MENTOR: {
    studentName: "Naura",
  },
  REPLACEMENT_COMPLETED_STUDENT: {
    replacementMentorName: "Doni",
  },
  REPLACEMENT_COMPLETED_ADMIN: {
    studentName: "Naura",
    oldMentorName: "Luki",
    replacementMentorName: "Doni",
  },

  REPLACEMENT_UNFULFILLED_OLD_MENTOR: {},
  REPLACEMENT_UNFULFILLED_STUDENT: {},
  REPLACEMENT_UNFULFILLED_ADMIN: {
    studentName: "Naura",
  },

  ASSIGNMENT_ASSIGNED_STUDENT: {
    mentorName: "Doni",
  },
  ASSIGNMENT_ASSIGNED_MENTOR: {
    studentName: "Naura",
  },

  ASSIGNMENT_UNFULFILLED_STUDENT: {},
  ASSIGNMENT_UNFULFILLED_ADMIN: {
    assignmentId: 101,
    studentName: "Naura",
  },

  ASSIGNMENT_STARTED_ADMIN: {
    mentorName: "Doni",
    assignmentId: 101,
  },

  ASSIGNMENT_ATTENDANCE_UNCONFIRMED_ADMIN: {
    studentName: "Naura",
  },

  ASSIGNMENT_UPCOMING_STUDENT: {
    startAt: "2026-12-16T08:00:00+07:00",
    mentorName: "Doni",
  },
};

const eventCases: RecipientEventCase[] = [
  {
    eventType: "REPLACEMENT_COMPLETED",
    requiredKeys: [
      "REPLACEMENT_COMPLETED_OLD_MENTOR",
      "REPLACEMENT_COMPLETED_NEW_MENTOR",
      "REPLACEMENT_COMPLETED_STUDENT",
      "REPLACEMENT_COMPLETED_ADMIN",
    ],
    exactlyOneKeys: [
      "REPLACEMENT_COMPLETED_OLD_MENTOR",
      "REPLACEMENT_COMPLETED_NEW_MENTOR",
      "REPLACEMENT_COMPLETED_STUDENT",
      "REPLACEMENT_COMPLETED_ADMIN",
    ],
  },
  {
    eventType: "REPLACEMENT_UNFULFILLED",
    requiredKeys: [
      "REPLACEMENT_UNFULFILLED_OLD_MENTOR",
      "REPLACEMENT_UNFULFILLED_STUDENT",
      "REPLACEMENT_UNFULFILLED_ADMIN",
    ],
    exactlyOneKeys: [
      "REPLACEMENT_UNFULFILLED_OLD_MENTOR",
      "REPLACEMENT_UNFULFILLED_STUDENT",
    ],
  },
  {
    eventType: "ASSIGNMENT_ASSIGNED",
    requiredKeys: [
      "ASSIGNMENT_ASSIGNED_STUDENT",
      "ASSIGNMENT_ASSIGNED_MENTOR",
    ],
    exactlyOneKeys: [
      "ASSIGNMENT_ASSIGNED_STUDENT",
      "ASSIGNMENT_ASSIGNED_MENTOR",
    ],
  },
  {
    eventType: "ASSIGNMENT_UNFULFILLED",
    requiredKeys: [
      "ASSIGNMENT_UNFULFILLED_STUDENT",
      "ASSIGNMENT_UNFULFILLED_ADMIN",
    ],
    exactlyOneKeys: [
      "ASSIGNMENT_UNFULFILLED_STUDENT",
    ],
  },
  {
    eventType: "ASSIGNMENT_STARTED",
    requiredKeys: [
      "ASSIGNMENT_STARTED_ADMIN",
    ],
    exactlyOneKeys: [
      "ASSIGNMENT_STARTED_ADMIN",
    ],
  },
  {
    eventType: "ASSIGNMENT_ATTENDANCE_UNCONFIRMED",
    requiredKeys: [
      "ASSIGNMENT_ATTENDANCE_UNCONFIRMED_ADMIN",
    ],
    exactlyOneKeys: [
      "ASSIGNMENT_ATTENDANCE_UNCONFIRMED_ADMIN",
    ],
  },
  {
    eventType: "ASSIGNMENT_UPCOMING",
    requiredKeys: [
      "ASSIGNMENT_UPCOMING_STUDENT",
    ],
    exactlyOneKeys: [
      "ASSIGNMENT_UPCOMING_STUDENT",
    ],
  },
];

function createRecipient(
  templateKey: string,
  userId: number
): RecipientFixture {
  const data = templateData[templateKey];

  if (!data) {
    throw new Error("Template fixture tidak ditemukan: " + templateKey);
  }

  return {
    userId,
    templateKey,
    data: { ...data },
  };
}

function createEvent(
  eventCase: RecipientEventCase,
  templateKeys: string[]
): unknown {
  return {
    eventType: eventCase.eventType,
    payload: {
      assignmentId: 101,
      recipients: templateKeys.map((key, index) =>
        createRecipient(key, 10 + index)
      ),
    },
  };
}

test("seluruh kombinasi penerima wajib diterima", () => {
  for (const eventCase of eventCases) {
    assert.doesNotThrow(
      () =>
        validateNotificationWorkerEvent(
          createEvent(eventCase, eventCase.requiredKeys)
        ),
      "Kombinasi penerima valid ditolak untuk " + eventCase.eventType
    );
  }
});

test("validator menolak setiap template penerima wajib yang hilang", () => {
  for (const eventCase of eventCases) {
    for (const missingKey of eventCase.requiredKeys) {
      const remainingKeys = eventCase.requiredKeys.filter(
        (key) => key !== missingKey
      );

      assert.throws(
        () =>
          validateNotificationWorkerEvent(
            createEvent(eventCase, remainingKeys)
          ),
        undefined,
        "Seharusnya menolak " +
          missingKey +
          " pada event " +
          eventCase.eventType
      );
    }
  }
});

test("validator menolak penerima tambahan pada peran yang wajib tepat satu", () => {
  for (const eventCase of eventCases) {
    for (const restrictedKey of eventCase.exactlyOneKeys) {
      const excessiveKeys = [
        ...eventCase.requiredKeys,
        restrictedKey,
      ];

      assert.throws(
        () =>
          validateNotificationWorkerEvent(
            createEvent(eventCase, excessiveKeys)
          ),
        undefined,
        "Seharusnya menolak penerima tambahan " +
          restrictedKey +
          " pada event " +
          eventCase.eventType
      );
    }
  }
});

test("validator menerima lebih dari satu ADMIN pada event yang belum memiliki batas maksimal", () => {
  const adminEventTypes = [
    "REPLACEMENT_UNFULFILLED",
    "ASSIGNMENT_UNFULFILLED",
  ];

  for (const eventType of adminEventTypes) {
    const eventCase = eventCases.find(
      (item) => item.eventType === eventType
    );

    assert.ok(eventCase);

    const adminKey = eventCase.requiredKeys.find(
      (key) => key.endsWith("_ADMIN")
    );

    assert.ok(adminKey);

    const recipients = [
      ...eventCase.requiredKeys,
      adminKey,
    ];

    assert.doesNotThrow(
      () => validateNotificationWorkerEvent(
        createEvent(eventCase, recipients)
      ),
      "Validator saat ini seharusnya menerima lebih dari satu ADMIN pada " + eventType
    );
  }
});
