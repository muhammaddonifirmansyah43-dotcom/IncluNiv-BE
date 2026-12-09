
import { z } from "zod";

export const mentorProfileUpdateSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Format email tidak valid"),

  phoneNumber: z
    .string()
    .trim()
    .min(8, "Nomor telepon minimal 8 karakter"),

  skills: z
    .string()
    .trim()
    .min(1, "Keahlian wajib diisi"),
});
