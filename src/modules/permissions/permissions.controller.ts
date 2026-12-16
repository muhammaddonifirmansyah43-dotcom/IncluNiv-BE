
import { Request, Response } from "express";
import { prisma } from "../../config/prisma";

import {
  createPermission,
  getAllPermissions,
} from "./permissions.service";

// ======================================================
// CREATE PERMISSION
// Mengajukan izin sebagai pendamping
// ======================================================

export async function createPermissionController(
  req: Request,
  res: Response
) {
  try {
    // Validasi role pengguna.
    if (!req.user || req.user.role !== "MENTOR") {
      return res.status(403).json({
        success: false,
        message: "Hanya pendamping yang dapat mengajukan izin",
      });
    }

    const { reason, assignmentId } = req.body;

    // Validasi alasan izin.
    if (typeof reason !== "string" || !reason.trim()) {
      return res.status(400).json({
        success: false,
        message: "Alasan izin wajib diisi",
      });
    }

    if (reason.trim().length > 2000) {
      return res.status(400).json({
        success: false,
        message: "Alasan izin maksimal 2000 karakter",
      });
    }

    // Validasi Assignment ID.
    if (
      (typeof assignmentId !== "number" &&
        typeof assignmentId !== "string") ||
      String(assignmentId).trim() === "" ||
      !/^\d+$/.test(String(assignmentId).trim()) ||
      !Number.isSafeInteger(Number(assignmentId)) ||
      Number(assignmentId) <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "ID penugasan wajib diisi dan harus valid",
      });
    }

    // Validasi Idempotency-Key.
    const idempotencyKey = req.get("Idempotency-Key");

    if (
      typeof idempotencyKey !== "string" ||
      !/^[A-Za-z0-9._-]{1,64}$/.test(idempotencyKey)
    ) {
      return res.status(400).json({
        success: false,
        message: "Idempotency-Key wajib diisi dan harus valid",
      });
    }

    // Ambil data pendamping berdasarkan akun yang login.
    const mentor = await prisma.mentor.findUnique({
      where: {
        userId: req.user.userId,
      },
      select: {
        id: true,
      },
    });

    if (!mentor) {
      return res.status(404).json({
        success: false,
        message: "Data pendamping tidak ditemukan",
      });
    }

    // Buat Permission, ReplacementProcess, dan OutboxEvent
    // melalui satu transaksi di Persistence.
    const permission = await createPermission(
      mentor.id,
      reason,
      Number(assignmentId),
      idempotencyKey
    );

    // Pengajuan baru: HTTP 201.
    // Request yang digunakan ulang: HTTP 200.
    return res
      .status(permission.reused ? 200 : 201)
      .json({
        success: true,
        message: permission.reused
          ? "Pengajuan izin sebelumnya berhasil ditemukan"
          : "Pengajuan izin berhasil dikirim",
        data: {
          id: permission.id,
          assignmentId: permission.assignmentId,
          reason: permission.reason,
          startAt: permission.startAt,
          endAt: permission.endAt,
          createdAt: permission.createdAt,
        },
      });
  } catch (error) {
    // Ambil error code dari Permission Persistence
    // atau Prisma.
    const errorCode =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      typeof error.code === "string"
        ? error.code
        : undefined;

    const message =
      error instanceof Error
        ? error.message
        : "Terjadi kesalahan pada server";

    let statusCode = 500;
    let responseMessage = "Terjadi kesalahan pada server";

    switch (errorCode) {
      // Input tidak valid.
      case "INVALID_PERMISSION_INPUT":
        statusCode = 400;
        responseMessage = message;
        break;

      // Data tidak ditemukan.
      case "MENTOR_NOT_FOUND":
      case "ASSIGNMENT_NOT_FOUND":
        statusCode = 404;
        responseMessage = message;
        break;

      // Konflik pengajuan atau idempotency.
      case "DUPLICATE_PERMISSION_PENDING":
      case "IDEMPOTENCY_KEY_CONFLICT":
      case "SERIALIZATION_CONFLICT":
      case "P2002":
        statusCode = 409;
        responseMessage = message;
        break;

      // Ketidakkonsistenan data internal.
      case "IDEMPOTENCY_RECORD_INCOMPLETE":
        statusCode = 500;
        responseMessage =
          "Data pengajuan izin tidak konsisten";
        break;

      // Error lain dianggap sebagai kesalahan server.
      default:
        console.error(
          "[Permission Controller] Gagal membuat pengajuan izin:",
          error
        );
        break;
    }

    return res.status(statusCode).json({
      success: false,
      message: responseMessage,
    });
  }
}

// ======================================================
// GET ALL PERMISSIONS
// Admin memantau seluruh riwayat pengajuan izin
// ======================================================

export async function getPendingPermissionsController(
  req: Request,
  res: Response
) {
  try {
    if (!req.user || req.user.role !== "ADMIN") {
      return res.status(403).json({
        success: false,
        message: "Hanya admin yang dapat memantau pengajuan izin",
      });
    }

    const permissions = await getAllPermissions();

    return res.status(200).json({
      success: true,
      message: "Daftar pengajuan izin berhasil diambil",
      data: permissions,
    });
  } catch (error) {
    console.error(
      "[Permission Controller] Gagal mengambil daftar izin:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Terjadi kesalahan pada server",
    });
  }
}
