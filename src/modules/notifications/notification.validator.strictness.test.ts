import test from "node:test";
import assert from "node:assert/strict";

import { validateNotificationWorkerEvent } from "./notification.validator";

function createValidAssignmentAssignedEvent() {
  return {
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
  };
}

test("validator menolak properti tambahan pada event utama", () => {
  const event = {
    ...createValidAssignmentAssignedEvent(),
    unexpectedProperty: true,
  };

  assert.throws(() => validateNotificationWorkerEvent(event));
});

test("validator menolak properti tambahan pada payload event", () => {
  const event = createValidAssignmentAssignedEvent();
  const invalidEvent = {
    ...event,
    payload: {
      ...event.payload,
      unexpectedProperty: true,
    },
  };

  assert.throws(() => validateNotificationWorkerEvent(invalidEvent));
});

test("validator menolak properti tambahan pada recipient", () => {
  const event = createValidAssignmentAssignedEvent();
  const invalidEvent = {
    ...event,
    payload: {
      ...event.payload,
      recipients: event.payload.recipients.map((recipient, index) =>
        index === 0
          ? { ...recipient, unexpectedRole: "STUDENT" }
          : recipient
      ),
    },
  };

  assert.throws(() => validateNotificationWorkerEvent(invalidEvent));
});

test("validator menolak properti tambahan pada template data", () => {
  const event = createValidAssignmentAssignedEvent();
  const invalidEvent = {
    ...event,
    payload: {
      ...event.payload,
      recipients: event.payload.recipients.map((recipient, index) =>
        index === 0
          ? {
              ...recipient,
              data: {
                ...recipient.data,
                unexpectedField: "nilai tambahan",
              },
            }
          : recipient
      ),
    },
  };

  assert.throws(() => validateNotificationWorkerEvent(invalidEvent));
});

test("validator tetap menerima payload Assignment Assigned yang valid", () => {
  const event = createValidAssignmentAssignedEvent();

  assert.doesNotThrow(() => validateNotificationWorkerEvent(event));
});
