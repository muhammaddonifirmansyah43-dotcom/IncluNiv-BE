
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createHash, randomBytes } from "crypto";
import { prisma } from "../../config/prisma";
import { sendPasswordResetEmail } from "../../config/mailer";

const JWT_SECRET: string = process.env.JWT_SECRET || "";

if (!JWT_SECRET) {
  throw new Error("JWT_SECRET belum dikonfigurasi di file .env");
}

const SALT_ROUNDS = 12;
const PASSWORD_RESET_EXPIRY = 15 * 60 * 1000;

interface RegisterStudentInput {
  fullName: string;
  studentCode: string;
  email: string;
  department: string;
  phoneNumber: string;
  disabilityType: string;
  supportNeeds: string;
  password: string;
  photoUrl?: string;
}

interface RegisterMentorInput {
  fullName: string;
  studentCode: string;
  email: string;
  department: string;
  phoneNumber: string;
  skills: string;
  password: string;
}

interface LoginInput {
  email: string;
  password: string;
}

function generateToken(user: {
  id: number;
  email: string;
  role: "STUDENT" | "MENTOR" | "ADMIN";
}) {
  return jwt.sign(
    {
      userId: user.id,
      email: user.email,
      role: user.role,
    },
    JWT_SECRET,
    { expiresIn: "1d" }
  );
}

function hashResetToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function registerStudent(input: RegisterStudentInput) {
  const existingEmail = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (existingEmail) {
    throw new Error("Email sudah terdaftar");
  }

  const existingStudent = await prisma.student.findUnique({
    where: { studentCode: input.studentCode },
  });

  const existingMentor = await prisma.mentor.findUnique({
    where: { studentCode: input.studentCode },
  });

  if (existingStudent || existingMentor) {
    throw new Error("NIM sudah terdaftar");
  }

  const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);


const user = await prisma.$transaction(async (tx) => {
  return tx.user.create({
    data: {
      fullName: input.fullName,
      email: input.email,
      phoneNumber: input.phoneNumber,
      passwordHash,
      role: "STUDENT",
      photoUrl: input.photoUrl,
      updatedAt: new Date(),
      student: {
        create: {
          studentCode: input.studentCode,
          department: input.department,
          disabilityType: input.disabilityType,
          supportNeeds: input.supportNeeds,
        },
      },
    },
  });
});


  const token = generateToken({
    id: user.id,
    email: user.email,
    role: user.role,
  });

  return {
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      photoUrl: user.photoUrl,
    },
    token,
  };
}

export async function registerMentor(input: RegisterMentorInput) {
  const existingEmail = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (existingEmail) {
    throw new Error("Email sudah terdaftar");
  }

  const existingStudent = await prisma.student.findUnique({
    where: { studentCode: input.studentCode },
  });

  const existingMentor = await prisma.mentor.findUnique({
    where: { studentCode: input.studentCode },
  });

  if (existingStudent || existingMentor) {
    throw new Error("NIM sudah terdaftar");
  }

  const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);

 
const user = await prisma.$transaction(async (tx) => {
  return tx.user.create({
    data: {
      fullName: input.fullName,
      email: input.email,
      phoneNumber: input.phoneNumber,
      passwordHash,
      role: "MENTOR",
      updatedAt: new Date(),
      mentor: {
        create: {
          studentCode: input.studentCode,
          department: input.department,
          skills: input.skills,
        },
      },
    },
  });
});

  const token = generateToken({
    id: user.id,
    email: user.email,
    role: user.role,
  });

  return {
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
    },
    token,
  };
}

export async function login(input: LoginInput) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (!user) {
    throw new Error("Email atau kata sandi salah");
  }

  const passwordValid = await bcrypt.compare(
    input.password,
    user.passwordHash
  );

  if (!passwordValid) {
    throw new Error("Email atau kata sandi salah");
  }

  const token = generateToken({
    id: user.id,
    email: user.email,
    role: user.role,
  });

  return {
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
    },
    token,
  };
}

// Meminta reset kata sandi
export async function requestPasswordReset(
  email: string,
  client: "web" | "mobile" = "web"
) {
  const user = await prisma.user.findUnique({
    where: { email },
  });

  // Pesan dibuat sama untuk email terdaftar maupun tidak.
  const message =
    "Jika email terdaftar, tautan reset kata sandi akan dikirim.";

  if (!user) {
    return { message };
  }

  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = hashResetToken(rawToken);

  const expiresAt = new Date(
    Date.now() + PASSWORD_RESET_EXPIRY
  );

  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt,
    },
  });

  try {
    const baseUrl =
      client === "mobile"
        ? process.env.MOBILE_RESET_URL
        : process.env.FRONTEND_URL;

    if (!baseUrl) {
      throw new Error(
        client === "mobile"
          ? "MOBILE_RESET_URL belum dikonfigurasi"
          : "FRONTEND_URL belum dikonfigurasi"
      );
    }

    const resetUrl = new URL(
      client === "mobile"
        ? "/mobile-reset-password"
        : "/reset-password",
      baseUrl
    );

    resetUrl.searchParams.set("token", rawToken);

    // Tetap menggunakan SMTP yang sama.
    await sendPasswordResetEmail(
      user.email,
      resetUrl.toString()
    );

    // Hapus token reset lama setelah email berhasil dikirim.
    await prisma.passwordResetToken.deleteMany({
      where: {
        userId: user.id,
        tokenHash: {
          not: tokenHash,
        },
      },
    });

    return { message };
  } catch (error) {
    await prisma.passwordResetToken.deleteMany({
      where: { tokenHash },
    });

    throw error;
  }
}

// Mengatur ulang kata sandi menggunakan token
export async function resetPassword(
  token: string,
  newPassword: string
) {
  const tokenHash = hashResetToken(token);
  const now = new Date();

  const resetRecord = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
  });

  if (
    !resetRecord ||
    resetRecord.usedAt ||
    resetRecord.expiresAt <= now
  ) {
    throw new Error("Token reset tidak valid atau sudah kedaluwarsa");
  }

  const passwordHash = await bcrypt.hash(
    newPassword,
    SALT_ROUNDS
  );

  await prisma.$transaction(async (tx) => {
    const claimedToken = await tx.passwordResetToken.updateMany({
      where: {
        id: resetRecord.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        usedAt: now,
      },
    });

    if (claimedToken.count !== 1) {
      throw new Error("Token reset tidak valid atau sudah kedaluwarsa");
    }

    await tx.user.update({
      where: { id: resetRecord.userId },
      data: { passwordHash },
    });

    await tx.passwordResetToken.updateMany({
      where: {
        userId: resetRecord.userId,
        usedAt: null,
      },
      data: {
        usedAt: now,
      },
    });
  });

  return {
    message: "Kata sandi berhasil diperbarui",
  };
}
