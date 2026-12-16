import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, txMock } = vi.hoisted(() => {
  const txMock = {
    assignment: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
      findUnique: vi.fn(),
    },
    attendance: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
  };

  return {
    txMock,
    prismaMock: {
      mentor: {
        findUnique: vi.fn(),
      },
      $transaction: vi.fn(),
    },
  };
});

vi.mock("../../../src/config/prisma", () => ({
  prisma: prismaMock,
}));

import { confirmAttendance } from "../../../src/modules/attendance/attendance.service";

const assignmentFixture = {
  id: 101,
  mentorId: 11,
  startAt: new Date("2026-12-14T10:00:00.000Z"),
  endAt: new Date("2026-12-14T11:00:00.000Z"),
  status: "ACCEPTED",
};

beforeEach(() => {
  vi.clearAllMocks();

  prismaMock.mentor.findUnique.mockResolvedValue({
    id: 11,
    userId: 110,
  });

  prismaMock.$transaction.mockImplementation(
    async (callback: any) => callback(txMock)
  );

  txMock.assignment.findFirst.mockResolvedValue(assignmentFixture);
  txMock.attendance.findUnique.mockResolvedValue(null);
  txMock.attendance.create.mockResolvedValue({
    id: 201,
    assignmentId: 101,
  });
  txMock.assignment.updateMany.mockResolvedValue({ count: 1 });
  txMock.assignment.findUnique.mockResolvedValue({
    ...assignmentFixture,
    status: "COMPLETED",
  });
});

describe("confirmAttendance()", () => {
  it("menerima konfirmasi sebelum waktu mulai pendampingan", async () => {
    const requestReceivedAt = new Date("2026-12-14T09:59:00.000Z");

    const result = await confirmAttendance(
      101,
      110,
      "Hadir",
      requestReceivedAt
    );

    expect(result.attendance).toEqual({
      id: 201,
      assignmentId: 101,
    });

    expect(txMock.attendance.create).toHaveBeenCalledTimes(1);
    expect(txMock.assignment.updateMany).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      scenario: "tepat pada waktu mulai",
      requestReceivedAt: new Date("2026-12-14T10:00:00.000Z"),
    },
    {
      scenario: "setelah waktu mulai",
      requestReceivedAt: new Date("2026-12-14T10:01:00.000Z"),
    },
  ])("menolak konfirmasi $scenario", async ({ requestReceivedAt }) => {
    await expect(
      confirmAttendance(
        101,
        110,
        "Hadir",
        requestReceivedAt
      )
    ).rejects.toThrow(
      "Batas waktu konfirmasi kehadiran telah berakhir"
    );

    expect(txMock.attendance.create).not.toHaveBeenCalled();
    expect(txMock.assignment.updateMany).not.toHaveBeenCalled();
  });
});