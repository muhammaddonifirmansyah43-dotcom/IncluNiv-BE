import { prisma } from "../../config/prisma";
import { Prisma } from "../../generated/prisma/client";
import { createNotification } from "../notifications/notifications.service";
import {
  getJakartaDateTimeParts,
  getJakartaDayOfWeek,
  getJakartaMinutesOfDay,
} from "../../utils/dateTime";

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

  const classScheduleConflict =
    mentor.user.classschedule.some((schedule) => {
      if (schedule.dayOfWeek !== dayOfWeek) {
        return false;
      }

      const requestedStart = getJakartaMinutesOfDay(startAt);
      const requestedEnd = getJakartaMinutesOfDay(endAt);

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

// Mengambil penugasan milik mahasiswa atau pendamping yang login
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
    },
    include: includeDetails,
    orderBy: {
      startAt: "asc",
    },
  });
}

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

// Mengambil penugasan Pendamping selain jadwal yang tidak terpenuhi.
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

// Mengambil detail penugasan Pendamping tanpa membocorkan status izin.
export async function getAssignmentDetailForMentor(
  assignmentId: number,
  userId: number
) {
  const mentor = await prisma.mentor.findUnique({
    where: { userId },
    select: {
      id: true,
    },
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

// Pendamping mengonfirmasi dimulainya pelaksanaan penugasan.
export async function acceptAssignment(
  assignmentId: number,
  userId: number
) {
  return prisma.$transaction(async (tx) => {
    const mentor = await tx.mentor.findUnique({
      where: { userId },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
          },
        },
      },
    });

    if (!mentor) {
      throw new Error("Data pendamping tidak ditemukan");
    }

    const assignment = await tx.assignment.findFirst({
      where: {
        id: assignmentId,
        mentorId: mentor.id,
        status: "PENDING",
      },
    });

    if (!assignment) {
      throw new Error(
        "Penugasan tidak ditemukan, bukan milik Anda, atau sudah diproses"
      );
    }

    const nowParts = getJakartaDateTimeParts(new Date());
    const scheduleParts = getJakartaDateTimeParts(assignment.startAt);

    const dateHasPassed =
      scheduleParts.year < nowParts.year ||
      (scheduleParts.year === nowParts.year &&
        scheduleParts.month < nowParts.month) ||
      (scheduleParts.year === nowParts.year &&
        scheduleParts.month === nowParts.month &&
        scheduleParts.day < nowParts.day);

    if (dateHasPassed) {
      throw new Error("Batas waktu persetujuan pendampingan telah berakhir");
    }

    const acceptedAt = new Date();

    const result = await tx.assignment.updateMany({
      where: {
        id: assignmentId,
        mentorId: mentor.id,
        status: "PENDING",
      },
      data: {
        status: "ONGOING",
        mentorAcceptedAt: acceptedAt,
      },
    });

    if (result.count === 0) {
      throw new Error("Penugasan sudah diproses oleh permintaan lain");
    }

    const admin = await tx.user.findFirst({
      where: { role: "ADMIN" },
      select: { id: true },
    });

    if (admin) {
      await createNotification(
        {
          userId: admin.id,
          title: "Pendamping Mulai Bertugas",
          body: `${mentor.user.fullName} telah mengonfirmasi dimulainya pelaksanaan penugasan #${assignment.id}.`,
          referenceId: assignment.id,
        },
        tx
      );
    }

    return tx.assignment.findUnique({
      where: { id: assignmentId },
    });
  });
}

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
  }
}
// Mengalihkan Assignment kepada Pendamping pengganti yang dipilih AI.
export async function transferAssignmentToReplacement(
  permissionId: number,
  replacementMentorId: number,
  processToken: string
) {
  if (
    !Number.isInteger(permissionId) ||
    permissionId <= 0 ||
    !Number.isInteger(replacementMentorId) ||
    replacementMentorId <= 0
  ) {
    throw new Error("ID pengajuan izin atau Pendamping pengganti tidak valid");
  }

  return prisma.$transaction(async (tx) => {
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

    if (!permission) {
      throw new ReplacementTransferError("PROCESS_CHANGED", "Pengajuan izin tidak ditemukan");
    }

    if (permission.status !== "PENDING") {
      throw new ReplacementTransferError("PROCESS_CHANGED", "Pengajuan izin sudah pernah diproses");
    }

    if (permission.processStatus !== "FINALIZING") {
      throw new ReplacementTransferError("PROCESS_CHANGED", "Pengajuan izin belum memasuki tahap finalisasi");
    }

    if (!processToken || permission.processToken !== processToken) {
      throw new ReplacementTransferError("PROCESS_CHANGED", "Token proses sudah tidak dimiliki worker ini");
    }

    if (!permission.assignmentId || !permission.assignment) {
      throw new ReplacementTransferError("PROCESS_CHANGED", "Pengajuan izin tidak memiliki Assignment terkait");
    }

    const assignment = permission.assignment;
    const originalMentor = permission.mentor;

    if (assignment.mentorId !== originalMentor.id) {
      throw new ReplacementTransferError("PROCESS_CHANGED", "Assignment sudah tidak dimiliki Pendamping asal");
    }

    if (!["PENDING", "ACCEPTED", "ONGOING"].includes(assignment.status)) {
      throw new ReplacementTransferError("PROCESS_CHANGED", "Assignment tidak dapat dialihkan karena statusnya tidak valid");
    }

    if (replacementMentorId === originalMentor.id) {
      throw new ReplacementTransferError("CANDIDATE_INVALID", "Pendamping pengganti tidak boleh sama dengan Pendamping asal");
    }

    const replacementMentor = await tx.mentor.findUnique({
      where: { id: replacementMentorId },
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
      throw new ReplacementTransferError("CANDIDATE_INVALID", "Pendamping pengganti tidak ditemukan");
    }

    // Cegah kandidat yang sama dicoba kembali dalam siklus izin ini.
    const previousAttempt = await tx.replacementattempt.findUnique({
      where: {
        permissionId_mentorId: {
          permissionId: permission.id,
          mentorId: replacementMentor.id,
        },
      },
    });

    if (previousAttempt) {
      throw new ReplacementTransferError("CANDIDATE_INVALID", "Pendamping ini sudah pernah dicoba pada siklus izin ini");
    }

    // Periksa jadwal kuliah kandidat.
    const classSchedules = await tx.classschedule.findMany({
      where: { userId: replacementMentor.user.id },
    });

    const dayOfWeek = getJakartaDayOfWeek(assignment.startAt);
    const requestedStart = getJakartaMinutesOfDay(assignment.startAt);
    const requestedEnd = getJakartaMinutesOfDay(assignment.endAt);

    const classConflict = classSchedules.some((schedule) => {
      if (schedule.dayOfWeek !== dayOfWeek) return false;

      const [startHour, startMinute] = schedule.startTime.split(":").map(Number);
      const [endHour, endMinute] = schedule.endTime.split(":").map(Number);
      const classStart = startHour * 60 + startMinute;
      const classEnd = endHour * 60 + endMinute;

      return requestedStart < classEnd && requestedEnd > classStart;
    });

    if (classConflict) {
      throw new ReplacementTransferError("CANDIDATE_INVALID", "Pendamping pengganti memiliki jadwal kuliah yang bentrok");
    }

    // Periksa Assignment aktif lain.
    const assignmentConflict = await tx.assignment.findFirst({
      where: {
        mentorId: replacementMentor.id,
        id: { not: assignment.id },
        status: { in: ["PENDING", "ACCEPTED", "ONGOING"] },
        startAt: { lt: assignment.endAt },
        endAt: { gt: assignment.startAt },
      },
    });

    if (assignmentConflict) {
      throw new ReplacementTransferError("CANDIDATE_INVALID", "Pendamping pengganti memiliki penugasan lain yang bentrok");
    }

    // Periksa izin PENDING kandidat pada waktu yang sama.
    const permissionConflict = await tx.permission.findFirst({
      where: {
        mentorId: replacementMentor.id,
        assignmentId: { not: null },
        status: "PENDING",
        startAt: { lt: assignment.endAt },
        endAt: { gt: assignment.startAt },
      },
    });

    if (permissionConflict) {
      throw new ReplacementTransferError("CANDIDATE_INVALID", "Pendamping pengganti memiliki pengajuan izin lain yang masih diproses");
    }
    const permissionUpdate = await tx.permission.updateMany({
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

    if (permissionUpdate.count === 0) {
      throw new ReplacementTransferError("PROCESS_CHANGED", "Pengajuan izin sudah diproses oleh proses lain");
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
        mentorId: replacementMentor.id,
        status: "PENDING",
        mentorAcceptedAt: null,
      },
    });

    if (assignmentUpdate.count === 0) {
      throw new ReplacementTransferError("PROCESS_CHANGED", "Assignment sudah berubah atau dialihkan oleh proses lain");
    }

    // Pendamping sudah resmi ditetapkan sebagai pengganti.
    const replacementAttempt = await tx.replacementattempt.create({
      data: {
        assignmentId: assignment.id,
        permissionId: permission.id,
        mentorId: replacementMentor.id,
        status: "ACCEPTED",
        respondedAt: new Date(),
      },
    });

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

    await createNotification(
      {
        userId: replacementMentor.user.id,
        title: "Penugasan Pengganti Baru",
        body: `Anda resmi menjadi Pendamping pengganti untuk mahasiswa ${assignment.student.user.fullName}. Klik Setujui Pendampingan saat siap memulai pelaksanaan.`,
        referenceId: assignment.id,
      },
      tx
    );

    await createNotification(
      {
        userId: assignment.student.user.id,
        title: "Pendamping Pengganti Ditemukan",
        body: `Pendamping untuk jadwal Anda telah dialihkan kepada ${replacementMentor.user.fullName}.`,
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
          title: "Pendamping Pengganti Ditetapkan",
          body: `Jadwal mahasiswa ${assignment.student.user.fullName} telah dialihkan dari ${originalMentor.user.fullName} kepada ${replacementMentor.user.fullName}.`,
          referenceId: assignment.id,
        },
        tx
      );
    }

    const updatedAssignment = await tx.assignment.findUnique({
      where: { id: assignment.id },
    });

    const updatedPermission = await tx.permission.findUnique({
      where: { id: permission.id },
    });

    return {
      assignment: updatedAssignment,
      permission: updatedPermission,
      replacementAttempt,
    };
  }, {
    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  });

}

// Memilih satu Pendamping secara acak dari kandidat yang tersedia.
export function selectRandomEligibleMentor<T>(
  candidates: T[]
): T | null {
  if (candidates.length === 0) {
    return null;
  }

  const randomIndex = Math.floor(Math.random() * candidates.length);

  return candidates[randomIndex];
}
}
