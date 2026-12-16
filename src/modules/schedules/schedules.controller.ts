import type { Request, Response } from "express";

import { ScheduleChangePersistenceError } from "./schedules.persistence";
import {
  createSchedule,
  getMySchedules,
  updateSchedule,
  deleteSchedule,
} from "./schedules.service";

const KNOWN_STUDENT_BAD_REQUEST_PREFIXES = [
  "Nama mata kuliah wajib diisi",
  "Hari harus berupa angka 1 sampai 5 (Senin sampai Jumat)",
  "Format waktu harus HH:mm",
  "Jam selesai harus setelah jam mulai",
  "Lokasi harus berupa teks",
  "Tidak ada semester aktif saat ini",
  "Jadwal semester sebelumnya tidak dapat",
] as const;

export function mapScheduleMutationError(error: unknown): {
  status: number;
  message: string;
} {
  if (error instanceof ScheduleChangePersistenceError) {
    switch (error.code) {
      case "INVALID_INPUT":
        return { status: 400, message: error.message };
      case "MENTOR_NOT_FOUND":
      case "SCHEDULE_NOT_FOUND":
        return { status: 404, message: error.message };
      case "SCHEDULE_CONFLICT":
      case "IDEMPOTENCY_KEY_CONFLICT":
        return { status: 409, message: error.message };
    }
  }

  if (error instanceof Error) {
    const message = error.message;

    if (message.includes("bertabrakan")) {
      return { status: 409, message };
    }

    if (message.includes("tidak ditemukan")) {
      return { status: 404, message };
    }

    if (
      KNOWN_STUDENT_BAD_REQUEST_PREFIXES.some((prefix) =>
        message.startsWith(prefix)
      )
    ) {
      return { status: 400, message };
    }
  }

  console.error("[Schedule Controller] Error tidak terduga:", error);

  return {
    status: 500,
    message: "Terjadi kesalahan pada server",
  };
}

function getScheduleId(value: string | string[]): number | null {
  if (Array.isArray(value) || !/^[1-9]\d*$/.test(value)) {
    return null;
  }

  const id = Number(value);

  if (!Number.isSafeInteger(id)) {
    return null;
  }

  return id;
}

export async function createScheduleController(
  req: Request,
  res: Response
) {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Autentikasi diperlukan",
      });
    }

    const { courseName, dayOfWeek, startTime, endTime, location } = req.body;

    if (
      typeof courseName !== "string" ||
      typeof dayOfWeek !== "number" ||
      typeof startTime !== "string" ||
      typeof endTime !== "string" ||
      (location !== undefined &&
        location !== null &&
        typeof location !== "string")
    ) {
      return res.status(400).json({
        success: false,
        message: "Data jadwal tidak lengkap atau formatnya tidak valid",
      });
    }

    const schedule = await createSchedule(
      req.user.userId,
      { courseName, dayOfWeek, startTime, endTime, location },
      req.user.role,
      req.get("Idempotency-Key") ?? undefined
    );

    return res.status(201).json({
      success: true,
      message: "Jadwal kuliah berhasil ditambahkan",
      data: schedule,
    });
  } catch (error) {
    const { status, message } = mapScheduleMutationError(error);

    return res.status(status).json({
      success: false,
      message,
    });
  }
}

export async function getMySchedulesController(
  req: Request,
  res: Response
) {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Autentikasi diperlukan",
      });
    }

    const schedules = await getMySchedules(
      req.user.userId,
      req.user.role
    );

    return res.status(200).json({
      success: true,
      message: "Jadwal kuliah berhasil diambil",
      data: schedules,
    });
  } catch (error) {
    console.error("Get my schedules error:", error);

    return res.status(500).json({
      success: false,
      message: "Gagal mengambil jadwal kuliah",
    });
  }
}

export async function updateScheduleController(
  req: Request,
  res: Response
) {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Autentikasi diperlukan",
      });
    }

    const scheduleId = getScheduleId(req.params.id);

    if (scheduleId === null) {
      return res.status(400).json({
        success: false,
        message: "ID jadwal tidak valid",
      });
    }

    const { courseName, dayOfWeek, startTime, endTime, location } = req.body;

    if (
      (courseName !== undefined && typeof courseName !== "string") ||
      (dayOfWeek !== undefined && typeof dayOfWeek !== "number") ||
      (startTime !== undefined && typeof startTime !== "string") ||
      (endTime !== undefined && typeof endTime !== "string") ||
      (location !== undefined &&
        location !== null &&
        typeof location !== "string")
    ) {
      return res.status(400).json({
        success: false,
        message: "Format data jadwal tidak valid",
      });
    }

    const schedule = await updateSchedule(
      scheduleId,
      req.user.userId,
      { courseName, dayOfWeek, startTime, endTime, location },
      req.user.role,
      req.get("Idempotency-Key") ?? undefined
    );

    return res.status(200).json({
      success: true,
      message: "Jadwal kuliah berhasil diperbarui",
      data: schedule,
    });
  } catch (error) {
    const { status, message } = mapScheduleMutationError(error);

    return res.status(status).json({
      success: false,
      message,
    });
  }
}

export async function deleteScheduleController(
  req: Request,
  res: Response
) {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Autentikasi diperlukan",
      });
    }

    const scheduleId = getScheduleId(req.params.id);

    if (scheduleId === null) {
      return res.status(400).json({
        success: false,
        message: "ID jadwal tidak valid",
      });
    }

    await deleteSchedule(scheduleId, req.user.userId, req.user.role, req.get("Idempotency-Key") ?? undefined);

    return res.status(200).json({
      success: true,
      message: "Jadwal kuliah berhasil dihapus",
    });
  } catch (error) {
    const { status, message } = mapScheduleMutationError(error);

    return res.status(status).json({
      success: false,
      message,
    });
  }
}