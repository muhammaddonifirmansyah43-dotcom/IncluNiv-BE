import { Request, Response } from "express";
import { prisma } from "../../config/prisma";

import {
  createPermission,
  getAllPermissions,
} from "./permissions.service";

// Mengajukan izin sebagai pendamping
export async function createPermissionController(
  req: Request,
  res: Response
) {
  try {
    if (!req.user || req.user.role !== "MENTOR") {
      return res.status(403).json({
        success: false,
        message: "Hanya pendamping yang dapat mengajukan izin",
      });
    }

    const { reason, assignmentId } = req.body;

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

    const mentor = await prisma.mentor.findUnique({
      where: { userId: req.user.userId },
    });

    if (!mentor) {
      return res.status(404).json({
        success: false,
        message: "Data pendamping tidak ditemukan",
      });
    }

    const permission = await createPermission(
      mentor.id,
      reason,
      Number(assignmentId)
    );

    // Jangan tampilkan status Permission kepada Pendamping.
    return res.status(201).json({
      success: true,
      message: "Pengajuan izin berhasil dikirim",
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
    const message =
      error instanceof Error ? error.message : "Terjadi kesalahan";

    const isConflict =
      (typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002") ||
      message === "Pengajuan izin untuk penugasan ini masih diproses";

    const statusCode = isConflict
      ? 409
      : message === "Pendamping tidak ditemukan" ||
          message ===
            "Penugasan tidak ditemukan atau bukan milik pendamping tersebut"
        ? 404
        : 400;

    return res.status(statusCode).json({
      success: false,
      message,
    });
  }
}


// Admin memantau seluruh riwayat pengajuan izin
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
    const message =
      error instanceof Error ? error.message : "Terjadi kesalahan";

    return res.status(500).json({
      success: false,
      message,
    });
  }
}
