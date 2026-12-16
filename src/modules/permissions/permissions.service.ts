
import { prisma } from "../../config/prisma";
import { createPermissionWithReplacementProcess } from "./permission.persistence";

// ======================================================
// CREATE PERMISSION
// ======================================================

export async function createPermission(
  mentorId: number,
  reason: string,
  assignmentId: number,
  idempotencyKey: string
) {
  // Buat Permission, ReplacementProcess, dan OutboxEvent
  // melalui satu transaksi di Permission Persistence.
  const result = await createPermissionWithReplacementProcess({
    mentorId,
    assignmentId,
    reason,
    idempotencyKey,
  });

  // Ambil kembali data Permission untuk kebutuhan respons API.
  const permission = await prisma.permission.findUnique({
    where: {
      id: result.permissionId,
    },
    select: {
      id: true,
      assignmentId: true,
      reason: true,
      startAt: true,
      endAt: true,
      createdAt: true,
    },
  });

  if (!permission) {
    throw new Error(
      "Data pengajuan izin tidak ditemukan setelah proses penyimpanan"
    );
  }

  return {
    ...permission,
    reused: result.reused,
    replacementProcessId: result.replacementProcessId,
    triggerEventId: result.triggerEventId,
  };
}

// ======================================================
// UPDATE PERMISSION DECISION
// ======================================================

// Persetujuan izin wajib melalui proses transfer Assignment.
// Fungsi dipertahankan agar pemanggil lama tidak diam-diam
// melewati validasi kandidat dan transaksi penggantian.
export async function updatePermissionDecision(
  _permissionId: number,
  _decision: "APPROVED"
) {
  throw new Error(
    "Persetujuan izin harus melalui proses transfer Pendamping pengganti"
  );
}

// ======================================================
// GET ALL PERMISSIONS
// ======================================================

// Mengambil seluruh pengajuan izin untuk monitoring Admin.
export async function getAllPermissions() {
  return prisma.permission.findMany({
    include: {
      mentor: {
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              createdAt: true,
            },
          },
        },
      },
      assignment: {
        include: {
          student: {
            select: {
              id: true,
              studentCode: true,
              department: true,
              user: {
                select: {
                  id: true,
                  fullName: true,
                  classSchedules: {
                    select: {
                      id: true,
                      courseName: true,
                      dayOfWeek: true,
                      startTime: true,
                      endTime: true,
                      location: true,
                    },
                    orderBy: [
                      {
                        dayOfWeek: "asc",
                      },
                      {
                        startTime: "asc",
                      },
                    ],
                  },
                },
              },
            },
          },
        },
      },
      replacementAttempts: {
        orderBy: {
          offeredAt: "asc",
        },
        select: {
          id: true,
          status: true,
          offeredAt: true,
          respondedAt: true,
          mentor: {
            select: {
              id: true,
              studentCode: true,
              user: {
                select: {
                  id: true,
                  fullName: true,
                },
              },
            },
          },
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });
}
