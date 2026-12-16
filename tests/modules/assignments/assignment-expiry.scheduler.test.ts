import { beforeEach, describe, expect, it, vi } from "vitest";

type MockPermissionStatus =
  | "PENDING"
  | "REPLACEMENT_PENDING"
  | "APPROVED"
  | "APPROVED_NO_REPLACEMENT";

interface MockAssignmentRecord {
  id: number;
  status: string;
  startAt: Date;
  attendance: null | { id: number };
  permissions: Array<{ status: MockPermissionStatus }>;
  student: { user: { fullName: string } };
}

interface MockOutboxRecord {
  id: string;
  eventId: string;
  eventType: string;
  payload: unknown;
  scheduledAt: Date | null;
}

const {
  assignmentRecords,
  outboxStore,
  prismaMock,
  txMock,
} = vi.hoisted(() => {
  const records: MockAssignmentRecord[] = [];
  const store: MockOutboxRecord[] = [];

  const matchesExpiryFilter = (
    record: MockAssignmentRecord,
    where: {
      status?: { in?: string[] };
      startAt?: { lt?: Date };
      attendance?: { is?: null };
      permission?: { none?: { status?: { in?: string[] } | string } };
    },
  ): boolean => {
    if (where.status?.in && !where.status.in.includes(record.status)) {
      return false;
    }

    if (where.startAt?.lt && !(record.startAt < where.startAt.lt)) {
      return false;
    }

    if (where.attendance?.is === null && record.attendance !== null) {
      return false;
    }

    const noneStatus = where.permission?.none?.status;
    if (noneStatus) {
      const excluded =
        typeof noneStatus === "string" ? [noneStatus] : (noneStatus.in ?? []);
      if (record.permissions.some((p) => excluded.includes(p.status))) {
        return false;
      }
    }

    return true;
  };

  const tx = {
    assignment: {
      updateMany: vi.fn(
        async ({ where }: { where: Record<string, unknown> }) => {
          const target = records.find(
            (r) => r.id === where.id && matchesExpiryFilter(r, where as never),
          );
          if (!target) return { count: 0 };
          target.status = "UNFULFILLED";
          return { count: 1 };
        },
      ),
    },
    user: {
      findFirst: vi.fn(async () => ({ id: 9001 })),
    },
    outboxEvent: {
      findUnique: vi.fn(
        async ({ where }: { where: { eventId: string } }) =>
          store.find((item) => item.eventId === where.eventId) ?? null,
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const record: MockOutboxRecord = {
          id: `outbox-${store.length + 1}`,
          eventId: data.eventId as string,
          eventType: data.eventType as string,
          payload: data.payload,
          scheduledAt: (data.scheduledAt as Date | null) ?? null,
        };
        store.push(record);
        return record;
      }),
    },
  };

  const prisma = {
    assignment: {
      findMany: vi.fn(
        async ({ where }: { where: Record<string, unknown> }) => {
          return records
            .filter((r) => matchesExpiryFilter(r, where as never))
            .map((r) => ({ id: r.id, student: r.student }));
        },
      ),
    },
    $transaction: vi.fn(async (cb: (txArg: typeof tx) => Promise<unknown>) => {
      // Snapshot untuk mensimulasikan rollback penuh jika transaksi gagal
      const snapshotStatuses = records.map((r) => r.status);
      const snapshotOutboxLen = store.length;
      try {
        return await cb(tx);
      } catch (error) {
        records.forEach((r, idx) => {
          r.status = snapshotStatuses[idx];
        });
        store.length = snapshotOutboxLen;
        throw error;
      }
    }),
  };

  return {
    assignmentRecords: records,
    outboxStore: store,
    prismaMock: prisma,
    txMock: tx,
  };
});

vi.mock("../../../src/config/prisma", () => ({
  prisma: prismaMock,
  default: prismaMock,
}));

vi.mock(
  "../../../src/modules/attendance/attendance-confirmation.registry",
  () => ({
    isAttendanceConfirmationActive: vi.fn(() => false),
  }),
);

import { expirePastAssignments } from "../../../src/modules/assignments/assignment-expiry.scheduler";
import { createOutboxEventOnce } from "../../../src/modules/notifications/outbox.persistence";
import { validateNotificationWorkerEvent } from "../../../src/modules/notifications/notification.validator";
import { dispatchNotificationEvent } from "../../../src/modules/notifications/notification.dispatcher";

describe("expirePastAssignments() — Transactional Outbox ASSIGNMENT_ATTENDANCE_UNCONFIRMED", () => {
  const pastDate = new Date("2026-01-01T02:00:00.000Z");
  const futureDate = new Date("2030-01-01T02:00:00.000Z");

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    assignmentRecords.length = 0;
    outboxStore.length = 0;
    txMock.user.findFirst.mockResolvedValue({ id: 9001 });
  });

  it("mengubah Assignment expired menjadi UNFULFILLED dan membuat 1 Outbox event ASSIGNMENT_ATTENDANCE_UNCONFIRMED yang lolos validator & dispatcher asli", async () => {
    assignmentRecords.push({
      id: 101,
      status: "ACCEPTED",
      startAt: pastDate,
      attendance: null,
      permissions: [],
      student: { user: { fullName: "Ani Mahasiswa" } },
    });

    await expirePastAssignments();

    expect(assignmentRecords[0].status).toBe("UNFULFILLED");
    expect(txMock.user.findFirst).toHaveBeenCalledWith({
      where: { role: "ADMIN" },
      orderBy: { id: "asc" },
      select: { id: true },
    });

    expect(outboxStore).toHaveLength(1);
    const outboxEvent = outboxStore[0];
    expect(outboxEvent.eventId).toBe("ASSIGNMENT_ATTENDANCE_UNCONFIRMED:101");
    expect(outboxEvent.eventType).toBe("ASSIGNMENT_ATTENDANCE_UNCONFIRMED");

    // Validasi NYATA terhadap Notification Validator & Dispatcher asli
    const validated = validateNotificationWorkerEvent({
      eventType: outboxEvent.eventType,
      payload: outboxEvent.payload,
    });
    const drafts = dispatchNotificationEvent(validated);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toEqual({
      userId: 9001,
      title: "Jadwal Pendampingan Belum Terpenuhi",
      body: "Jadwal pendampingan mahasiswa Ani Mahasiswa belum terpenuhi karena tanggal pelaksanaan telah lewat tanpa konfirmasi kehadiran.",
      type: "ASSIGNMENT_ATTENDANCE_UNCONFIRMED",
      referenceId: 101,
    });

    // Retry dengan eventId deterministik yang sama bersifat idempotent (tidak duplikat)
    const retryResult = await createOutboxEventOnce(
      {
        eventId: outboxEvent.eventId,
        eventType: "ASSIGNMENT_ATTENDANCE_UNCONFIRMED",
        payload: outboxEvent.payload,
      },
      txMock as never,
    );
    expect(retryResult.outcome).toBe("ALREADY_EXISTS");
    expect(outboxStore).toHaveLength(1);
  });

  it("tetap mengubah Assignment menjadi UNFULFILLED tanpa Outbox event jika tidak ada Admin", async () => {
    txMock.user.findFirst.mockResolvedValueOnce(null);

    assignmentRecords.push({
      id: 102,
      status: "PENDING",
      startAt: pastDate,
      attendance: null,
      permissions: [],
      student: { user: { fullName: "Budi Mahasiswa" } },
    });

    await expirePastAssignments();

    expect(assignmentRecords[0].status).toBe("UNFULFILLED");
    expect(outboxStore).toHaveLength(0);
  });

  it("me-rollback perubahan Assignment jika penulisan Outbox gagal (atomik dalam 1 transaksi)", async () => {
    txMock.outboxEvent.create.mockRejectedValueOnce(
      new Error("Outbox write error"),
    );

    assignmentRecords.push({
      id: 103,
      status: "ACCEPTED",
      startAt: pastDate,
      attendance: null,
      permissions: [],
      student: { user: { fullName: "Citra Mahasiswa" } },
    });

    await expirePastAssignments();

    // Karena Outbox gagal di dalam $transaction, status Assignment ikut di-rollback
    expect(assignmentRecords[0].status).toBe("ACCEPTED");
    expect(outboxStore).toHaveLength(0);
  });

  it("mengecualikan Assignment dengan Permission PENDING, REPLACEMENT_PENDING, sudah memiliki Attendance, atau belum melewati batas expiry", async () => {
    assignmentRecords.push(
      {
        id: 201,
        status: "PENDING",
        startAt: pastDate,
        attendance: null,
        permissions: [{ status: "PENDING" }],
        student: { user: { fullName: "Mhs Pending" } },
      },
      {
        id: 202,
        status: "ACCEPTED",
        startAt: pastDate,
        attendance: null,
        permissions: [{ status: "REPLACEMENT_PENDING" }],
        student: { user: { fullName: "Mhs Replacement Pending" } },
      },
      {
        id: 203,
        status: "ACCEPTED",
        startAt: pastDate,
        attendance: { id: 88 },
        permissions: [],
        student: { user: { fullName: "Mhs Sudah Hadir" } },
      },
      {
        id: 204,
        status: "ACCEPTED",
        startAt: futureDate,
        attendance: null,
        permissions: [],
        student: { user: { fullName: "Mhs Belum Lewat Batas" } },
      },
    );

    await expirePastAssignments();

    expect(txMock.assignment.updateMany).not.toHaveBeenCalled();
    expect(outboxStore).toHaveLength(0);
    expect(assignmentRecords.map((r) => r.status)).toEqual([
      "PENDING",
      "ACCEPTED",
      "ACCEPTED",
      "ACCEPTED",
    ]);
  });

  it("tetap memproses Assignment dengan Permission berstatus terminal (APPROVED / APPROVED_NO_REPLACEMENT)", async () => {
    assignmentRecords.push(
      {
        id: 301,
        status: "ACCEPTED",
        startAt: pastDate,
        attendance: null,
        permissions: [{ status: "APPROVED" }],
        student: { user: { fullName: "Mhs Approved" } },
      },
      {
        id: 302,
        status: "PENDING",
        startAt: pastDate,
        attendance: null,
        permissions: [{ status: "APPROVED_NO_REPLACEMENT" }],
        student: { user: { fullName: "Mhs Approved No Rep" } },
      },
    );

    await expirePastAssignments();

    expect(assignmentRecords.map((r) => r.status)).toEqual([
      "UNFULFILLED",
      "UNFULFILLED",
    ]);
    expect(outboxStore).toHaveLength(2);
    expect(outboxStore.map((e) => e.eventId)).toEqual([
      "ASSIGNMENT_ATTENDANCE_UNCONFIRMED:301",
      "ASSIGNMENT_ATTENDANCE_UNCONFIRMED:302",
    ]);
  });
});
