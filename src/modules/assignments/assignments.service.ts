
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



  // ==========================================
  // DAFTAR PENUGASAN MILIK PENDAMPING
  // ==========================================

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

// ==========================================
// RIWAYAT PENUGASAN MAHASISWA UNTUK ADMIN
// ==========================================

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

// ==========================================
// PENDAMPING MENERIMA PENUGASAN
// ==========================================

// Pendamping mengonfirmasi dimulainya pelaksanaan penugasan.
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

