
import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../../config/prisma";
import { createNotification } from "../notifications/notifications.service";

// Mengajukan izin pendamping
export async function createPermission(
  mentorId: number,
  reason: string,
  assignmentId: number
) {
  if (!reason || !reason.trim()) {
    throw new Error("Alasan izin wajib diisi");
  }

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const mentor = await tx.mentor.findUnique({
            where: { id: mentorId },
            include: {
              user: {
                select: {
                  fullName: true,
                },
              },
            },
          });

          if (!mentor) {
            throw new Error("Pendamping tidak ditemukan");
          }

          const assignment = await tx.assignment.findFirst({
            where: {
              id: assignmentId,
              mentorId,
            },
            include: {
              student: {
                include: {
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
            throw new Error(
              "Penugasan tidak ditemukan atau bukan milik pendamping tersebut"
            );
          }

          // Validasi bahwa izin hanya dapat diajukan sebelum jadwal dimulai.
          const now = new Date();

          if (assignment.startAt <= now) {
            throw new Error(
              "Pengajuan izin hanya dapat dilakukan sebelum jadwal dimulai"
            );
          }

          // Pendamping yang sudah menyetujui penugasan tidak dapat
          // menggunakan mekanisme pengajuan izin biasa.
          if (
            assignment.status !== "PENDING" ||
            assignment.mentorAcceptedAt !== null
          ) {
            throw new Error(
              "Pengajuan izin tidak dapat dilakukan setelah penugasan disetujui"
            );
          }

          const existingPermission = await tx.permission.findFirst({
            where: {
              assignmentId,
              mentorId,
              status: "PENDING",
            },
          });

          if (existingPermission) {
            throw new Error("Pengajuan izin untuk penugasan ini masih diproses");
          }

          // Setiap pengajuan izin merupakan siklus baru.
          // ReplacementAttempt sebelumnya tidak diubah karena
          // Pendamping pengganti sudah resmi ditugaskan oleh AI.

          const permission = await tx.permission.create({
            data: {
              mentorId,
              assignmentId,
              reason: reason.trim(),
              startAt: assignment.startAt,
              endAt: assignment.endAt,
              status: "PENDING",
              processStatus: "CHECKING",
            },
          });

          const admin = await tx.user.findFirst({
            where: { role: "ADMIN" },
            select: { id: true },
          });

          if (admin) {
            await createNotification(
              {
                userId: admin.id,
                title: "Pengajuan Izin Pendamping Baru",
                body: `Pendamping ${mentor.user.fullName} mengajukan izin untuk jadwal mahasiswa ${assignment.student.user.fullName}. Pengajuan sedang diproses.`,
                referenceId: assignment.id,
              },
              tx
            );
          }

          return permission;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        }
      );
    } catch (error) {
      const isSerializationConflict =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2034";

      if (!isSerializationConflict) {
        throw error;
      }

      if (attempt === 3) {
        throw new Error("Pengajuan izin untuk penugasan ini masih diproses");
      }

      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }
}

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
// Mengambil seluruh pengajuan izin untuk monitoring Admin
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


