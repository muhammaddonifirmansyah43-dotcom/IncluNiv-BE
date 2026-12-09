import { prisma } from "../../config/prisma";
import { Prisma } from "../../generated/prisma/client";
import { randomUUID } from "node:crypto";
import {
  getEligibleMentorsForStudent,
  selectRandomEligibleMentor,
  transferAssignmentToReplacement,
  ReplacementTransferError,
} from "../assignments/assignments.service";
import { createNotification } from "../notifications/notifications.service";
import { getJakartaDateTimeParts } from "../../utils/dateTime";
import { isAttendanceConfirmationActive } from "../attendance/attendance-confirmation.registry";

const SCHEDULER_INTERVAL_MS = 30_000;
const FINALIZATION_CUTOFF_MS = 15 * 60 * 1000;
const STALE_FINALIZING_MS = 3 * 60 * 1000;

let schedulerStarted = false;
let schedulerRunning = false;

async function recoverStaleFinalizingPermissions() {
  const staleBefore = new Date(Date.now() - STALE_FINALIZING_MS);

  const result = await prisma.permission.updateMany({
    where: {
      status: "PENDING",
      processStatus: "FINALIZING",
      assignmentId: { not: null },
      updatedAt: { lt: staleBefore },
    },
    data: {
      processStatus: "SEARCHING",
      processToken: null,
    },
  });

  if (result.count > 0) {
    console.warn(
      `[Permission Scheduler] ${result.count} proses FINALIZING yang kedaluwarsa dikembalikan ke SEARCHING.`
    );
  }
}

async function finalizeWithoutReplacement(permissionId: number) {
  return prisma.$transaction(
    async (tx) => {
      const permission = await tx.permission.findUnique({
        where: { id: permissionId },
        include: {
          mentor: {
            include: {
              user: {
                select: {
                  id: true,
                  fullName: true,
                },
              },
            },
          },
          assignment: {
            include: {
              student: {
                include: {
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
      });

      if (
        !permission ||
        permission.status !== "PENDING" ||
        permission.processStatus !== "SEARCHING" ||
        permission.processToken !== null ||
        !permission.assignmentId ||
        !permission.assignment
      ) {
        return false;
      }

      const assignment = permission.assignment;
      const originalMentor = permission.mentor;

      if (
        assignment.mentorId !== originalMentor.id ||
        !["PENDING", "ACCEPTED", "ONGOING"].includes(assignment.status)
      ) {
        console.warn(
          `[Permission Scheduler] Permission ${permissionId} tidak difinalisasi karena Assignment sudah berubah.`
        );
        return false;
      }

      const cutoffTime =
        assignment.startAt.getTime() - FINALIZATION_CUTOFF_MS;

      if (Date.now() < cutoffTime) {
        return false;
      }

      const permissionUpdate = await tx.permission.updateMany({
        where: {
          id: permission.id,
          mentorId: originalMentor.id,
          assignmentId: assignment.id,
          status: "PENDING",
          processStatus: "SEARCHING",
          processToken: null,
        },
        data: {
          status: "APPROVED_NO_REPLACEMENT",
          processStatus: "NO_REPLACEMENT",
          processToken: null,
        },
      });

      if (permissionUpdate.count === 0) {
        return false;
      }

      const assignmentUpdate = await tx.assignment.updateMany({
        where: {
          id: assignment.id,
          mentorId: originalMentor.id,
          status: {
            in: ["PENDING", "ACCEPTED", "ONGOING"],
          },
        },
        data: {
          mentorId: null,
          status: "UNFULFILLED",
          mentorAcceptedAt: null,
        },
      });

      if (assignmentUpdate.count === 0) {
        throw new Error(
          `Assignment ${assignment.id} berubah saat finalisasi Permission ${permissionId}.`
        );
      }

      await createNotification(
        {
          userId: originalMentor.user.id,
          title: "Pengajuan Izin Disetujui",
          body:
            "Pengajuan izin Anda disetujui. Namun, Pendamping pengganti tidak ditemukan hingga batas waktu pencarian.",
          referenceId: assignment.id,
        },
        tx
      );

      await createNotification(
        {
          userId: assignment.student.user.id,
          title: "Jadwal Pendampingan Belum Terpenuhi",
          body:
            "Jadwal pendampingan Anda belum dapat dipenuhi karena Pendamping pengganti tidak ditemukan.",
          referenceId: assignment.id,
        },
        tx
      );

      const admin = await tx.user.findFirst({
        where: { role: "ADMIN" },
        select: { id: true },
      });

      if (admin) {
        await createNotification(
          {
            userId: admin.id,
            title: "Jadwal Pendampingan Belum Terpenuhi",
            body:
              `Jadwal mahasiswa ${assignment.student.user.fullName} ` +
              `belum terpenuhi karena tidak ditemukan Pendamping pengganti.`,
            referenceId: assignment.id,
          },
          tx
        );
      }

      console.log(
        `[Permission Scheduler] Permission ${permissionId} selesai: NO_REPLACEMENT.`
      );

      return true;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    }
  );
}

async function processPermission(permissionId: number) {
  const permission = await prisma.permission.findUnique({
    where: { id: permissionId },
    select: {
      id: true,
      status: true,
      processStatus: true,
      processToken: true,
      assignmentId: true,
      assignment: {
        select: {
          id: true,
          mentorId: true,
          status: true,
          startAt: true,
        },
      },
    },
  });

  if (
    !permission ||
    permission.status !== "PENDING" ||
    permission.processToken !== null ||
    !permission.assignmentId ||
    !permission.assignment
  ) {
    return;
  }

  if (
    permission.assignment.mentorId === null ||
    !["PENDING", "ACCEPTED", "ONGOING"].includes(
      permission.assignment.status
    )
  ) {
    console.warn(
      `[Permission Scheduler] Permission ${permissionId} dilewati karena Assignment tidak valid.`
    );
    return;
  }

  if (permission.processStatus === "CHECKING") {
    const transition = await prisma.permission.updateMany({
      where: {
        id: permissionId,
        assignmentId: permission.assignmentId,
        status: "PENDING",
        processStatus: "CHECKING",
        processToken: null,
      },
      data: {
        processStatus: "SEARCHING",
        processToken: null,
      },
    });

    if (transition.count === 0) {
      return;
    }
  } else if (permission.processStatus !== "SEARCHING") {
    return;
  }

  let eligibility;

  try {
    eligibility = await getEligibleMentorsForStudent(permissionId);
  } catch (error) {
    console.error(
      `[Permission Scheduler] Gagal memeriksa kandidat Permission ${permissionId}:`,
      error
    );
    return;
  }

  const remainingCandidates = [...eligibility.candidates];
  let transferSucceeded = false;

  while (remainingCandidates.length > 0) {
    const candidate = selectRandomEligibleMentor(remainingCandidates);

    if (!candidate) {
      break;
    }

    const candidateIndex = remainingCandidates.indexOf(candidate);
    remainingCandidates.splice(candidateIndex, 1);

    const processToken = randomUUID();

    const finalizing = await prisma.permission.updateMany({
      where: {
        id: permissionId,
        assignmentId: permission.assignmentId,
        status: "PENDING",
        processStatus: "SEARCHING",
        processToken: null,
      },
      data: {
        processStatus: "FINALIZING",
        processToken,
      },
    });

    if (finalizing.count === 0) {
      return;
    }

    const resetFinalizingToSearching = async () =>
      prisma.permission.updateMany({
        where: {
          id: permissionId,
          assignmentId: permission.assignmentId,
          status: "PENDING",
          processStatus: "FINALIZING",
          processToken,
        },
        data: {
          processStatus: "SEARCHING",
          processToken: null,
        },
      });

    let candidateTransferSucceeded = false;
    let transferError: unknown;
    let serializationConflictExhausted = false;

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await transferAssignmentToReplacement(
          permissionId,
          candidate.mentor.id,
          processToken
        );

        candidateTransferSucceeded = true;
        break;
      } catch (error) {
        transferError = error;

        const isSerializationConflict =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2034";

        if (isSerializationConflict && attempt < 3) {
          console.warn(
            `[Permission Scheduler] Konflik transaksi P2034 pada kandidat ${candidate.mentor.id}, Permission ${permissionId}. Percobaan ${attempt}/3; mengulangi kandidat yang sama.`
          );
          continue;
        }

        serializationConflictExhausted = isSerializationConflict;
        break;
      }
    }

    if (candidateTransferSucceeded) {
      transferSucceeded = true;

      console.log(
        `[Permission Scheduler] Permission ${permissionId} berhasil dialihkan kepada mentor ${candidate.mentor.id}.`
      );

      break;
    }

    console.error(
      `[Permission Scheduler] Kandidat mentor ${candidate.mentor.id} gagal untuk Permission ${permissionId}:`,
      transferError
    );

    if (transferError instanceof ReplacementTransferError) {
      if (transferError.kind === "PROCESS_CHANGED") {
        console.warn(
          `[Permission Scheduler] Permission ${permissionId} dihentikan karena status proses atau Assignment sudah berubah. Status tidak direset.`
        );
        return;
      }

      const reset = await resetFinalizingToSearching();

      if (reset.count === 0) {
        return;
      }

      if (transferError.kind === "CANDIDATE_INVALID") {
        console.warn(
          `[Permission Scheduler] Kandidat ${candidate.mentor.id} tidak valid. Melanjutkan pencarian kandidat berikutnya.`
        );
        continue;
      }

    }

    if (serializationConflictExhausted) {
      const reset = await resetFinalizingToSearching();

      if (reset.count === 0) {
        return;
      }

      console.error(
        `[Permission Scheduler] Konflik transaksi P2034 mencapai batas 3 percobaan untuk Permission ${permissionId}. Pencarian dilanjutkan pada siklus berikutnya.`
      );
      return;
    }

    const reset = await resetFinalizingToSearching();

    if (reset.count === 0) {
      return;
    }

    console.error(
      `[Permission Scheduler] Error tak terklasifikasi. Siklus Permission ${permissionId} dihentikan agar tidak salah menganggap kandidat tidak valid.`
    );
    return;
  }

  if (transferSucceeded) {
    return;
  }

  const latestPermission = await prisma.permission.findUnique({
    where: { id: permissionId },
    select: {
      status: true,
      processStatus: true,
      processToken: true,
    },
  });

  if (
    latestPermission?.status !== "PENDING" ||
    latestPermission.processStatus !== "SEARCHING" ||
    latestPermission.processToken !== null
  ) {
    return;
  }

  const cutoffTime =
    permission.assignment.startAt.getTime() - FINALIZATION_CUTOFF_MS;

  if (Date.now() >= cutoffTime) {
    await finalizeWithoutReplacement(permissionId);
  }
}

async function expirePastAssignments() {
  const nowParts = getJakartaDateTimeParts(new Date());

  // Awal hari ini berdasarkan zona waktu Asia/Jakarta (UTC+7).
  const jakartaMidnight = new Date(
    Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day) -
      7 * 60 * 60 * 1000
  );

  const expiredAssignments = await prisma.assignment.findMany({
    where: {
      status: {
        in: ["PENDING", "ACCEPTED", "ONGOING"],
      },
      startAt: {
        lt: jakartaMidnight,
      },
      attendance: {
        is: null,
      },
      permission: {
        none: {
          status: "PENDING",
        },
      },
    },
    select: {
      id: true,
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

  for (const assignment of expiredAssignments) {
    if (isAttendanceConfirmationActive(assignment.id)) {
      console.log(
        `[Assignment Scheduler] Assignment ${assignment.id} dilewati karena konfirmasi kehadiran sedang diproses.`
      );
      continue;
    }

    try {
      const expired = await prisma.$transaction(
        async (tx) => {
          if (isAttendanceConfirmationActive(assignment.id)) {
            return false;
          }

          const result = await tx.assignment.updateMany({
            where: {
              id: assignment.id,
              status: {
                in: ["PENDING", "ACCEPTED", "ONGOING"],
              },
              startAt: {
                lt: jakartaMidnight,
              },
              attendance: {
                is: null,
              },
              permission: {
                none: {
                  status: "PENDING",
                },
              },
            },
            data: {
              status: "UNFULFILLED",
              mentorId: null,
              mentorAcceptedAt: null,
            },
          });

          if (result.count === 0) {
            return false;
          }

          const admin = await tx.user.findFirst({
            where: {
              role: "ADMIN",
            },
            select: {
              id: true,
            },
          });

          if (admin) {
            await createNotification(
              {
                userId: admin.id,
                title: "Jadwal Pendampingan Belum Terpenuhi",
                body:
                  `Jadwal pendampingan mahasiswa ${assignment.student.user.fullName} ` +
                  "belum terpenuhi karena tanggal pelaksanaan telah lewat tanpa konfirmasi kehadiran.",
                referenceId: assignment.id,
              },
              tx
            );
          }

          return true;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        }
      );

      if (expired) {
        console.log(
          `[Assignment Scheduler] Assignment ${assignment.id} diubah menjadi UNFULFILLED.`
        );
      }
    } catch (error) {
      console.error(
        `[Assignment Scheduler] Gagal memproses Assignment ${assignment.id}:`,
        error
      );
    }
  }
}

async function runSchedulerCycle() {
  if (schedulerRunning) {
    return;
  }

  schedulerRunning = true;

  try {
    await recoverStaleFinalizingPermissions();

    const permissions = await prisma.permission.findMany({
      where: {
        status: "PENDING",
        assignmentId: { not: null },
        processStatus: {
          in: ["CHECKING", "SEARCHING"],
        },
      },
      select: {
        id: true,
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    for (const permission of permissions) {
      try {
        await processPermission(permission.id);
      } catch (error) {
        console.error(
          `[Permission Scheduler] Kesalahan pada Permission ${permission.id}:`,
          error
        );
      }
    }

    await expirePastAssignments();
  } catch (error) {
    console.error(
      "[Permission Scheduler] Kesalahan pada siklus scheduler:",
      error
    );
  } finally {
    schedulerRunning = false;
  }
}

export function startPermissionProcessScheduler() {
  if (schedulerStarted) {
    console.warn(
      "[Permission Scheduler] Scheduler sudah pernah dijalankan pada proses ini."
    );
    return;
  }

  schedulerStarted = true;

  console.log(
    "[Permission Scheduler] Aktif. Interval pemeriksaan: 30 detik."
  );

  void runSchedulerCycle();

  setInterval(() => {
    void runSchedulerCycle();
  }, SCHEDULER_INTERVAL_MS);
}
