import bcrypt from "bcryptjs";
import { stdin, stdout } from "node:process";
import { prisma } from "./src/config/prisma";

const EMAIL = "donceng78@gmail.com";
const FULL_NAME = "Admin IncluNiv";
const SALT_ROUNDS = 12;

function readHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
      reject(new Error("Jalankan melalui terminal PowerShell interaktif."));
      return;
    }

    let value = "";

    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
    };

    const onData = (chunk: Buffer | string) => {
      for (const char of chunk.toString()) {
        if (char === "\u0003") {
          cleanup();
          stdout.write("\n");
          reject(new Error("Input dibatalkan."));
          return;
        }

        if (char === "\r" || char === "\n") {
          cleanup();
          stdout.write("\n");
          resolve(value);
          return;
        }

        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
        } else if (char >= " ") {
          value += char;
        }
      }
    };

    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function main() {
  const existingUser = await prisma.user.findUnique({
    where: { email: EMAIL },
    select: { id: true, role: true },
  });

  if (existingUser) {
    throw new Error("Email sudah terdaftar. Pembuatan akun dibatalkan.");
  }

  const password = await readHidden("Masukkan password Admin: ");
  const confirmation = await readHidden("Konfirmasi password Admin: ");

  if (password.length < 12) {
    throw new Error("Password minimal 12 karakter.");
  }

  if (password !== confirmation) {
    throw new Error("Konfirmasi password tidak cocok.");
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

  await prisma.user.create({
    data: {
      fullName: FULL_NAME,
      email: EMAIL,
      passwordHash,
      role: "ADMIN",
    },
  });

  console.log("Akun Admin berhasil dibuat.");
  console.log("Nama:", FULL_NAME);
  console.log("Email:", EMAIL);
  console.log("Role: ADMIN");
}

main()
  .catch((error) => {
    console.error("Pembuatan akun gagal:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
