
import { Request, Response } from "express";
import { getAuthUser } from "../../middleware/authGuard";
import { sendSuccess } from "../../utils/response";
import { AppError } from "../../utils/appError";
import { parsePagination } from "../../utils/pagination";

import {
  getMentorProfileByUserId,
  listMentors,
  getMentorDetailById,
  getMentorSchedulesById,
  updateMentorProfile,
} from "./mentors.service";

import { mentorProfileUpdateSchema } from "./mentors.validation";

export async function getMyMentorProfile(req: Request, res: Response) {
  const authUser = getAuthUser(req);
  const profile = await getMentorProfileByUserId(authUser.id);
  return sendSuccess(res, profile, "Profil pendamping berhasil diambil");
}

export async function updateMyMentorProfile(
  req: Request,
  res: Response
) {
  const authUser = getAuthUser(req);

  const validation = mentorProfileUpdateSchema.safeParse(req.body);

  if (!validation.success) {
    throw new AppError(400, "Data profil tidak valid");
  }

  const photoUrl = req.file
    ? `/uploads/profiles/${req.file.filename}`
    : undefined;

  const profile = await updateMentorProfile(
    authUser.id,
    {
      ...validation.data,
      photoUrl,
    }
  );

  return sendSuccess(
    res,
    profile,
    "Profil pendamping berhasil diperbarui"
  );
}

export async function adminListMentors(req: Request, res: Response) {
  const result = await listMentors(parsePagination(req.query));
  return sendSuccess(res, result, "Daftar pendamping berhasil diambil");
}

export async function adminGetMentor(req: Request, res: Response) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    throw new AppError(400, "id tidak valid");
  }
  const mentor = await getMentorDetailById(id);
  return sendSuccess(res, mentor, "Detail pendamping berhasil diambil");
}


// Mengambil jadwal kuliah pendamping untuk Admin
export async function adminGetMentorSchedules(
  req: Request,
  res: Response
) {
  const mentorId = Number(req.params.id);

  if (!Number.isInteger(mentorId) || mentorId < 1) {
    throw new AppError(400, "id tidak valid");
  }

  const schedules = await getMentorSchedulesById(mentorId);

  return sendSuccess(
    res,
    schedules,
    "Jadwal kuliah pendamping berhasil diambil"
  );
}
