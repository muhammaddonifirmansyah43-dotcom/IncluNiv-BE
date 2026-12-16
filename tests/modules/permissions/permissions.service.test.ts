import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, txMock, createNotificationMock } = vi.hoisted(() => {
  const txMock = {
    mentor: {
      findUnique: vi.fn(),
    },
    assignment: {
      findFirst: vi.fn(),
    },
    permission: {
      findFirst: vi.fn(),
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
    },
    createNotificationMock: vi.fn(),
  };
});

vi.mock("../../../src/config/prisma", () => ({
  prisma: prismaMock,
}));

vi.mock("../../../src/modules/notifications/notifications.service", () => ({
  createNotification: createNotificationMock,
}));

import { createPermission } from "../../../src/modules/permissions/permissions.service";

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

  txMock.mentor.findUnique.mockResolvedValue({
    id: 11,
    user: {
      fullName: "Pendamping Test",
    },
  });

  txMock.assignment.findFirst.mockResolvedValue(assignmentFixture);
  txMock.permission.findFirst.mockResolvedValue(null);

  txMock.permission.create.mockResolvedValue({
    id: 501,
    assignmentId: 101,
    status: "PENDING",
  });

  txMock.user.findFirst.mockResolvedValue(null);
});

describe("createPermission()", () => {

  it("berhasil membuat pengajuan izin yang valid", async () => {
    const result = await createPermission(11, "Sakit", 101);

    expect(result).toEqual({
      id: 501,
      assignmentId: 101,
      status: "PENDING",
    });

    expect(txMock.permission.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        mentorId: 11,
        assignmentId: 101,
        reason: "Sakit",
        status: "PENDING",
        processStatus: "CHECKING",
        startAt: assignmentFixture.startAt,
        endAt: assignmentFixture.endAt,
      }),
    });
  });

  it("menolak alasan izin yang kosong", async () => {
    await expect(
      createPermission(11, "   ", 101)
    ).rejects.toThrow("Alasan izin wajib diisi");

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("menolak pengajuan setelah jadwal dimulai", async () => {
    txMock.assignment.findFirst.mockResolvedValue({
      ...assignmentFixture,
      startAt: new Date(Date.now() - 1000),
    });

    await expect(
      createPermission(11, "Sakit", 101)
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
      createPermission(11, "Sakit", 101)
    ).rejects.toThrow(
      "Pengajuan izin tidak dapat dilakukan setelah penugasan disetujui"
    );

    expect(txMock.permission.create).not.toHaveBeenCalled();
  });

  it("menolak assignment yang sudah memiliki waktu persetujuan", async () => {
    txMock.assignment.findFirst.mockResolvedValue({
      ...assignmentFixture,
      mentorAcceptedAt: new Date(),
    });

    await expect(
      createPermission(11, "Sakit", 101)
    ).rejects.toThrow(
      "Pengajuan izin tidak dapat dilakukan setelah penugasan disetujui"
    );

    expect(txMock.permission.create).not.toHaveBeenCalled();
  });

  it("menolak pengajuan permission PENDING yang sudah ada", async () => {
    txMock.permission.findFirst.mockResolvedValue({
      id: 999,
      status: "PENDING",
    });

    await expect(
      createPermission(11, "Sakit", 101)
    ).rejects.toThrow(
      "Pengajuan izin untuk penugasan ini masih diproses"
    );

    expect(txMock.permission.create).not.toHaveBeenCalled();
  });

  it("menolak jika data pendamping tidak ditemukan", async () => {
    txMock.mentor.findUnique.mockResolvedValue(null);

    await expect(
      createPermission(11, "Sakit", 101)
    ).rejects.toThrow("Pendamping tidak ditemukan");

    expect(txMock.assignment.findFirst).not.toHaveBeenCalled();
  });

  it("menolak assignment yang tidak dimiliki pendamping", async () => {
    txMock.assignment.findFirst.mockResolvedValue(null);

    await expect(
      createPermission(11, "Sakit", 101)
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
      createPermission(11, "Sakit", 101)
    ).rejects.toThrow(
      "Pengajuan izin tidak dapat dilakukan setelah penugasan disetujui"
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
        createPermission(11, "Sakit", 101)
      ).rejects.toThrow(
        "Pengajuan izin hanya dapat dilakukan sebelum jadwal dimulai"
      );

      expect(txMock.permission.create).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

});
