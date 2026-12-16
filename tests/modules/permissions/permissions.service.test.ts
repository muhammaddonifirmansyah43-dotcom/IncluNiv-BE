import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, txMock } = vi.hoisted(() => {
  const txMock = {
    $queryRaw: vi.fn(),
    mentor: {
      findUnique: vi.fn(),
    },
    assignment: {
      findFirst: vi.fn(),
    },
    permission: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    replacementProcess: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    outboxEvent: {
      create: vi.fn(),
    },
    user: {
      findFirst: vi.fn(),
    },
  };

  return {
    txMock,
    prismaMock: {
      $transaction: vi.fn(),
      permission: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
      },
    },
  };
});

vi.mock("../../../src/config/prisma", () => ({
  prisma: prismaMock,
}));

import {
  createPermission,
  getAllPermissions,
} from "../../../src/modules/permissions/permissions.service";

let assignmentFixture: any;

beforeEach(() => {
  vi.clearAllMocks();

  const startAt = new Date(Date.now() + 60 * 60 * 1000);
  const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);

  assignmentFixture = {
    id: 101,
    mentorId: 11,
    startAt,
    endAt,
    status: "PENDING",
    mentorAcceptedAt: null,
    student: {
      user: {
        fullName: "Mahasiswa Test",
      },
    },
  };

  prismaMock.$transaction.mockImplementation(
    async (callback: any) => callback(txMock)
  );

  txMock.$queryRaw.mockResolvedValue([{ id: 101 }]);

  txMock.mentor.findUnique.mockResolvedValue({
    id: 11,
    user: {
      fullName: "Pendamping Test",
    },
  });

  txMock.assignment.findFirst.mockResolvedValue(assignmentFixture);
  txMock.permission.findUnique.mockResolvedValue(null);
  txMock.permission.findFirst.mockResolvedValue(null);

  txMock.permission.create.mockResolvedValue({
    id: 501,
  });

  txMock.replacementProcess.create.mockResolvedValue({
    id: "rp-501",
  });

  txMock.outboxEvent.create.mockResolvedValue({
    id: "outbox-501",
  });

  txMock.user.findFirst.mockResolvedValue({ id: 9001 });

  prismaMock.permission.findUnique.mockResolvedValue({
    id: 501,
    assignmentId: 101,
    reason: "Sakit",
    startAt,
    endAt,
    createdAt: startAt,
  });
});

describe("createPermission()", () => {

  it("berhasil membuat pengajuan izin yang valid", async () => {
    const result = await createPermission(11, "Sakit", 101, "idem-key-1");

    expect(result).toEqual({
      id: 501,
      assignmentId: 101,
      reason: "Sakit",
      startAt: assignmentFixture.startAt,
      endAt: assignmentFixture.endAt,
      createdAt: assignmentFixture.startAt,
      reused: false,
      replacementProcessId: "rp-501",
      triggerEventId: "PERMISSION:501",
    });

    expect(txMock.permission.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          mentorId: 11,
          assignmentId: 101,
          reason: "Sakit",
          status: "REPLACEMENT_PENDING",
          processStatus: "CHECKING",
          idempotencyKey: "idem-key-1",
          startAt: assignmentFixture.startAt,
          endAt: assignmentFixture.endAt,
        }),
      }),
    );
  });

  it("menolak alasan izin yang kosong", async () => {
    await expect(
      createPermission(11, "   ", 101, "idem-key-2")
    ).rejects.toThrow("Data pengajuan izin atau Idempotency-Key tidak valid");

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("menolak pengajuan setelah jadwal dimulai", async () => {
    txMock.assignment.findFirst.mockResolvedValue({
      ...assignmentFixture,
      startAt: new Date(Date.now() - 1000),
    });

    await expect(
      createPermission(11, "Sakit", 101, "idem-key-3")
    ).rejects.toThrow(
      "Pengajuan izin hanya dapat dilakukan sebelum jadwal dimulai"
    );

    expect(txMock.permission.create).not.toHaveBeenCalled();
  });

  it("menolak assignment yang sudah ONGOING", async () => {
    txMock.assignment.findFirst.mockResolvedValue({
      ...assignmentFixture,
      status: "ONGOING",
      mentorAcceptedAt: new Date(),
    });

    await expect(
      createPermission(11, "Sakit", 101, "idem-key-4")
    ).rejects.toThrow(
      "Pengajuan izin tidak dapat dilakukan untuk penugasan yang sedang berlangsung atau sudah selesai"
    );

    expect(txMock.permission.create).not.toHaveBeenCalled();
  });

  it("mengizinkan pengajuan izin untuk assignment yang sudah disetujui pendamping (ACCEPTED / mentorAcceptedAt !== null)", async () => {
    txMock.assignment.findFirst.mockResolvedValue({
      ...assignmentFixture,
      status: "ACCEPTED",
      mentorAcceptedAt: new Date(),
    });

    const result = await createPermission(11, "Sakit", 101, "idem-key-5");

    expect(result).toEqual({
      id: 501,
      assignmentId: 101,
      reason: "Sakit",
      startAt: assignmentFixture.startAt,
      endAt: assignmentFixture.endAt,
      createdAt: assignmentFixture.startAt,
      reused: false,
      replacementProcessId: "rp-501",
      triggerEventId: "PERMISSION:501",
    });

    expect(txMock.permission.create).toHaveBeenCalledTimes(1);
    expect(txMock.replacementProcess.create).toHaveBeenCalledTimes(1);
    expect(txMock.outboxEvent.create).toHaveBeenCalledTimes(1);
  });

  it("menolak pengajuan permission PENDING yang sudah ada", async () => {
    txMock.permission.findFirst.mockResolvedValue({
      id: 999,
      status: "PENDING",
    });

    await expect(
      createPermission(11, "Sakit", 101, "idem-key-6")
    ).rejects.toThrow(
      "Pengajuan izin untuk penugasan ini masih diproses"
    );

    expect(txMock.permission.create).not.toHaveBeenCalled();
  });

  it("menolak jika data pendamping tidak ditemukan", async () => {
    txMock.mentor.findUnique.mockResolvedValue(null);

    await expect(
      createPermission(11, "Sakit", 101, "idem-key-7")
    ).rejects.toThrow("Pendamping tidak ditemukan");

    expect(txMock.assignment.findFirst).not.toHaveBeenCalled();
  });

  it("menolak assignment yang tidak dimiliki pendamping", async () => {
    txMock.assignment.findFirst.mockResolvedValue(null);

    await expect(
      createPermission(11, "Sakit", 101, "idem-key-8")
    ).rejects.toThrow(
      "Penugasan tidak ditemukan atau bukan milik pendamping tersebut"
    );

    expect(txMock.permission.create).not.toHaveBeenCalled();
  });

  it("menolak assignment yang sudah COMPLETED", async () => {
    txMock.assignment.findFirst.mockResolvedValue({
      ...assignmentFixture,
      status: "COMPLETED",
    });

    await expect(
      createPermission(11, "Sakit", 101, "idem-key-9")
    ).rejects.toThrow(
      "Pengajuan izin tidak dapat dilakukan untuk penugasan yang sedang berlangsung atau sudah selesai"
    );

    expect(txMock.permission.create).not.toHaveBeenCalled();
  });

  it("menolak pengajuan tepat pada waktu mulai assignment", async () => {
    vi.useFakeTimers();

    const now = new Date("2030-01-01T03:00:00.000Z");
    vi.setSystemTime(now);

    txMock.assignment.findFirst.mockResolvedValue({
      ...assignmentFixture,
      startAt: now,
    });

    try {
      await expect(
        createPermission(11, "Sakit", 101, "idem-key-10")
      ).rejects.toThrow(
        "Pengajuan izin hanya dapat dilakukan sebelum jadwal dimulai"
      );

      expect(txMock.permission.create).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

});

describe("getAllPermissions()", () => {
  it("menggunakan relasi Prisma valid classschedule (bukan classSchedules)", async () => {
    prismaMock.permission.findMany.mockResolvedValueOnce([]);

    const result = await getAllPermissions();

    expect(result).toEqual([]);
    expect(prismaMock.permission.findMany).toHaveBeenCalledTimes(1);

    const queryArg = prismaMock.permission.findMany.mock.calls[0][0];
    const studentUserSelect =
      queryArg.include.assignment.include.student.select.user.select;

    expect(studentUserSelect).toHaveProperty("classschedule");
    expect(studentUserSelect).not.toHaveProperty("classSchedules");
  });
});
