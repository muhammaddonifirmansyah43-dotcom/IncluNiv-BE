import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  prismaMock,
  getActiveSemesterMock,
  saveMentorScheduleChangeWithOutboxMock,
} = vi.hoisted(() => ({
  prismaMock: {
    classschedule: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
  getActiveSemesterMock: vi.fn(),
  saveMentorScheduleChangeWithOutboxMock: vi.fn(),
}));

vi.mock("../../../src/config/prisma", () => ({
  prisma: prismaMock,
  default: prismaMock,
}));

vi.mock("../../../src/modules/schedules/schedules.persistence", () => ({
  getActiveSemester: getActiveSemesterMock,
  saveMentorScheduleChangeWithOutbox: saveMentorScheduleChangeWithOutboxMock,
}));

import {
  createSchedule,
  deleteSchedule,
  getMySchedules,
  updateSchedule,
} from "../../../src/modules/schedules/schedules.service";

const activeSemesterFixture = {
  id: 42,
  startDate: new Date("2026-09-01T00:00:00.000Z"),
  endDate: new Date("2026-12-31T16:59:59.000Z"),
};

describe("schedules.service — integrasi semester aktif, validasi dayOfWeek, bentrok, dan alur MENTOR", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getActiveSemesterMock.mockResolvedValue(activeSemesterFixture);
  });

  it("mahasiswa membuat jadwal ketika semester aktif tersedia tanpa perlu mengirim semesterId dan menyimpan semesterId aktif", async () => {
    prismaMock.classschedule.findFirst.mockResolvedValue(null);
    prismaMock.classschedule.create.mockResolvedValue({
      id: 10,
      courseName: "Pemrograman Web",
      dayOfWeek: 1,
      startTime: "08:00",
      endTime: "10:00",
      location: "Lab 1",
      createdAt: new Date("2026-12-16T00:00:00.000Z"),
    });

    // Request mahasiswa tidak menyertakan semesterId
    const studentRequestPayload = {
      courseName: "Pemrograman Web",
      dayOfWeek: 1,
      startTime: "08:00",
      endTime: "10:00",
      location: "Lab 1",
    };

    const created = await createSchedule(
      100,
      studentRequestPayload,
      "STUDENT",
    );

    expect(created.dayOfWeek).toBe(1);
    expect(getActiveSemesterMock).toHaveBeenCalledTimes(1);
    expect(prismaMock.classschedule.findFirst).toHaveBeenCalledWith({
      where: {
        userId: 100,
        dayOfWeek: 1,
        semesterId: 42,
        startTime: { lt: "10:00" },
        endTime: { gt: "08:00" },
      },
    });
    expect(prismaMock.classschedule.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          userId: 100,
          semesterId: 42,
          courseName: "Pemrograman Web",
          dayOfWeek: 1,
          startTime: "08:00",
          endTime: "10:00",
          location: "Lab 1",
        },
      }),
    );
    expect(saveMentorScheduleChangeWithOutboxMock).not.toHaveBeenCalled();
  });

  it("menolak pembuatan jadwal mahasiswa ketika tidak ada semester aktif dan tidak memanggil prisma.classschedule.create", async () => {
    getActiveSemesterMock.mockResolvedValueOnce(null);

    await expect(
      createSchedule(
        100,
        {
          courseName: "Basis Data",
          dayOfWeek: 2,
          startTime: "09:00",
          endTime: "11:00",
          location: "Ruang B",
        },
        "STUDENT",
      ),
    ).rejects.toThrow(
      "Tidak ada semester aktif saat ini. Jadwal kuliah belum dapat dibuat.",
    );

    expect(prismaMock.classschedule.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.classschedule.create).not.toHaveBeenCalled();
  });

  it("menolak pembuatan jadwal mahasiswa jika bentrok dengan jadwal lain pada semester aktif", async () => {
    prismaMock.classschedule.findFirst.mockResolvedValueOnce({
      id: 99,
      userId: 100,
      semesterId: 42,
      dayOfWeek: 3,
      startTime: "08:30",
      endTime: "10:30",
    });

    await expect(
      createSchedule(
        100,
        {
          courseName: "Jaringan Komputer",
          dayOfWeek: 3,
          startTime: "09:00",
          endTime: "11:00",
          location: "Lab 2",
        },
        "STUDENT",
      ),
    ).rejects.toThrow("Jadwal kuliah bertabrakan dengan jadwal lain");

    expect(prismaMock.classschedule.create).not.toHaveBeenCalled();
  });

  it("createSchedule menolak dayOfWeek 0 (Minggu), 6 (Sabtu), dan nilai di luar 1..5", async () => {
    for (const invalidDay of [0, 6, -1, 7, 2.5]) {
      await expect(
        createSchedule(
          100,
          {
            courseName: "Pemrograman Web",
            dayOfWeek: invalidDay,
            startTime: "08:00",
            endTime: "10:00",
          },
          "STUDENT",
        ),
      ).rejects.toThrow(
        "Hari harus berupa angka 1 sampai 5 (Senin sampai Jumat)",
      );
    }

    expect(getActiveSemesterMock).not.toHaveBeenCalled();
    expect(prismaMock.classschedule.create).not.toHaveBeenCalled();
  });

  it("updateSchedule menolak dayOfWeek 0 (Minggu) dan 6 (Sabtu)", async () => {
    prismaMock.classschedule.findFirst.mockResolvedValue({
      id: 10,
      userId: 100,
      semesterId: 42,
      courseName: "Pemrograman Web",
      dayOfWeek: 1,
      startTime: "08:00",
      endTime: "10:00",
      location: "Lab 1",
    });

    for (const invalidDay of [0, 6]) {
      await expect(
        updateSchedule(
          10,
          100,
          {
            courseName: "Pemrograman Web",
            dayOfWeek: invalidDay,
            startTime: "08:00",
            endTime: "10:00",
          },
          "STUDENT",
        ),
      ).rejects.toThrow(
        "Hari harus berupa angka 1 sampai 5 (Senin sampai Jumat)",
      );
    }

    expect(prismaMock.classschedule.update).not.toHaveBeenCalled();
  });

  it("alur MENTOR tetap menggunakan saveMentorScheduleChangeWithOutbox() tanpa memanggil getActiveSemester atau prisma.classschedule.create", async () => {
    const mentorScheduleResult = {
      id: 77,
      userId: 200,
      semesterId: null,
      courseName: "Rapat Organisasi",
      dayOfWeek: 4,
      startTime: "13:00",
      endTime: "15:00",
      location: "Aula",
    };

    saveMentorScheduleChangeWithOutboxMock.mockResolvedValueOnce({
      outcome: "CREATED",
      scheduleChangeEventId: "SC:abc123",
      oldSchedule: null,
      newSchedule: mentorScheduleResult,
    });

    const result = await createSchedule(
      200,
      {
        courseName: "Rapat Organisasi",
        dayOfWeek: 4,
        startTime: "13:00",
        endTime: "15:00",
        location: "Aula",
      },
      "MENTOR",
      "mentor-idem-key-1",
    );

    expect(result).toEqual(mentorScheduleResult);
    expect(saveMentorScheduleChangeWithOutboxMock).toHaveBeenCalledWith({
      action: "CREATE",
      userId: 200,
      idempotencyKey: "mentor-idem-key-1",
      data: {
        courseName: "Rapat Organisasi",
        dayOfWeek: 4,
        startTime: "13:00",
        endTime: "15:00",
        location: "Aula",
      },
    });
    expect(getActiveSemesterMock).not.toHaveBeenCalled();
    expect(prismaMock.classschedule.create).not.toHaveBeenCalled();
  });

  describe("getMySchedules() — isolasi semester aktif", () => {
    it("GET mahasiswa hanya menampilkan jadwal semester aktif dan tidak mencampurkan jadwal semester lama", async () => {
      const activeSchedules = [
        {
          id: 201,
          courseName: "Kecerdasan Buatan",
          dayOfWeek: 1,
          startTime: "08:00",
          endTime: "10:00",
          location: "R-101",
          createdAt: new Date("2026-12-16T00:00:00.000Z"),
        },
      ];
      prismaMock.classschedule.findMany.mockResolvedValueOnce(activeSchedules);

      const result = await getMySchedules(100, "STUDENT");

      expect(result).toEqual(activeSchedules);
      expect(getActiveSemesterMock).toHaveBeenCalledTimes(1);
      expect(prismaMock.classschedule.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId: 100,
            semesterId: 42,
          },
        }),
      );
    });

    it("GET mahasiswa mengembalikan array kosong jika tidak ada semester aktif", async () => {
      getActiveSemesterMock.mockResolvedValueOnce(null);

      const result = await getMySchedules(100, "STUDENT");

      expect(result).toEqual([]);
      expect(prismaMock.classschedule.findMany).not.toHaveBeenCalled();
    });

    it("GET MENTOR tetap mengambil seluruh jadwal mentor tanpa filter semester aktif", async () => {
      const mentorSchedules = [
        {
          id: 301,
          courseName: "Kegiatan UKM",
          dayOfWeek: 2,
          startTime: "14:00",
          endTime: "16:00",
          location: "Gedung B",
          createdAt: new Date("2026-12-16T00:00:00.000Z"),
        },
      ];
      prismaMock.classschedule.findMany.mockResolvedValueOnce(mentorSchedules);

      const result = await getMySchedules(200, "MENTOR");

      expect(result).toEqual(mentorSchedules);
      expect(getActiveSemesterMock).not.toHaveBeenCalled();
      expect(prismaMock.classschedule.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId: 200,
          },
        }),
      );
    });
  });

  describe("updateSchedule() — isolasi semester aktif & alur MENTOR", () => {
    it("UPDATE mahasiswa berhasil mengubah jadwal pada semester aktif dan memeriksa bentrok per semester", async () => {
      prismaMock.classschedule.findFirst
        .mockResolvedValueOnce({
          id: 10,
          userId: 100,
          semesterId: 42,
          courseName: "Pemrograman Web",
          dayOfWeek: 1,
          startTime: "08:00",
          endTime: "10:00",
          location: "Lab 1",
        })
        .mockResolvedValueOnce(null); // Tidak ada bentrok di semester aktif

      prismaMock.classschedule.update.mockResolvedValueOnce({
        id: 10,
        courseName: "Pemrograman Web Lanjut",
        dayOfWeek: 1,
        startTime: "10:00",
        endTime: "12:00",
        location: "Lab 2",
        createdAt: new Date("2026-12-16T00:00:00.000Z"),
      });

      const updated = await updateSchedule(
        10,
        100,
        {
          courseName: "Pemrograman Web Lanjut",
          startTime: "10:00",
          endTime: "12:00",
          location: "Lab 2",
        },
        "STUDENT",
      );

      expect(updated?.courseName).toBe("Pemrograman Web Lanjut");
      expect(prismaMock.classschedule.findFirst).toHaveBeenNthCalledWith(2, {
        where: {
          userId: 100,
          dayOfWeek: 1,
          semesterId: 42,
          id: { not: 10 },
          startTime: { lt: "12:00" },
          endTime: { gt: "10:00" },
        },
      });
      expect(prismaMock.classschedule.update).toHaveBeenCalledTimes(1);
    });

    it("UPDATE mahasiswa ditolak untuk jadwal semester lama dan jadwal lama tetap tersimpan", async () => {
      prismaMock.classschedule.findFirst.mockResolvedValueOnce({
        id: 9,
        userId: 100,
        semesterId: 41, // Semester sebelumnya
        courseName: "Kalkulus",
        dayOfWeek: 2,
        startTime: "08:00",
        endTime: "10:00",
        location: "R-201",
      });

      await expect(
        updateSchedule(
          9,
          100,
          { courseName: "Kalkulus II" },
          "STUDENT",
        ),
      ).rejects.toThrow("Jadwal semester sebelumnya tidak dapat diubah");

      expect(prismaMock.classschedule.update).not.toHaveBeenCalled();
    });

    it("UPDATE mahasiswa ditolak jika tidak ada semester aktif", async () => {
      getActiveSemesterMock.mockResolvedValueOnce(null);

      await expect(
        updateSchedule(10, 100, { courseName: "Baru" }, "STUDENT"),
      ).rejects.toThrow(
        "Tidak ada semester aktif saat ini. Jadwal kuliah belum dapat diperbarui.",
      );

      expect(prismaMock.classschedule.findFirst).not.toHaveBeenCalled();
      expect(prismaMock.classschedule.update).not.toHaveBeenCalled();
    });

    it("UPDATE MENTOR tetap menggunakan saveMentorScheduleChangeWithOutbox()", async () => {
      const updatedMentorSchedule = {
        id: 77,
        userId: 200,
        semesterId: null,
        courseName: "Rapat Himpunan",
        dayOfWeek: 4,
        startTime: "14:00",
        endTime: "16:00",
        location: "Aula",
      };
      saveMentorScheduleChangeWithOutboxMock.mockResolvedValueOnce({
        outcome: "UPDATED",
        scheduleChangeEventId: "SC:upd123",
        oldSchedule: null,
        newSchedule: updatedMentorSchedule,
      });

      const result = await updateSchedule(
        77,
        200,
        { startTime: "14:00", endTime: "16:00" },
        "MENTOR",
        "mentor-upd-key-1",
      );

      expect(result).toEqual(updatedMentorSchedule);
      expect(saveMentorScheduleChangeWithOutboxMock).toHaveBeenCalledWith({
        action: "UPDATE",
        scheduleId: 77,
        userId: 200,
        idempotencyKey: "mentor-upd-key-1",
        data: { startTime: "14:00", endTime: "16:00" },
      });
      expect(getActiveSemesterMock).not.toHaveBeenCalled();
    });
  });

  describe("deleteSchedule() — isolasi semester aktif & alur MENTOR", () => {
    it("DELETE mahasiswa berhasil menghapus jadwal pada semester aktif", async () => {
      prismaMock.classschedule.findFirst.mockResolvedValueOnce({
        id: 10,
        userId: 100,
        semesterId: 42,
      });
      prismaMock.classschedule.delete.mockResolvedValueOnce({
        id: 10,
        courseName: "Pemrograman Web",
        dayOfWeek: 1,
        startTime: "08:00",
        endTime: "10:00",
        location: "Lab 1",
        createdAt: new Date("2026-12-16T00:00:00.000Z"),
      });

      const deleted = await deleteSchedule(10, 100, "STUDENT");

      expect(deleted?.id).toBe(10);
      expect(prismaMock.classschedule.delete).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 10 },
        }),
      );
    });

    it("DELETE mahasiswa ditolak untuk jadwal semester lama dan data historis tetap tersimpan", async () => {
      prismaMock.classschedule.findFirst.mockResolvedValueOnce({
        id: 9,
        userId: 100,
        semesterId: 41, // Semester sebelumnya
      });

      await expect(deleteSchedule(9, 100, "STUDENT")).rejects.toThrow(
        "Jadwal semester sebelumnya tidak dapat dihapus",
      );

      expect(prismaMock.classschedule.delete).not.toHaveBeenCalled();
    });

    it("DELETE mahasiswa ditolak jika tidak ada semester aktif", async () => {
      getActiveSemesterMock.mockResolvedValueOnce(null);

      await expect(deleteSchedule(10, 100, "STUDENT")).rejects.toThrow(
        "Tidak ada semester aktif saat ini. Jadwal kuliah belum dapat dihapus.",
      );

      expect(prismaMock.classschedule.findFirst).not.toHaveBeenCalled();
      expect(prismaMock.classschedule.delete).not.toHaveBeenCalled();
    });

    it("DELETE MENTOR tetap menggunakan saveMentorScheduleChangeWithOutbox()", async () => {
      const deletedMentorSchedule = {
        id: 77,
        userId: 200,
        semesterId: null,
        courseName: "Rapat Himpunan",
        dayOfWeek: 4,
        startTime: "14:00",
        endTime: "16:00",
        location: "Aula",
      };
      saveMentorScheduleChangeWithOutboxMock.mockResolvedValueOnce({
        outcome: "DELETED",
        scheduleChangeEventId: "SC:del123",
        oldSchedule: deletedMentorSchedule,
        newSchedule: null,
      });

      const result = await deleteSchedule(
        77,
        200,
        "MENTOR",
        "mentor-del-key-1",
      );

      expect(result).toEqual(deletedMentorSchedule);
      expect(saveMentorScheduleChangeWithOutboxMock).toHaveBeenCalledWith({
        action: "DELETE",
        scheduleId: 77,
        userId: 200,
        idempotencyKey: "mentor-del-key-1",
      });
      expect(getActiveSemesterMock).not.toHaveBeenCalled();
    });
  });
});
