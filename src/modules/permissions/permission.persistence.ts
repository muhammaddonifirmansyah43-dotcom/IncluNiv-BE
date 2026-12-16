import { createHash } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../../config/prisma";

// ======================================================
// TYPES
// ======================================================

export type CreatePermissionWithReplacementProcessInput = {
  mentorId: number;
  assignmentId: number;
  reason: string;
  idempotencyKey: string;
};

export type CreatePermissionWithReplacementProcessResult = {
  permissionId: number;
  replacementProcessId: string;
  triggerEventId: string;
  reused: boolean;
};

export type PermissionPersistenceErrorCode =
  | "INVALID_PERMISSION_INPUT"
  | "MENTOR_NOT_FOUND"
  | "ADMIN_NOT_FOUND"
  | "ASSIGNMENT_NOT_FOUND"
  | "DUPLICATE_PERMISSION_PENDING"
  | "IDEMPOTENCY_KEY_CONFLICT"
  | "IDEMPOTENCY_RECORD_INCOMPLETE"
  | "SERIALIZATION_CONFLICT";

export class PermissionPersistenceError extends Error {
  constructor(
    public readonly code: PermissionPersistenceErrorCode,
    message: string = code
  ) {
    super(message);
    this.name = "PermissionPersistenceError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ======================================================
// CONSTANTS AND HELPERS
// ======================================================

const MAX_TRANSACTION_ATTEMPTS = 3;

const ACTIVE_PERMISSION_STATUSES = [
  "PENDING",
  "REPLACEMENT_PENDING",
] as const;

function isPrismaError(error: unknown, code: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === code
  );
}

function createPayloadHash(
  input: CreatePermissionWithReplacementProcessInput
): string {
  const normalizedPayload = {
    assignmentId: input.assignmentId,
    mentorId: input.mentorId,
    reason: input.reason.trim(),
  };

  return createHash("sha256")
    .update(JSON.stringify(normalizedPayload))
    .digest("hex");
}

function validateInput(
  input: CreatePermissionWithReplacementProcessInput
): void {
  if (
    !Number.isInteger(input.mentorId) ||
    input.mentorId <= 0 ||
    !Number.isInteger(input.assignmentId) ||
    input.assignmentId <= 0 ||
    typeof input.reason !== "string" ||
    !input.reason.trim() ||
    input.reason.trim().length > 2000 ||
    typeof input.idempotencyKey !== "string" ||
    !/^[A-Za-z0-9._-]{1,64}$/.test(input.idempotencyKey)
  ) {
    throw new PermissionPersistenceError(
      "INVALID_PERMISSION_INPUT",
      "Data pengajuan izin atau Idempotency-Key tidak valid"
    );
  }
}

async function waitBeforeRetry(attempt: number): Promise<void> {
  await new Promise((resolve) =>
    setTimeout(resolve, 50 * attempt)
  );
}

// ======================================================
// IDEMPOTENCY LOOKUP
// ======================================================

async function getExistingPermissionInTransaction(
  tx: Prisma.TransactionClient,
  mentorId: number,
  idempotencyKey: string,
  payloadHash: string
): Promise<CreatePermissionWithReplacementProcessResult | null> {
  const permission = await tx.permission.findUnique({
    where: {
      mentorId_idempotencyKey: {
        mentorId,
        idempotencyKey,
      },
    },
    select: {
      id: true,
      idempotencyPayloadHash: true,
    },
  });

  if (!permission) {
    return null;
  }

  if (permission.idempotencyPayloadHash !== payloadHash) {
    throw new PermissionPersistenceError(
      "IDEMPOTENCY_KEY_CONFLICT",
      "Idempotency-Key sudah digunakan untuk data pengajuan yang berbeda"
    );
  }

  const replacementProcess =
    await tx.replacementProcess.findFirst({
      where: {
        permissionId: permission.id,
        triggerType: "PERMISSION",
      },
      select: {
        id: true,
        triggerEventId: true,
      },
    });

  if (!replacementProcess) {
    throw new PermissionPersistenceError(
      "IDEMPOTENCY_RECORD_INCOMPLETE",
      "ReplacementProcess untuk pengajuan izin tidak ditemukan"
    );
  }

  return {
    permissionId: permission.id,
    replacementProcessId: replacementProcess.id,
    triggerEventId: replacementProcess.triggerEventId,
    reused: true,
  };
}

// Digunakan setelah transaksi gagal karena unique constraint,
// untuk memeriksa apakah request dengan key yang sama sudah berhasil.
async function getExistingPermissionAfterConflict(
  mentorId: number,
  idempotencyKey: string,
  payloadHash: string
): Promise<CreatePermissionWithReplacementProcessResult | null> {
  const permission = await prisma.permission.findUnique({
    where: {
      mentorId_idempotencyKey: {
        mentorId,
        idempotencyKey,
      },
    },
    select: {
      id: true,
      idempotencyPayloadHash: true,
    },
  });

  if (!permission) {
    return null;
  }

  if (permission.idempotencyPayloadHash !== payloadHash) {
    throw new PermissionPersistenceError(
      "IDEMPOTENCY_KEY_CONFLICT",
      "Idempotency-Key sudah digunakan untuk data pengajuan yang berbeda"
    );
  }

  const replacementProcess =
    await prisma.replacementProcess.findFirst({
      where: {
        permissionId: permission.id,
        triggerType: "PERMISSION",
      },
      select: {
        id: true,
        triggerEventId: true,
      },
    });

  if (!replacementProcess) {
    throw new PermissionPersistenceError(
      "IDEMPOTENCY_RECORD_INCOMPLETE",
      "ReplacementProcess untuk pengajuan izin tidak ditemukan"
    );
  }

  return {
    permissionId: permission.id,
    replacementProcessId: replacementProcess.id,
    triggerEventId: replacementProcess.triggerEventId,
    reused: true,
  };
}

// ======================================================
// CREATE PERMISSION + REPLACEMENT PROCESS + OUTBOX
// ======================================================

export async function createPermissionWithReplacementProcess(
  input: CreatePermissionWithReplacementProcessInput
): Promise<CreatePermissionWithReplacementProcessResult> {
  validateInput(input);

  const normalizedReason = input.reason.trim();
  const payloadHash = createPayloadHash(input);

  // Identitas event dibuat deterministik.
  // Maksimal panjangnya masih di bawah batas 100 karakter.
  const outboxEventId =
    `PERMISSION_SUBMITTED:${input.mentorId}:${input.idempotencyKey}`;

  if (outboxEventId.length > 100) {
    throw new PermissionPersistenceError(
      "INVALID_PERMISSION_INPUT",
      "Idempotency-Key menghasilkan event ID yang terlalu panjang"
    );
  }

  for (
    let attempt = 1;
    attempt <= MAX_TRANSACTION_ATTEMPTS;
    attempt++
  ) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          // 1. Pastikan pendamping masih terdaftar.
          const mentor = await tx.mentor.findUnique({
            where: {
              id: input.mentorId,
            },
            select: {
              id: true,
              user: {
                select: {
                  fullName: true,
                },
              },
            },
          });

          if (!mentor) {
            throw new PermissionPersistenceError(
              "MENTOR_NOT_FOUND",
              "Pendamping tidak ditemukan"
            );
          }

          // 2. Kunci baris Assignment.
          // Nama tabel mengikuti migration MySQL: Assignment.
          // Lock ini mencegah dua pengajuan berbeda untuk
          // Assignment yang sama lolos pemeriksaan bersamaan.
          const lockedAssignments = await tx.$queryRaw<
            Array<{ id: number }>
          >`
            SELECT id
            FROM Assignment
            WHERE id = ${input.assignmentId}
            FOR UPDATE
          `;

          if (lockedAssignments.length === 0) {
            throw new PermissionPersistenceError(
              "ASSIGNMENT_NOT_FOUND",
              "Penugasan tidak ditemukan atau bukan milik pendamping tersebut"
            );
          }

          // 3. Periksa idempotency sebelum membuat data baru.
          const existing =
            await getExistingPermissionInTransaction(
              tx,
              input.mentorId,
              input.idempotencyKey,
              payloadHash
            );

          if (existing) {
            return existing;
          }

          // 4. Pastikan Assignment memang milik pendamping.
          const assignment = await tx.assignment.findFirst({
            where: {
              id: input.assignmentId,
              mentorId: input.mentorId,
            },
            select: {
              id: true,
              status: true,
              startAt: true,
              endAt: true,
              student: {
                select: {
                  user: {
                    select: {
                      fullName: true,
                    },
                  },
                },
              },
            },
          });

          if (!assignment) {
            throw new PermissionPersistenceError(
              "ASSIGNMENT_NOT_FOUND",
              "Penugasan tidak ditemukan atau bukan milik pendamping tersebut"
            );
          }

          // Pengajuan izin hanya diperbolehkan untuk penugasan PENDING atau ACCEPTED
          // (pendamping yang sudah ACCEPTED tetap boleh mengajukan izin).
          if (
            assignment.status !== "PENDING" &&
            assignment.status !== "ACCEPTED"
          ) {
            throw new PermissionPersistenceError(
              "INVALID_PERMISSION_INPUT",
              "Pengajuan izin tidak dapat dilakukan untuk penugasan yang sedang berlangsung atau sudah selesai"
            );
          }

          // Pengajuan izin hanya diperbolehkan sebelum jadwal dimulai.
          if (assignment.startAt.getTime() <= Date.now()) {
            throw new PermissionPersistenceError(
              "INVALID_PERMISSION_INPUT",
              "Pengajuan izin hanya dapat dilakukan sebelum jadwal dimulai"
            );
          }

          // 5. Cegah pengajuan aktif ganda pada Assignment.
          const existingActivePermission =
            await tx.permission.findFirst({
              where: {
                assignmentId: assignment.id,
                mentorId: input.mentorId,
                status: {
                  in: [...ACTIVE_PERMISSION_STATUSES],
                },
              },
              select: {
                id: true,
              },
            });

          if (existingActivePermission) {
            throw new PermissionPersistenceError(
              "DUPLICATE_PERMISSION_PENDING",
              "Pengajuan izin untuk penugasan ini masih diproses"
            );
          }

          // 6. Buat Permission.
          // REPLACEMENT_PENDING mencegah scheduler lama
          // yang mencari status PENDING mengambil request baru ini.
          const permission = await tx.permission.create({
            data: {
              mentorId: input.mentorId,
              assignmentId: assignment.id,
              reason: normalizedReason,
              startAt: assignment.startAt,
              endAt: assignment.endAt,
              status: "REPLACEMENT_PENDING",
              processStatus: "CHECKING",
              idempotencyKey: input.idempotencyKey,
              idempotencyPayloadHash: payloadHash,
            },
            select: {
              id: true,
            },
          });

          // 7. Buat ReplacementProcess.
          const triggerEventId = `PERMISSION:${permission.id}`;

          const replacementProcess =
            await tx.replacementProcess.create({
              data: {
                assignmentId: assignment.id,
                permissionId: permission.id,
                triggerType: "PERMISSION",
                triggerEventId,
                status: "PENDING",
              },
              select: {
                id: true,
              },
            });

          // 8. Tentukan penerima notifikasi.
          // Mempertahankan perilaku lama: satu Admin pertama.
          const admin = await tx.user.findFirst({
            where: {
              role: "ADMIN",
            },
            orderBy: {
              id: "asc",
            },
            select: {
              id: true,
            },
          });

          if (!admin) {
            throw new PermissionPersistenceError(
              "ADMIN_NOT_FOUND",
              "Tidak ditemukan ADMIN untuk menerima notifikasi pengajuan izin"
            );
          }

          const recipientUserIds = [admin.id];

          // 9. Buat OutboxEvent dalam transaksi yang sama.
          await tx.outboxEvent.create({
            data: {
              eventId: outboxEventId,
              eventType: "PERMISSION_SUBMITTED",
              status: "PENDING",
              payload: {
                permissionId: permission.id,
                assignmentId: assignment.id,
                recipientUserIds,
                mentorName: mentor.user.fullName,
                studentName: assignment.student.user.fullName,
              },
            },
          });

          // 10. Kembalikan kontrak Persistence untuk Doni.
          return {
            permissionId: permission.id,
            replacementProcessId: replacementProcess.id,
            triggerEventId,
            reused: false,
          };
        },
        {
          isolationLevel:
            Prisma.TransactionIsolationLevel.Serializable,
        }
      );
    } catch (error) {
      // Request bersamaan dengan idempotency key yang sama.
      // Jika sudah berhasil dibuat transaksi lain, gunakan record lama.
      if (isPrismaError(error, "P2002")) {
        const existing =
          await getExistingPermissionAfterConflict(
            input.mentorId,
            input.idempotencyKey,
            payloadHash
          );

        if (existing) {
          return existing;
        }

        throw error;
      }

 
      // Konflik transaksi Serializable dapat dicoba ulang.
      if (isPrismaError(error, "P2034")) {
        if (attempt < MAX_TRANSACTION_ATTEMPTS) {
          await waitBeforeRetry(attempt);
          continue;
        }

        throw new PermissionPersistenceError(
          "SERIALIZATION_CONFLICT",
          "Pengajuan izin sedang diproses oleh permintaan lain. Silakan coba kembali."
        );
      }

      throw error;
    }
  }

  throw new PermissionPersistenceError(
    "SERIALIZATION_CONFLICT",
    "Pengajuan izin gagal diproses karena konflik transaksi"
  );
}