import test from "node:test";
import assert from "node:assert/strict";

import {
  classifyNotificationError,
  NOTIFICATION_TRANSIENT_ERROR_CODES,
} from "./notification.error-classifier";

import {
  NotificationPayloadValidationError,
} from "./notification.validator";

import {
  NotificationTemplateRenderError,
} from "./notification.dispatcher";

test("payload tidak valid diklasifikasikan sebagai PERMANENT", () => {
  const error = new NotificationPayloadValidationError(
    "Payload tidak valid."
  );

  assert.deepEqual(classifyNotificationError(error), {
    category: "PERMANENT",
    retryable: false,
    errorCode: "INVALID_NOTIFICATION_PAYLOAD",
    reason: "INVALID_PAYLOAD",
  });
});

test("template gagal dirender diklasifikasikan sebagai PERMANENT", () => {
  const error = new NotificationTemplateRenderError(
    "Template tidak dapat dirender."
  );

  assert.deepEqual(classifyNotificationError(error), {
    category: "PERMANENT",
    retryable: false,
    errorCode: "NOTIFICATION_TEMPLATE_RENDER_FAILED",
    reason: "TEMPLATE_RENDER_FAILED",
  });
});

test("semua kode error operasional yang dikenal diklasifikasikan TRANSIENT", () => {
  for (const errorCode of NOTIFICATION_TRANSIENT_ERROR_CODES) {
    const result = classifyNotificationError({ code: errorCode });

    assert.deepEqual(
      result,
      {
        category: "TRANSIENT",
        retryable: true,
        errorCode,
        reason: "TEMPORARY_OPERATIONAL_ERROR",
      },
      "Kode " + errorCode + " seharusnya TRANSIENT."
    );
  }
});

test("kode error yang tidak dikenal diklasifikasikan UNKNOWN", () => {
  const result = classifyNotificationError({
    code: "SOME_UNRECOGNIZED_ERROR",
  });

  assert.deepEqual(result, {
    category: "UNKNOWN",
    retryable: null,
    errorCode: "SOME_UNRECOGNIZED_ERROR",
    reason: "UNCLASSIFIED_ERROR",
  });
});

test("Error biasa tanpa kode diklasifikasikan UNKNOWN", () => {
  const result = classifyNotificationError(
    new Error("Terjadi kesalahan yang belum dikenali.")
  );

  assert.equal(result.category, "UNKNOWN");
  assert.equal(result.retryable, null);
  assert.equal(result.errorCode, null);
});

test("nilai primitive dan null diklasifikasikan UNKNOWN", () => {
  for (const error of [null, undefined, "error", 500, true]) {
    const result = classifyNotificationError(error);

    assert.equal(result.category, "UNKNOWN");
    assert.equal(result.retryable, null);
    assert.equal(result.errorCode, null);
  }
});

test("kode error yang bukan string diklasifikasikan UNKNOWN", () => {
  for (const code of [123, null, undefined, "", "   "]) {
    const result = classifyNotificationError({ code });

    assert.equal(result.category, "UNKNOWN");
    assert.equal(result.retryable, null);
  }
});

test("kode error dengan spasi di sekelilingnya tetap dikenali", () => {
  const result = classifyNotificationError({
    code: " ECONNRESET ",
  });

  assert.equal(result.category, "TRANSIENT");
  assert.equal(result.retryable, true);
  assert.equal(result.errorCode, "ECONNRESET");
});

test("kode error transient Prisma dan MySQL diklasifikasikan TRANSIENT", () => {
  const dbTransientCodes = [
    "P1001",
    "P1002",
    "P1008",
    "P1017",
    "P2024",
    "P2034",
    "ER_LOCK_DEADLOCK",
    "ER_LOCK_WAIT_TIMEOUT",
    "ER_CON_COUNT_ERROR",
  ];

  for (const code of dbTransientCodes) {
    const result = classifyNotificationError({ code });

    assert.deepEqual(result, {
      category: "TRANSIENT",
      retryable: true,
      errorCode: code,
      reason: "TEMPORARY_OPERATIONAL_ERROR",
    });
  }
});

test("kode error Prisma non-transient tetap diklasifikasikan UNKNOWN", () => {
  for (const code of ["P2002", "P2025", "P2003"]) {
    const result = classifyNotificationError({ code });

    assert.equal(result.category, "UNKNOWN");
    assert.equal(result.retryable, null);
    assert.equal(result.errorCode, code);
  }
});
