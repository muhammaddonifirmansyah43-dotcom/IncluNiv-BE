
import nodemailer from "nodemailer";

export async function sendPasswordResetEmail(
  email: string,
  resetUrl: string
) {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM;

  if (!host || !user || !pass || !from) {
    throw new Error("Konfigurasi Gmail SMTP belum lengkap");
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user,
      pass,
    },
  });

  await transporter.sendMail({
    from,
    to: email,
    subject: "Reset Kata Sandi - IncluNiv",
    text: `Kami menerima permintaan reset kata sandi akun IncluNiv Anda. Buka tautan berikut untuk membuat kata sandi baru: ${resetUrl}. Tautan berlaku selama 15 menit.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; color: #172B4D;">
        <h2>Reset Kata Sandi IncluNiv</h2>
        <p>Kami menerima permintaan untuk mengatur ulang kata sandi akun IncluNiv Anda.</p>
        <p>Klik tombol berikut untuk membuat kata sandi baru:</p>
        <p>
          <a href="${resetUrl}" style="display: inline-block; padding: 12px 20px; background-color: #3B82F6; color: white; text-decoration: none; border-radius: 8px;">
            Reset Kata Sandi
          </a>
        </p>
        <p>Tautan ini hanya berlaku selama 15 menit dan hanya dapat digunakan satu kali.</p>
        <p>Jika Anda tidak meminta reset kata sandi, abaikan email ini.</p>
        <p>Salam,<br>Tim IncluNiv</p>
      </div>
    `,
  });
}
