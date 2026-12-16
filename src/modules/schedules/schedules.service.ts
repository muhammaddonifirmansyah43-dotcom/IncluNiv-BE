
import { prisma } from "../../config/prisma";
import type { UserRole } from "../../middleware/auth.middleware";
import {
  getActiveSemester,
  saveMentorScheduleChangeWithOutbox,
} from "./schedules.persistence";

export interface CreateScheduleInput {
  courseName: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  location?: string | null;
}

type ScheduleInput = CreateScheduleInput;

const scheduleSelect = {
  id: true,
  courseName: true,
  dayOfWeek: true,
  startTime: true,
  endTime: true,
  location: true,
  createdAt: true,
} as const;

// ==========================================
// VALIDASI JADWAL KULIAH
// ==========================================

function validateSchedule(data: ScheduleInput) {
  if (!data.courseName || !data.courseName.trim()) {
    throw new Error("Nama mata kuliah wajib diisi");
  }

  if (
    !Number.isInteger(data.dayOfWeek) ||
    data.dayOfWeek < 1 ||
    data.dayOfWeek > 5
  ) {
    throw new Error(
      "Hari harus berupa angka 1 sampai 5 (Senin sampai Jumat)"
    );
  }

  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

  if (
    !timePattern.test(data.startTime) ||
    !timePattern.test(data.endTime)
  ) {
    throw new Error("Format waktu harus HH:mm");
  }

  if (data.startTime >= data.endTime) {
    throw new Error("Jam selesai harus setelah jam mulai");
  }

  if (
    data.location !== undefined &&
    data.location !== null &&
    typeof data.location !== "string"
  ) {
    throw new Error("Lokasi harus berupa teks");
  }
}

// ==========================================
// CEK BENTROK JADWAL
// ==========================================

async function checkScheduleConflict(
  userId: number,
  data: ScheduleInput,
  excludeId?: number,
  semesterId?: number | null
) {
  const conflict = await prisma.classschedule.findFirst({
    where: {
      userId,
      dayOfWeek: data.dayOfWeek,

      ...(semesterId !== undefined && semesterId !== null
        ? { semesterId }
        : {}),

      ...(excludeId !== undefined
        ? { id: { not: excludeId } }
        : {}),

      startTime: {
        lt: data.endTime,
      },

      endTime: {
        gt: data.startTime,
      },
    },
  });

  if (conflict) {
    throw new Error(
      "Jadwal kuliah bertabrakan dengan jadwal lain"
    );
  }
}

// ==========================================
// TAMBAH JADWAL KULIAH
// ==========================================

export async function createSchedule(
  userId: number,
  data: ScheduleInput,
  role?: UserRole,
  idempotencyKey?: string
) {
  if (role === "MENTOR") {
    const result = await saveMentorScheduleChangeWithOutbox({
      action: "CREATE",
      userId,
      idempotencyKey: idempotencyKey ?? "",
      data,
    });

    return result.newSchedule;
  }

  validateSchedule(data);

  const activeSemester = await getActiveSemester();

  if (!activeSemester) {
    throw new Error(
      "Tidak ada semester aktif saat ini. Jadwal kuliah belum dapat dibuat."
    );
  }

  await checkScheduleConflict(userId, data, undefined, activeSemester.id);

  return prisma.classschedule.create({
    data: {
      userId,
      semesterId: activeSemester.id,
      courseName: data.courseName.trim(),
      dayOfWeek: data.dayOfWeek,
      startTime: data.startTime,
      endTime: data.endTime,
      location: data.location?.trim() || null,
    },
    select: scheduleSelect,
  });
}

// ==========================================
// AMBIL JADWAL MILIK PENGGUNA
// ==========================================

export async function getMySchedules(
  userId: number,
  role?: UserRole
) {
  if (role === "MENTOR") {
    return prisma.classschedule.findMany({
      where: {
        userId,
      },
      orderBy: [
        { dayOfWeek: "asc" },
        { startTime: "asc" },
      ],
      select: scheduleSelect,
    });
  }

  const activeSemester = await getActiveSemester();

  if (!activeSemester) {
    return [];
  }

  return prisma.classschedule.findMany({
    where: {
      userId,
      semesterId: activeSemester.id,
    },
    orderBy: [
      { dayOfWeek: "asc" },
      { startTime: "asc" },
    ],
    select: scheduleSelect,
  });
}

// ==========================================
// EDIT JADWAL KULIAH
// ==========================================

export async function updateSchedule(
  scheduleId: number,
  userId: number,
  data: Partial<ScheduleInput>,
  role?: UserRole,
  idempotencyKey?: string
) {
  if (role === "MENTOR") {
    const result = await saveMentorScheduleChangeWithOutbox({
      action: "UPDATE",
      scheduleId,
      userId,
      idempotencyKey: idempotencyKey ?? "",
      data,
    });

    return result.newSchedule;
  }

  const activeSemester = await getActiveSemester();

  if (!activeSemester) {
    throw new Error(
      "Tidak ada semester aktif saat ini. Jadwal kuliah belum dapat diperbarui."
    );
  }

  // Pastikan jadwal ada dan milik pengguna.
  const existingSchedule =
    await prisma.classschedule.findFirst({
      where: {
        id: scheduleId,
        userId,
      },
    });

  if (!existingSchedule) {
    throw new Error(
      "Jadwal tidak ditemukan atau bukan milik Anda"
    );
  }

  if (existingSchedule.semesterId !== activeSemester.id) {
    throw new Error(
      "Jadwal semester sebelumnya tidak dapat diubah"
    );
  }

  // Gabungkan data lama dengan perubahan baru.
  const updatedData: ScheduleInput = {
    courseName:
      data.courseName ?? existingSchedule.courseName,

    dayOfWeek:
      data.dayOfWeek ?? existingSchedule.dayOfWeek,

    startTime:
      data.startTime ?? existingSchedule.startTime,

    endTime:
      data.endTime ?? existingSchedule.endTime,

    location:
      data.location !== undefined
        ? data.location
        : existingSchedule.location,
  };

  // Validasi hasil perubahan.
  validateSchedule(updatedData);

  // Periksa bentrok dengan jadwal lain pada semester aktif,
  // kecuali jadwal yang sedang diedit.
  await checkScheduleConflict(
    userId,
    updatedData,
    scheduleId,
    activeSemester.id
  );

  return prisma.classschedule.update({
    where: {
      id: scheduleId,
    },
    data: {
      courseName: updatedData.courseName.trim(),
      dayOfWeek: updatedData.dayOfWeek,
      startTime: updatedData.startTime,
      endTime: updatedData.endTime,
      location: updatedData.location?.trim() || null,
    },
    select: scheduleSelect,
  });
}

// ==========================================
// HAPUS JADWAL KULIAH
// ==========================================

export async function deleteSchedule(
  scheduleId: number,
  userId: number,
  role?: UserRole,
  idempotencyKey?: string
) {
  if (role === "MENTOR") {
    const result = await saveMentorScheduleChangeWithOutbox({
      action: "DELETE",
      scheduleId,
      userId,
      idempotencyKey: idempotencyKey ?? "",
    });

    return result.oldSchedule;
  }

  const activeSemester = await getActiveSemester();

  if (!activeSemester) {
    throw new Error(
      "Tidak ada semester aktif saat ini. Jadwal kuliah belum dapat dihapus."
    );
  }

  // Pastikan jadwal ada dan milik pengguna.
  const existingSchedule =
    await prisma.classschedule.findFirst({
      where: {
        id: scheduleId,
        userId,
      },
    });

  if (!existingSchedule) {
    throw new Error(
      "Jadwal tidak ditemukan atau bukan milik Anda"
    );
  }

  if (existingSchedule.semesterId !== activeSemester.id) {
    throw new Error(
      "Jadwal semester sebelumnya tidak dapat dihapus"
    );
  }

  return prisma.classschedule.delete({
    where: {
      id: scheduleId,
    },
    select: scheduleSelect,
  });
}
