/**
 * Notification Error Classifier
 *
 * Mengklasifikasikan error yang muncul selama pemrosesan Notification.
 *
 * PERMANENT:
 * Error yang tidak akan selesai hanya dengan mengulang proses.
 *
 * TRANSIENT:
 * Error operasional sementara yang dapat dipertimbangkan untuk retry.
 *
 * UNKNOWN:
 * Error yang belum memiliki aturan klasifikasi.
 * Worker tidak boleh mengambil keputusan retry otomatis
 * hanya berdasarkan kategori UNKNOWN.
 *
 * Catatan:
 * Kode error khusus Persistence akan ditambahkan setelah
 * kontrak Persistence final tersedia.
 */

const PERMANENT_ERROR_CODES = [
  "INVALID_NOTIFICATION_PAYLOAD",
  "NOTIFICATION_TEMPLATE_RENDER_FAILED",
] as const;

export const NOTIFICATION_TRANSIENT_ERROR_CODES = [
  "ECONNRESET",
  "ETIMEDOUT",
  "ECONNREFUSED",
  "ECONNABORTED",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "PROTOCOL_CONNECTION_LOST",
  // Prisma transient connection, pool, and transaction conflict codes
  "P1001",
  "P1002",
  "P1008",
  "P1017",
  "P2024",
  "P2034",
  // MySQL / MariaDB transient lock and connection codes
  "ER_LOCK_DEADLOCK",
  "ER_LOCK_WAIT_TIMEOUT",
  "ER_CON_COUNT_ERROR",
] as const;

export type NotificationErrorClassification =
  | {
      category: "PERMANENT";
      retryable: false;
      errorCode: string;
      reason: "INVALID_PAYLOAD" | "TEMPLATE_RENDER_FAILED";
    }
  | {
      category: "TRANSIENT";
      retryable: true;
      errorCode: string;
      reason: "TEMPORARY_OPERATIONAL_ERROR";
    }
  | {
      category: "UNKNOWN";
      retryable: null;
      errorCode: string | null;
      reason: "UNCLASSIFIED_ERROR";
    };

/**
 * Mengambil properti code dari error tanpa mengasumsikan
 * semua nilai yang dilempar merupakan instance Error.
 */
function extractErrorCode(error: unknown): string | null {
  if (
    error === null ||
    (typeof error !== "object" && typeof error !== "function")
  ) {
    return null;
  }

  const code = (error as { code?: unknown }).code;

  if (typeof code !== "string" || code.trim().length === 0) {
    return null;
  }

  return code.trim();
}

/**
 * Mengklasifikasikan error Notification.
 *
 * Error yang tidak dikenali dikembalikan sebagai UNKNOWN.
 * Jangan menganggap UNKNOWN sebagai error sementara.
 */
export function classifyNotificationError(
  error: unknown
): NotificationErrorClassification {
  const errorCode = extractErrorCode(error);

  if (errorCode === "INVALID_NOTIFICATION_PAYLOAD") {
    return {
      category: "PERMANENT",
      retryable: false,
      errorCode,
      reason: "INVALID_PAYLOAD",
    };
  }

  if (errorCode === "NOTIFICATION_TEMPLATE_RENDER_FAILED") {
    return {
      category: "PERMANENT",
      retryable: false,
      errorCode,
      reason: "TEMPLATE_RENDER_FAILED",
    };
  }

  if (
    errorCode !== null &&
    (NOTIFICATION_TRANSIENT_ERROR_CODES as readonly string[]).includes(
      errorCode
    )
  ) {
    return {
      category: "TRANSIENT",
      retryable: true,
      errorCode,
      reason: "TEMPORARY_OPERATIONAL_ERROR",
    };
  }

  return {
    category: "UNKNOWN",
    retryable: null,
    errorCode,
    reason: "UNCLASSIFIED_ERROR",
  };
}
