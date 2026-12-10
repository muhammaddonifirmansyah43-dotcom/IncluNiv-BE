
import { Request, Response } from "express";
import {
  getAssignmentsForMonitoring,
  getMyAssignments,
  getAssignmentDetailForMentor,
  acceptAssignment,
  getStudentAssignmentHistory,
} from "./assignments.service";

// Mengambil penugasan milik mahasiswa atau pendamping yang login
export async function getMyAssignmentsController(
  req: Request,
  res: Response
) {
  try {
    const userId = req.user?.userId;
    const role = req.user?.role;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Autentikasi diperlukan",
      });
    }

    if (role !== "STUDENT" && role !== "MENTOR") {
      return res.status(403).json({
        success: false,
        message: "Anda tidak memiliki izin untuk mengakses penugasan ini",
      });
    }

    const assignments = await getMyAssignments(userId, role);

    return res.status(200).json({
      success: true,
      message: "Data penugasan berhasil diambil",
      data: assignments,
    });
  } catch (error) {
    console.error("Gagal mengambil penugasan pengguna:", error);

    if (
      error instanceof Error &&
      error.message === "Data mahasiswa atau pendamping tidak ditemukan"
    ) {
      return res.status(404).json({
        success: false,
        message: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Terjadi kesalahan saat mengambil data penugasan",
    });
  }
}

// Mengambil detail penugasan milik pendamping yang login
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

    console.error("Gagal mengambil detail penugasan:", error);

    if (message === "Data pendamping tidak ditemukan") {
      return res.status(404).json({
        success: false,
        message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Terjadi kesalahan saat mengambil detail penugasan",
    });
  }
}

// Mengambil seluruh penugasan untuk monitoring admin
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
    console.error("Gagal mengambil monitoring penugasan:", error);

    return res.status(500).json({
      success: false,
      message: "Terjadi kesalahan saat mengambil data monitoring penugasan",
    });
  }
}

// Mentor menerima penugasan miliknya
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

    console.error("Gagal menerima penugasan:", error);

    if (
      message === "Data pendamping tidak ditemukan" ||
      message === "Penugasan tidak ditemukan atau bukan milik Anda"
    ) {
      return res.status(404).json({
        success: false,
        message,
      });
    }

    if (
      message === "Penugasan tidak dapat diterima karena sudah diproses" ||
      message === "Penugasan sudah diproses oleh permintaan lain" ||
      message === "Batas waktu persetujuan pendampingan telah berakhir"
    ) {
      return res.status(409).json({
        success: false,
        message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Terjadi kesalahan saat menerima penugasan",
    });
  }
}

// Mengambil riwayat pendampingan mahasiswa berdasarkan ID mahasiswa
export async function getStudentAssignmentHistoryController(
  req: Request,
  res: Response
) {
  try {
    const studentId = Number(req.params.studentId);

    if (!Number.isInteger(studentId) || studentId <= 0) {
      return res.status(400).json({
        success: false,
        message: "ID mahasiswa tidak valid",
      });
    }

    const assignments = await getStudentAssignmentHistory(studentId);

    return res.status(200).json({
      success: true,
      message: "Riwayat pendampingan berhasil diambil",
      data: assignments,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Terjadi kesalahan";

    console.error("Gagal mengambil riwayat pendampingan:", error);

    if (message === "Mahasiswa tidak ditemukan") {
      return res.status(404).json({
        success: false,
        message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Terjadi kesalahan saat mengambil riwayat pendampingan",
    });
  }
}
