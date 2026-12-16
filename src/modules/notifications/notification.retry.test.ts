import test from "node:test";
import assert from "node:assert/strict";

import {
  calculateNotificationRetry,
  MAX_NOTIFICATION_ATTEMPTS,
  NOTIFICATION_RETRY_DELAYS_MS,
} from "./notification.retry";

const baseDate = new Date("2026-12-15T10:00:00.000Z");

test("konfigurasi retry memiliki maksimal 5 percobaan", () => {
  assert.equal(MAX_NOTIFICATION_ATTEMPTS, 5);
});

test("interval retry sesuai kebijakan yang disepakati", () => {
  assert.deepEqual(NOTIFICATION_RETRY_DELAYS_MS, [
    60_000,
    300_000,
    900_000,
    3_600_000,
  ]);
});

test("percobaan gagal pertama dijadwalkan ulang setelah 1 menit", () => {
  const result = calculateNotificationRetry(1, baseDate);

  assert.equal(result.action, "RETRY");

  if (result.action === "RETRY") {
    assert.equal(result.delayMs, 60_000);
    assert.equal(
      result.nextRetryAt.getTime(),
      baseDate.getTime() + 60_000
    );
  }
});

test("percobaan gagal kedua dijadwalkan ulang setelah 5 menit", () => {
  const result = calculateNotificationRetry(2, baseDate);

  assert.equal(result.action, "RETRY");

  if (result.action === "RETRY") {
    assert.equal(result.delayMs, 300_000);
    assert.equal(
      result.nextRetryAt.getTime(),
      baseDate.getTime() + 300_000
    );
  }
});

test("percobaan gagal ketiga dijadwalkan ulang setelah 15 menit", () => {
  const result = calculateNotificationRetry(3, baseDate);

  assert.equal(result.action, "RETRY");

  if (result.action === "RETRY") {
    assert.equal(result.delayMs, 900_000);
    assert.equal(
      result.nextRetryAt.getTime(),
      baseDate.getTime() + 900_000
    );
  }
});

test("percobaan gagal keempat dijadwalkan ulang setelah 1 jam", () => {
  const result = calculateNotificationRetry(4, baseDate);

  assert.equal(result.action, "RETRY");

  if (result.action === "RETRY") {
    assert.equal(result.delayMs, 3_600_000);
    assert.equal(
      result.nextRetryAt.getTime(),
      baseDate.getTime() + 3_600_000
    );
  }
});

test("percobaan gagal kelima menghasilkan FAILED", () => {
  const result = calculateNotificationRetry(5, baseDate);

  assert.deepEqual(result, {
    action: "FAILED",
    attemptCount: 5,
    delayMs: 0,
    nextRetryAt: null,
    reason: "MAX_ATTEMPTS_REACHED",
  });
});

test("percobaan keenam tidak menghasilkan retry tambahan", () => {
  const result = calculateNotificationRetry(6, baseDate);

  assert.equal(result.action, "FAILED");

  if (result.action === "FAILED") {
    assert.equal(result.nextRetryAt, null);
    assert.equal(result.reason, "MAX_ATTEMPTS_REACHED");
  }
});

test("hasil retry menggunakan waktu kegagalan sebagai dasar perhitungan", () => {
  const failedAt = new Date("2026-12-15T12:30:00.000Z");
  const result = calculateNotificationRetry(1, failedAt);

  assert.equal(result.action, "RETRY");

  if (result.action === "RETRY") {
    assert.equal(
      result.nextRetryAt.toISOString(),
      "2026-12-15T12:31:00.000Z"
    );
  }
});

test("menolak attemptCount nol, negatif, pecahan, dan bukan angka", () => {
  for (const attemptCount of [0, -1, 1.5, NaN]) {
    assert.throws(
      () => calculateNotificationRetry(attemptCount, baseDate),
      RangeError
    );
  }
});

test("menolak tanggal kegagalan yang tidak valid", () => {
  assert.throws(
    () => calculateNotificationRetry(1, new Date("invalid")),
    RangeError
  );
});
