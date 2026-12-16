import prisma from "../../config/prisma";
import { Prisma } from "../../generated/prisma/client";
import { createNotification } from "../notifications/notifications.service";
import { getJakartaDateTimeParts } from "../../utils/dateTime";
import { isAttendanceConfirmationActive } from "../attendance/attendance-confirmation.registry";

const SCHEDULER_INTERVAL_MS = 30_000;

let schedulerStarted = false;
let schedulerRunning = false;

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
        `[Assignment Expiry] Assignment ${assignment.id} dilewati karena konfirmasi kehadiran sedang diproses.`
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
          `[Assignment Expiry] Assignment ${assignment.id} diubah menjadi UNFULFILLED.`
        );
      }
    } catch (error) {
      console.error(
        `[Assignment Expiry] Gagal memproses Assignment ${assignment.id}:`,
        error
      );
    }
  }
}

async function runAssignmentExpiryCycle() {
  if (schedulerRunning) {
    return;
  }

  schedulerRunning = true;

  try {
    await expirePastAssignments();
  } catch (error) {
    console.error(
      "[Assignment Expiry] Kesalahan pada siklus scheduler:",
      error
    );
  } finally {
    schedulerRunning = false;
  }
}

export function startAssignmentExpiryScheduler() {
  if (schedulerStarted) {
    console.warn(
      "[Assignment Expiry] Scheduler sudah pernah dijalankan pada proses ini."
    );
    return;
  }

  schedulerStarted = true;

  console.log(
    "[Assignment Expiry] Aktif. Interval pemeriksaan: 30 detik."
  );

  void runAssignmentExpiryCycle();

  setInterval(() => {
    void runAssignmentExpiryCycle();
  }, SCHEDULER_INTERVAL_MS);
}
