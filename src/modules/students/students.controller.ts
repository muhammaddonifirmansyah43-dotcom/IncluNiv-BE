
import { Request, Response } from "express";
import { getAuthUser } from "../../middleware/authGuard";
import { sendSuccess } from "../../utils/response";
import { AppError } from "../../utils/appError";
import { parsePagination } from "../../utils/pagination";

import {
  getStudentProfileByUserId,
  listStudents,
  getStudentDetailById,
  getStudentSchedulesById,
  deleteAdminUser,
} from "./students.service";

export async function getMyProfile(req: Request, res: Response) {
  const authUser = getAuthUser(req);
  const profile = await getStudentProfileByUserId(authUser.id);

  return sendSuccess(
    res,
    profile,
    "Profil mahasiswa berhasil diambil"
  );
}

export async function adminListStudents(req: Request, res: Response) {
  const result = await listStudents(parsePagination(req.query));

  return sendSuccess(
    res,
    result,
    "Daftar mahasiswa berhasil diambil"
  );
}

export async function adminGetStudent(req: Request, res: Response) {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id < 1) {
    throw new AppError(400, "id tidak valid");
  }

  const student = await getStudentDetailById(id);

  return sendSuccess(
    res,
    student,
    "Detail mahasiswa berhasil diambil"
  );
}

export async function adminGetStudentSchedules(
  req: Request,
  res: Response
) {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id < 1) {
    throw new AppError(400, "id tidak valid");
  }

  const schedules = await getStudentSchedulesById(id);

  return sendSuccess(
    res,
    schedules,
    "Jadwal kuliah mahasiswa berhasil diambil"
  );
}

// Penghapusan akun mahasiswa dan pendamping
// berdasarkan userId.
export async function adminDeleteUser(
  req: Request,
  res: Response
) {
  const userId = Number(req.params.userId);

  if (!Number.isInteger(userId) || userId < 1) {
    throw new AppError(400, "userId tidak valid");
  }

  const result = await deleteAdminUser(userId);

  return sendSuccess(
    res,
    result,
    "Pengguna berhasil dihapus permanen"
  );
}
