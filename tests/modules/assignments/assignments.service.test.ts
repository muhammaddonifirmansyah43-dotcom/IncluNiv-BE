import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    student: {
      findUnique: vi.fn(),
    },
    mentor: {
      findUnique: vi.fn(),
    },
    assignment: {
      findMany: vi.fn(),
    },
  },
}));

vi.mock("../../../src/config/prisma", () => ({
  prisma: prismaMock,
}));

import {
  getMyAssignments,
  getStudentAssignmentHistory,
} from "../../../src/modules/assignments/assignments.service";

beforeEach(() => {
  vi.clearAllMocks();

  prismaMock.student.findUnique.mockResolvedValue({
    id: 1,
  });

  prismaMock.mentor.findUnique.mockResolvedValue({
    id: 10,
  });

  prismaMock.assignment.findMany.mockResolvedValue([]);
});

describe("Assignments Service - UNFULFILLED filtering", () => {
  it("mengecualikan UNFULFILLED dari daftar mahasiswa", async () => {
    await getMyAssignments(101, "STUDENT");

    expect(prismaMock.assignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          studentId: 1,
          status: {
            not: "UNFULFILLED",
          },
        },
      })
    );
  });

  it("mengecualikan UNFULFILLED dari daftar pendamping", async () => {
    await getMyAssignments(110, "MENTOR");

    expect(prismaMock.assignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          mentorId: 10,
          status: {
            not: "UNFULFILLED",
          },
        },
      })
    );
  });

  it("tetap menampilkan UNFULFILLED dalam riwayat mahasiswa untuk Admin", async () => {
    await getStudentAssignmentHistory(1);

    const query =
      prismaMock.assignment.findMany.mock.calls[0]?.[0];

    expect(query.where).toEqual({
      studentId: 1,
    });

    expect(query.where).not.toHaveProperty("status");
  });
});
