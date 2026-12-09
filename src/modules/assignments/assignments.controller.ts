
import { Request, Response } from "express";
import {
  getAssignmentsForMonitoring,
  getAssignmentsForMentor,
  getAssignmentDetailForMentor,
  acceptAssignment,
} from "./assignments.service";

export async function getAssignmentsForMonitoringController(
  req: Request,
  res: Response
) {
  try {
    const assignments = await getAssignmentsForMonitoring();

    return res.status(200).json({
      success: true,
      message: "Data monitoring penugasan berhasil diambil",
      data: assignments,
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

// Mengambil daftar penugasan milik Mentor yang sedang login
export async function getMyAssignmentsController(
  req: Request,
  res: Response
) {
  try {
    const userId = req.user?.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Autentikasi diperlukan",
      });
    }

    const assignments = await getAssignmentsForMentor(userId);

    return res.status(200).json({
      success: true,
      message: "Daftar penugasan berhasil diambil",
      data: assignments,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Terjadi kesalahan";

    const statusCode =
      message === "Data pendamping tidak ditemukan" ? 404 : 500;

    return res.status(statusCode).json({
      success: false,
      message,
    });
  }
}

// Mengambil detail penugasan milik Mentor yang sedang login
export async function getMyAssignmentDetailController(
  req: Request,
  res: Response
) {
  try {
    const assignmentId = Number(req.params.id);
    const userId = req.user?.userId;

    if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
      return res.status(400).json({
        success: false,
        message: "ID penugasan tidak valid",
      });
    }

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Autentikasi diperlukan",
      });
    }

    const assignment = await getAssignmentDetailForMentor(
      assignmentId,
      userId
    );

    if (!assignment) {
      return res.status(404).json({
        success: false,
        message: "Penugasan tidak ditemukan atau bukan milik Anda",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Detail penugasan berhasil diambil",
      data: assignment,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Terjadi kesalahan";

    const statusCode =
      message === "Data pendamping tidak ditemukan" ? 404 : 500;

    return res.status(statusCode).json({
      success: false,
      message,
    });
  }
}

export async function acceptAssignmentController(
  req: Request,
  res: Response
) {
  try {
    const assignmentId = Number(req.params.id);
    const userId = req.user?.userId;

    if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
      return res.status(400).json({
        success: false,
        message: "ID penugasan tidak valid",
      });
    }

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Autentikasi diperlukan",
      });
    }

    const assignment = await acceptAssignment(assignmentId, userId);

    return res.status(200).json({
      success: true,
      message: "Penugasan berhasil diterima",
      data: assignment,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Terjadi kesalahan";

    const statusCode =
      message === "Data pendamping tidak ditemukan" ||
      message === "Penugasan tidak ditemukan atau bukan milik Anda"
        ? 404
        : message === "Penugasan tidak dapat diterima karena sudah diproses" ||
            message === "Penugasan sudah diproses oleh permintaan lain" ||
            message === "Batas waktu persetujuan pendampingan telah berakhir"
          ? 409
          : 500;

    return res.status(statusCode).json({
      success: false,
      message,
    });
  }
}
