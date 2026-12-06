
import "dotenv/config";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "../generated/prisma/client";

const adapter = new PrismaMariaDb({
  host: process.env.DATABASE_HOST || "127.0.0.1",
  port: Number(process.env.DATABASE_PORT || 3306),
  user: process.env.DATABASE_USER || "root",
  password: process.env.DATABASE_PASSWORD || "",
  database: process.env.DATABASE_NAME || "incluniv_db",

  // Pengaturan koneksi database
  connectionLimit: 5,
  acquireTimeout: 10000,
  connectTimeout: 5000,
  idleTimeout: 300,
});

const prisma = new PrismaClient({
  adapter,
});

export { prisma };
export default prisma;
