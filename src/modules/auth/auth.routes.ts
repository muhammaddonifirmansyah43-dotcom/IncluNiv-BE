
import { Router } from "express";

import {
  loginController,
  registerMentorController,
  registerStudentController,
  getCurrentUserController,
  forgotPasswordController,
  resetPasswordController,
} from "./auth.controller";

import { uploadProfilePhoto } from "./upload.middleware";

import {
  authenticateToken,
  authorizeRole,
} from "../../middleware/auth.middleware";

const router = Router();

// Registrasi mahasiswa dengan upload foto profil
router.post(
  "/register/student",
  uploadProfilePhoto.single("photo"),
  registerStudentController
);

// Registrasi pendamping
router.post("/register/mentor", registerMentorController);

// Login semua role
router.post("/login", loginController);

// Meminta tautan reset kata sandi melalui email
router.post("/forgot-password", forgotPasswordController);

// Memperbarui kata sandi menggunakan token reset
router.post("/reset-password", resetPasswordController);

// Mengambil identitas pengguna yang sedang login.
// Khusus Admin.
router.get(
  "/me",
  authenticateToken,
  authorizeRole("ADMIN"),
  getCurrentUserController
);

export default router;
