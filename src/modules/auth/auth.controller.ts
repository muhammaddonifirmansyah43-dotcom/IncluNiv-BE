
import { Request, Response } from "express";
import fs from "fs/promises";
import path from "path";

import {
  login,
  registerMentor,
  registerStudent,
  requestPasswordReset,
  resetPassword,
} from "./auth.service";

import {
  loginSchema,
  mentorRegisterSchema,
  studentRegisterSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from "./auth.validation";

import { getAuthUser } from "../../middleware/authGuard";
import { sendSuccess } from "../../utils/response";

async function deleteUploadedPhoto(filename?: string) {
  if (!filename) return;

  const filePath = path.join(
    process.cwd(),
    "uploads",
    "profiles",
    filename
  );

  try {
    await fs.unlink(filePath);
  } catch (error) {
    console.error("Gagal menghapus foto:", error);
  }
}

export async function registerStudentController(
  req: Request,
  res: Response
) {
  try {
    const validation = studentRegisterSchema.safeParse(req.body);

    if (!validation.success) {
      await deleteUploadedPhoto(req.file?.filename);

      return res.status(400).json({
        success: false,
        message: "Data registrasi tidak valid",
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const photoUrl = req.file
      ? `/uploads/profiles/${req.file.filename}`
      : undefined;

    const result = await registerStudent({
      ...validation.data,
      photoUrl,
    });

    return res.status(201).json({
      success: true,
      message: "Registrasi mahasiswa berhasil",
      data: result,
    });
  } catch (error) {
    await deleteUploadedPhoto(req.file?.filename);

    const message =
      error instanceof Error ? error.message : "Terjadi kesalahan";

    return res.status(400).json({
      success: false,
      message,
    });
  }
}

export async function registerMentorController(
  req: Request,
  res: Response
) {
  try {
    const { password, confirmPassword, ...safeBody } = req.body ?? {};

    console.log("DATA REGISTER MENTOR:", {
      ...safeBody,
      password: password ? "[TERISI]" : "[KOSONG]",
      confirmPassword: confirmPassword ? "[TERISI]" : "[KOSONG]",
    });

    const validation = mentorRegisterSchema.safeParse(req.body);

    if (!validation.success) {
      console.log(
        "VALIDATION ERROR MENTOR:",
        validation.error.flatten().fieldErrors
      );

      return res.status(400).json({
        success: false,
        message: "Data registrasi tidak valid",
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const result = await registerMentor(validation.data);

    return res.status(201).json({
      success: true,
      message: "Registrasi pendamping berhasil",
      data: result,
    });
  
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Terjadi kesalahan";

    if (message === "Email atau kata sandi salah") {
      return res.status(401).json({
        success: false,
        message,
      });
    }

    console.error(
      "Login gagal karena masalah server:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Gangguan pada server autentikasi. Coba lagi nanti.",
    });
  }

}

export async function loginController(req: Request, res: Response) {
  try {
    const validation = loginSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Data login tidak valid",
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const result = await login(validation.data);

    return res.status(200).json({
      success: true,
      message: "Login berhasil",
      data: result,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Terjadi kesalahan";

    return res.status(401).json({
      success: false,
      message,
    });
  }
}

// Memproses permintaan lupa kata sandi.
export async function forgotPasswordController(
  req: Request,
  res: Response
) {
  const validation = forgotPasswordSchema.safeParse(
    req.body
  );

  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message: "Email tidak valid",
      errors: validation.error.flatten().fieldErrors,
    });
  }

  try {
    const result = await requestPasswordReset(
      validation.data.email,
      validation.data.client
    );

    return res.status(200).json({
      success: true,
      message: result.message,
    });
  } catch (error) {
    console.error(
      "Gagal memproses permintaan reset kata sandi:",
      error
    );

    return res.status(503).json({
      success: false,
      message:
        "Permintaan reset kata sandi belum dapat diproses. Silakan coba lagi nanti.",
    });
  }
}

// Memproses pengaturan ulang kata sandi.
export async function resetPasswordController(
  req: Request,
  res: Response
) {
  const validation = resetPasswordSchema.safeParse(req.body);

  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message: "Data reset kata sandi tidak valid",
      errors: validation.error.flatten().fieldErrors,
    });
  }

  try {
    const result = await resetPassword(
      validation.data.token,
      validation.data.newPassword
    );

    return res.status(200).json({
      success: true,
      message: result.message,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Terjadi kesalahan";

    if (
      message === "Token reset tidak valid atau sudah kedaluwarsa"
    ) {
      return res.status(400).json({
        success: false,
        message,
      });
    }

    console.error("Gagal memperbarui kata sandi:", error);

    return res.status(500).json({
      success: false,
      message: "Gagal memperbarui kata sandi. Silakan coba lagi.",
    });
  }
}

// Mengambil identitas pengguna yang sedang login.
export async function getCurrentUserController(
  req: Request,
  res: Response
) {
  const user = getAuthUser(req);

  return sendSuccess(
    res,
    user,
    "Data pengguna berhasil diambil"
  );
}
