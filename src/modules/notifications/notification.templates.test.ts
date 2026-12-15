import test from "node:test";
import assert from "node:assert/strict";

import { notificationTemplates } from "./notification.templates";

const EXPECTED_TEMPLATE_COUNT = 15;

const EXPECTED_EVENT_TYPES = [
  "PERMISSION_SUBMITTED",
  "REPLACEMENT_COMPLETED",
  "REPLACEMENT_UNFULFILLED",
  "ASSIGNMENT_ASSIGNED",
  "ASSIGNMENT_UNFULFILLED",
  "ASSIGNMENT_STARTED",
  "ASSIGNMENT_ATTENDANCE_UNCONFIRMED",
  "ASSIGNMENT_UPCOMING",
];

const templateEntries = Object.entries(notificationTemplates);

test("Template Registry memiliki 15 template", () => {
  assert.equal(templateEntries.length, EXPECTED_TEMPLATE_COUNT);
});

test("Template Registry mencakup seluruh 8 event notifikasi", () => {
  const actualEventTypes = [
    ...new Set(templateEntries.map(([, template]) => template.eventType)),
  ].sort();

  assert.deepEqual(actualEventTypes, [...EXPECTED_EVENT_TYPES].sort());
});

test("Setiap placeholder body terdaftar pada requiredData", () => {
  for (const [templateKey, template] of templateEntries) {
    const placeholders = Array.from(
      template.body.matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/g),
      (match) => match[1]
    );

    const uniquePlaceholders = [...new Set(placeholders)].sort();
    const requiredData = [...template.requiredData].sort();

    assert.equal(
      new Set(template.requiredData).size,
      template.requiredData.length,
      "requiredData duplikat pada " + templateKey
    );

    assert.deepEqual(
      uniquePlaceholders,
      requiredData,
      "Placeholder dan requiredData tidak konsisten pada " + templateKey
    );
  }
});

test("Notification type harus sama dengan event type", () => {
  for (const [templateKey, template] of templateEntries) {
    assert.equal(
      template.notificationType,
      template.eventType,
      "Notification type tidak sesuai pada " + templateKey
    );
  }
});

test("Semua template menggunakan referenceIdField assignmentId", () => {
  for (const [templateKey, template] of templateEntries) {
    assert.equal(
      template.referenceIdField,
      "assignmentId",
      "Reference field tidak sesuai pada " + templateKey
    );
  }
});

test("Setiap template mempunyai title dan body yang tidak kosong", () => {
  for (const [templateKey, template] of templateEntries) {
    assert.ok(
      template.title.trim().length > 0,
      "Title kosong pada " + templateKey
    );

    assert.ok(
      template.body.trim().length > 0,
      "Body kosong pada " + templateKey
    );

    assert.doesNotMatch(
      template.title,
      /\{\{[^}]+\}\}/,
      "Title memiliki placeholder pada " + templateKey
    );
  }
});
