
import { prisma } from "../../config/prisma";
import { Prisma } from "../../generated/prisma/client";
import { createNotification } from "../notifications/notifications.service";
import {
  getJakartaDayOfWeek,
  getJakartaMinutesOfDay,
} from "../../utils/dateTime";

// ======================================================
// DATA MAHASISWA DAN PENDAMPING
// ======================================================

export async function getStudentsForAssignment() {
  return prisma.student.findMany({
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          email: true,
          phoneNumber: true,
        },
      },
    },
  });
}

export async function getMentorsForAssignment() {
  return prisma.mentor.findMany({
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          email: true,
          phoneNumber: true,
        },
      },
    },
  });
}

// ======================================================
// PEMERIKSAAN KETERSEDIAAN PENDAMPING
// ======================================================

export async function getMentorAvailability(
  mentorId: number,
  startAt: Date,
  endAt: Date
) {
  if (
    Number.isNaN(startAt.getTime()) ||
    Number.isNaN(endAt.getTime()) ||
    startAt >= endAt
  ) {
    throw new Error("Rentang waktu pendampingan tidak valid");
  }

  const mentor = await prisma.mentor.findUnique({
    where: { id: mentorId },
    include: {
      user: {
        include: {
          classschedule: true,
        },
      },
    },
  });

  if (!mentor) {
    throw new Error("Pendamping tidak ditemukan");
  }

  const dayOfWeek = getJakartaDayOfWeek(startAt);

  const requestedStart = getJakartaMinutesOfDay(startAt);
  const requestedEnd = getJakartaMinutesOfDay(endAt);

  const classScheduleConflict =
    mentor.user.classschedule.some((schedule) => {
      if (schedule.dayOfWeek !== dayOfWeek) {
        return false;
      }

      const classStart = schedule.startTime.split(":").map(Number);
      const classEnd = schedule.endTime.split(":").map(Number);

      const classStartMinutes = classStart[0] * 60 + classStart[1];
      const classEndMinutes = classEnd[0] * 60 + classEnd[1];

      return (
        requestedStart < classEndMinutes &&
        requestedEnd > classStartMinutes
      );
    });

  if (classScheduleConflict) {
    return {
      available: false,
      reason: "Pendamping memiliki jadwal kuliah pada waktu tersebut",
    };
  }

  const assignmentConflict = await prisma.assignment.findFirst({
    where: {
      mentorId,
      status: {
        in: ["PENDING", "ACCEPTED", "ONGOING"],
      },
      startAt: { lt: endAt },
      endAt: { gt: startAt },
    },
  });

  if (assignmentConflict) {
    return {
      available: false,
      reason: "Pendamping memiliki penugasan lain pada waktu tersebut",
    };
  }

  const permissionConflict = await prisma.permission.findFirst({
    where: {
      mentorId,
      assignmentId: {
        not: null,
      },
      status: "PENDING",
      startAt: { lt: endAt },
      endAt: { gt: startAt },
    },
  });

  if (permissionConflict) {
    return {
      available: false,
      reason:
        "Pendamping memiliki pengajuan izin yang masih diproses pada waktu tersebut",
    };
  }

  return {
    available: true,
    reason: "Pendamping tersedia pada waktu tersebut",
  };
}

// ======================================================
// KANDIDAT PENDAMPING PENGGANTI
// ======================================================

export async function getEligibleMentorsForStudent(permissionId: number) {
  if (!Number.isInteger(permissionId) || permissionId <= 0) {
    throw new Error("ID pengajuan izin tidak valid");
  }

  const permission = await prisma.permission.findUnique({
    where: { id: permissionId },
    include: {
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
      replacementAttempts: {
        select: {
          mentorId: true,
        },
      },
    },
  });

  if (!permission) {
    throw new Error("Pengajuan izin tidak ditemukan");
  }

  if (permission.status !== "PENDING") {
    throw new Error("Pengajuan izin sudah tidak dalam proses");
  }

  if (!permission.assignmentId || !permission.assignment) {
    throw new Error("Pengajuan izin tidak memiliki Assignment terkait");
  }

  const assignment = permission.assignment;
  const originalMentorId = permission.mentorId;

  if (
    assignment.mentorId !== originalMentorId ||
    !["PENDING", "ACCEPTED", "ONGOING"].includes(assignment.status)
  ) {
    throw new Error("Assignment sudah tidak dapat diproses");
  }

  const student = assignment.student;

  const attemptedMentorIds = permission.replacementAttempts.map(
    (attempt) => attempt.mentorId
  );

  const excludedMentorIds = [
    originalMentorId,
    ...attemptedMentorIds,
  ];

  const mentors = await getMentorsForAssignment();

  const availableCandidates = await Promise.all(
    mentors
      .filter((mentor) => !excludedMentorIds.includes(mentor.id))
      .map(async (mentor) => {
        const availability = await getMentorAvailability(
          mentor.id,
          assignment.startAt,
          assignment.endAt
        );

        if (!availability.available) {
          return null;
        }

        return {
          mentor,
          available: true as const,
          reason: availability.reason,
        };
      })
  );

  return {
    permissionId,
    assignmentId: assignment.id,
    student: {
      id: student.id,
      fullName: student.user.fullName,
      supportNeeds: student.supportNeeds,
    },
    candidates: availableCandidates.filter(
      (candidate) => candidate !== null
    ),
    reason: "Pemeriksaan ketersediaan kandidat selesai",
  };
}

// ======================================================
// PENUGASAN MAHASISWA DAN PENDAMPING
// ======================================================

export async function getMyAssignments(
  userId: number,
  role: "STUDENT" | "MENTOR"
) {
  const includeDetails = {
    student: {
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phoneNumber: true,
            photoUrl: true,
          },
        },
      },
    },
    mentor: {
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phoneNumber: true,
            photoUrl: true,
          },
        },
      },
    },
    attendance: true,
  };

  if (role === "STUDENT") {
    const student = await prisma.student.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!student) {
      throw new Error("Data mahasiswa atau pendamping tidak ditemukan");
    }

    return prisma.assignment.findMany({
      where: {
        studentId: student.id,
        status: {
          not: "UNFULFILLED",
        },
      },
      include: includeDetails,
      orderBy: {
        startAt: "asc",
      },
    });
  }

  const mentor = await prisma.mentor.findUnique({
    where: { userId },
    select: { id: true },
  });

  if (!mentor) {
    throw new Error("Data mahasiswa atau pendamping tidak ditemukan");
  }

  return prisma.assignment.findMany({
    where: {
      mentorId: mentor.id,
      status: {
        not: "UNFULFILLED",
      },
    },
    include: includeDetails,
    orderBy: {
      startAt: "asc",
    },
  });
}

// ======================================================
// MONITORING PENUGASAN ADMIN
// ======================================================

export async function getAssignmentsForMonitoring() {
  return prisma.assignment.findMany({
    include: {
      student: {
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
            },
          },
        },
      },
      mentor: {
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
            },
          },
        },
      },
      attendance: true,
      permission: true,
    },
    orderBy: {
      startAt: "desc",
    },
  });
}

// ======================================================
// DAFTAR PENUGASAN MILIK PENDAMPING
// ======================================================

export async function getAssignmentsForMentor(userId: number) {
  const mentor = await prisma.mentor.findUnique({
    where: { userId },
    select: {
      id: true,
    },
  });

  if (!mentor) {
    throw new Error("Data pendamping tidak ditemukan");
  }

  return prisma.assignment.findMany({
    where: {
      mentorId: mentor.id,
      status: {
        not: "UNFULFILLED",
      },
    },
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
              photoUrl: true,
            },
          },
        },
      },
    },
    orderBy: {
      startAt: "desc",
    },
  });
}

// ======================================================
// DETAIL PENUGASAN PENDAMPING
// ======================================================

export async function getAssignmentDetailForMentor(
  assignmentId: number,
  userId: number
) {
  const mentor = await prisma.mentor.findUnique({
    where: { userId },
    select: { id: true },
  });

  if (!mentor) {
    throw new Error("Data pendamping tidak ditemukan");
  }

  return prisma.assignment.findFirst({
    where: {
      id: assignmentId,
      mentorId: mentor.id,
      status: {
        not: "UNFULFILLED",
      },
    },
    include: {
      student: {
        select: {
          id: true,
          studentCode: true,
          department: true,
          disabilityType: true,
          supportNeeds: true,
          user: {
            select: {
              id: true,
              fullName: true,
              phoneNumber: true,
              photoUrl: true,
            },
          },
        },
      },
      attendance: true,
    },
  });
}

// ======================================================
// RIWAYAT PENUGASAN MAHASISWA UNTUK ADMIN
// ======================================================

export async function getStudentAssignmentHistory(studentId: number) {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: { id: true },
  });

  if (!student) {
    throw new Error("Mahasiswa tidak ditemukan");
  }

  return prisma.assignment.findMany({
    where: { studentId },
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
      attendance: true,
    },
    orderBy: {
      startAt: "desc",
    },
  });
}

// ======================================================
// PENDAMPING MENERIMA PENUGASAN
// ======================================================

export async function acceptAssignment(
  assignmentId: number,
  userId: number
) {
  const mentor = await prisma.mentor.findUnique({
    where: {
      userId,
    },
  });

  if (!mentor) {
    throw new Error("Data pendamping tidak ditemukan");
  }

  const assignment = await prisma.assignment.findFirst({
    where: {
      id: assignmentId,
      mentorId: mentor.id,
    },
  });

  if (!assignment) {
    throw new Error("Penugasan tidak ditemukan atau bukan milik Anda");
  }

  if (assignment.status !== "PENDING") {
    throw new Error("Penugasan tidak dapat diterima karena sudah diproses");
  }

  const result = await prisma.assignment.updateMany({
    where: {
      id: assignmentId,
      mentorId: mentor.id,
      status: "PENDING",
    },
    data: {
      status: "ACCEPTED",
      mentorAcceptedAt: new Date(),
      updatedAt: new Date(),
    },
  });

  if (result.count === 0) {
    throw new Error("Penugasan sudah diproses oleh permintaan lain");
  }

  return prisma.assignment.findUnique({
    where: {
      id: assignmentId,
    },
  });
}

// ======================================================
// LEGACY PERMISSION SCHEDULER COMPATIBILITY
// ======================================================

export type ReplacementTransferErrorKind =
  | "CANDIDATE_INVALID"
  | "PROCESS_CHANGED";

export class ReplacementTransferError extends Error {
  constructor(
    public readonly kind: ReplacementTransferErrorKind,
    message: string
  ) {
    super(message);
    this.name = "ReplacementTransferError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Memilih satu kandidat secara acak.
 * Pemilihan kandidat tetap menjadi tanggung jawab Matcher.
 */
export function selectRandomEligibleMentor<T>(
  candidates: T[]
): T | null {
  if (candidates.length === 0) {
    return null;
  }

  const randomIndex = Math.floor(
    Math.random() * candidates.length
  );

  return candidates[randomIndex] ?? null;
}

// ======================================================
// LEGACY PERMISSION TRANSFER
// Khusus Permission berstatus PENDING
// ======================================================

export async function transferAssignmentToReplacement(
  permissionId: number,
  replacementMentorId: number,
  processToken: string
) {
  if (
    !Number.isInteger(permissionId) ||
    permissionId <= 0 ||
    !Number.isInteger(replacementMentorId) ||
    replacementMentorId <= 0 ||
    !processToken
  ) {
    throw new Error(
      "ID pengajuan izin, Pendamping pengganti, atau token tidak valid"
    );
  }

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

      if (!permission || permission.status !== "PENDING") {
        throw new ReplacementTransferError(
          "PROCESS_CHANGED",
          "Pengajuan izin tidak ditemukan atau sudah diproses"
        );
      }

      if (
        permission.processStatus !== "FINALIZING" ||
        permission.processToken !== processToken ||
        !permission.assignmentId ||
        !permission.assignment
      ) {
        throw new ReplacementTransferError(
          "PROCESS_CHANGED",
          "Token atau status proses Permission sudah berubah"
        );
      }

      const assignment = permission.assignment;
      const originalMentor = permission.mentor;

      if (
        assignment.mentorId !== originalMentor.id ||
        !["PENDING", "ACCEPTED", "ONGOING"].includes(
          assignment.status
        )
      ) {
        throw new ReplacementTransferError(
          "PROCESS_CHANGED",
          "Assignment sudah berubah atau tidak dapat dialihkan"
        );
      }

      // Jangan mengambil Assignment yang sedang dikelola
      // Replacement Orchestrator baru.
      if (
        assignment.replacementOwnerProcessId !== null ||
        assignment.replacementLockToken !== null ||
        assignment.replacementLockUntil !== null
      ) {
        throw new ReplacementTransferError(
          "PROCESS_CHANGED",
          "Assignment sedang dikunci oleh ReplacementProcess lain"
        );
      }

      if (replacementMentorId === originalMentor.id) {
        throw new ReplacementTransferError(
          "CANDIDATE_INVALID",
          "Pendamping pengganti tidak boleh sama dengan Pendamping asal"
        );
      }

      const replacementMentor = await tx.mentor.findUnique({
        where: {
          id: replacementMentorId,
        },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
            },
          },
        },
      });

      if (!replacementMentor) {
        throw new ReplacementTransferError(
          "CANDIDATE_INVALID",
          "Pendamping pengganti tidak ditemukan"
        );
      }

      // Pastikan kandidat belum pernah dicoba
      // dalam siklus Permission legacy ini.
      const previousAttempt =
        await tx.replacementattempt.findFirst({
          where: {
            permissionId,
            mentorId: replacementMentorId,
          },
          select: {
            id: true,
          },
        });

      if (previousAttempt) {
        throw new ReplacementTransferError(
          "CANDIDATE_INVALID",
          "Pendamping ini sudah pernah dicoba"
        );
      }

      // Validasi jadwal kuliah.
      const classSchedules = await tx.classschedule.findMany({
        where: {
          userId: replacementMentor.user.id,
        },
        select: {
          dayOfWeek: true,
          startTime: true,
          endTime: true,
        },
      });

      const dayOfWeek = getJakartaDayOfWeek(
        assignment.startAt
      );

      const requestedStart = getJakartaMinutesOfDay(
        assignment.startAt
      );

      const requestedEnd = getJakartaMinutesOfDay(
        assignment.endAt
      );

      const classConflict = classSchedules.some(
        (schedule) => {
          if (schedule.dayOfWeek !== dayOfWeek) {
            return false;
          }

          const [startHour, startMinute] =
            schedule.startTime.split(":").map(Number);

          const [endHour, endMinute] =
            schedule.endTime.split(":").map(Number);

          const classStart =
            startHour * 60 + startMinute;

          const classEnd =
            endHour * 60 + endMinute;

          return (
            requestedStart < classEnd &&
            requestedEnd > classStart
          );
        }
      );

      if (classConflict) {
        throw new ReplacementTransferError(
          "CANDIDATE_INVALID",
          "Pendamping pengganti memiliki jadwal kuliah yang bentrok"
        );
      }

      // Validasi Assignment aktif lainnya.
      const assignmentConflict =
        await tx.assignment.findFirst({
          where: {
            mentorId: replacementMentorId,
            id: {
              not: assignment.id,
            },
            status: {
              in: ["PENDING", "ACCEPTED", "ONGOING"],
            },
            startAt: {
              lt: assignment.endAt,
            },
            endAt: {
              gt: assignment.startAt,
            },
          },
          select: {
            id: true,
          },
        });

      if (assignmentConflict) {
        throw new ReplacementTransferError(
          "CANDIDATE_INVALID",
          "Pendamping pengganti memiliki penugasan lain yang bentrok"
        );
      }

      // Validasi pengajuan izin aktif lainnya.
      const permissionConflict =
        await tx.permission.findFirst({
          where: {
            mentorId: replacementMentorId,
            assignmentId: {
              not: null,
            },
            status: {
              in: ["PENDING", "REPLACEMENT_PENDING"],
            },
            startAt: {
              lt: assignment.endAt,
            },
            endAt: {
              gt: assignment.startAt,
            },
          },
          select: {
            id: true,
          },
        });

      if (permissionConflict) {
        throw new ReplacementTransferError(
          "CANDIDATE_INVALID",
          "Pendamping pengganti memiliki pengajuan izin aktif yang bentrok"
        );
      }

      // Jangan menggabungkan Permission legacy dengan
      // ReplacementProcess yang sudah dimiliki Orchestrator.
      const existingReplacementProcess =
        await tx.replacementProcess.findFirst({
          where: {
            OR: [
              {
                permissionId,
              },
              {
                triggerType: "PERMISSION",
                triggerEventId: `PERMISSION:${permissionId}`,
              },
            ],
          },
          select: {
            id: true,
          },
        });

      if (existingReplacementProcess) {
        throw new ReplacementTransferError(
          "PROCESS_CHANGED",
          "Permission sudah memiliki ReplacementProcess"
        );
      }

      const now = new Date();
      const triggerEventId = `PERMISSION:${permissionId}`;

      // Buat catatan ReplacementProcess terminal untuk
      // memenuhi relasi AssignmentMentorHistory.
      // Status REPLACED mencegah Orchestrator mengambilnya.
      const legacyProcess =
        await tx.replacementProcess.create({
          data: {
            assignmentId: assignment.id,
            permissionId,
            triggerType: "PERMISSION",
            triggerEventId,
            status: "REPLACED",
            completedAt: now,
          },
          select: {
            id: true,
          },
        });

      // Finalisasi Permission legacy.
      const permissionUpdate =
        await tx.permission.updateMany({
          where: {
            id: permissionId,
            mentorId: originalMentor.id,
            assignmentId: assignment.id,
            status: "PENDING",
            processStatus: "FINALIZING",
            processToken,
          },
          data: {
            status: "APPROVED",
            processStatus: "COMPLETED",
            processToken: null,
          },
        });

      if (permissionUpdate.count !== 1) {
        throw new ReplacementTransferError(
          "PROCESS_CHANGED",
          "Pengajuan izin sudah diproses oleh proses lain"
        );
      }

      // Transfer Assignment hanya jika belum ada replacement lock.
      const assignmentUpdate =
        await tx.assignment.updateMany({
          where: {
            id: assignment.id,
            mentorId: originalMentor.id,
            status: {
              in: ["PENDING", "ACCEPTED", "ONGOING"],
            },
            replacementOwnerProcessId: null,
            replacementLockToken: null,
            replacementLockUntil: null,
          },
          data: {
            mentorId: replacementMentor.id,
            status: "PENDING",
            mentorAcceptedAt: null,
          },
        });

      if (assignmentUpdate.count !== 1) {
        throw new ReplacementTransferError(
          "PROCESS_CHANGED",
          "Assignment berubah atau sudah dikunci oleh proses lain"
        );
      }

      // Simpan ReplacementAttempt dengan relasi proses baru.
      const replacementAttempt =
        await tx.replacementattempt.create({
          data: {
            assignmentId: assignment.id,
            permissionId: permission.id,
            replacementProcessId: legacyProcess.id,
            mentorId: replacementMentor.id,
            status: "ACCEPTED",
            respondedAt: now,
          },
        });

      // Simpan riwayat perpindahan Pendamping.
      await tx.assignmentMentorHistory.create({
        data: {
          assignmentId: assignment.id,
          oldMentorId: originalMentor.id,
          newMentorId: replacementMentor.id,
          replacementProcessId: legacyProcess.id,
        },
      });

      // Notifikasi untuk Pendamping asal.
      await createNotification(
        {
          userId: originalMentor.user.id,
          title: "Pengajuan Izin Disetujui",
          body:
            "Pengajuan izin Anda telah disetujui. Pendamping pengganti telah ditemukan untuk jadwal tersebut.",
          referenceId: assignment.id,
        },
        tx
      );

      // Notifikasi untuk Pendamping pengganti.
      await createNotification(
        {
          userId: replacementMentor.user.id,
          title: "Penugasan Pengganti Baru",
          body: `Anda resmi menjadi Pendamping pengganti untuk mahasiswa ${assignment.student.user.fullName}.`,
          referenceId: assignment.id,
        },
        tx
      );

      // Notifikasi untuk Mahasiswa.
      await createNotification(
        {
          userId: assignment.student.user.id,
          title: "Pendamping Pengganti Ditemukan",
          body: `Pendamping untuk jadwal Anda telah dialihkan kepada ${replacementMentor.user.fullName}.`,
          referenceId: assignment.id,
        },
        tx
      );

      // Notifikasi Admin.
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

      if (admin) {
        await createNotification(
          {
            userId: admin.id,
            title: "Pendamping Pengganti Ditetapkan",
            body: `Jadwal mahasiswa ${assignment.student.user.fullName} telah dialihkan dari ${originalMentor.user.fullName} kepada ${replacementMentor.user.fullName}.`,
            referenceId: assignment.id,
          },
          tx
        );
      }

      const updatedAssignment =
        await tx.assignment.findUnique({
          where: {
            id: assignment.id,
          },
        });

      const updatedPermission =
        await tx.permission.findUnique({
          where: {
            id: permission.id,
          },
        });

      return {
        assignment: updatedAssignment,
        permission: updatedPermission,
        replacementAttempt,
      };
    },
    {
      isolationLevel:
        Prisma.TransactionIsolationLevel.Serializable,
    }
  );
}
