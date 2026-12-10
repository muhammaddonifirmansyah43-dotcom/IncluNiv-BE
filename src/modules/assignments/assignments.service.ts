
import { prisma } from "../../config/prisma";

// ==========================================
// MENGHITUNG KECOCOKAN KETERAMPILAN MENTOR
// ==========================================

function calculateSkillMatch(
  supportNeeds: string | null,
  mentorSkills: string | null
) {
  const stopWords = new Set([
    "dan",
    "atau",
    "dengan",
    "untuk",
    "pada",
    "dalam",
    "yang",
    "mahasiswa",
    "disabilitas",
    "pendampingan",
    "pendamping",
    "kebutuhan",
    "bantuan",
  ]);

  const tokenize = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(
        (word) =>
          word.length > 1 &&
          !stopWords.has(word)
      );

  const needs = [
    ...new Set(tokenize(supportNeeds ?? "")),
  ];

  const skills = new Set(
    tokenize(mentorSkills ?? "")
  );

  const matchedSkills = needs.filter(
    (skill) => skills.has(skill)
  );

  const score =
    needs.length > 0
      ? Math.round(
          (matchedSkills.length / needs.length) * 100
        )
      : 0;

  return {
    score,
    matchedSkills,
  };
}

// ==========================================
// MENGAMBIL DATA MAHASISWA UNTUK PENUGASAN
// ==========================================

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

// ==========================================
// MENGAMBIL DATA PENDAMPING UNTUK PENUGASAN
// ==========================================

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

// ==========================================
// CEK KETERSEDIAAN PENDAMPING
// ==========================================

export async function getMentorAvailability(
  mentorId: number,
  startAt: Date,
  endAt: Date
) {
  // Validasi rentang waktu
  if (
    Number.isNaN(startAt.getTime()) ||
    Number.isNaN(endAt.getTime()) ||
    startAt >= endAt
  ) {
    throw new Error(
      "Rentang waktu pendampingan tidak valid"
    );
  }

  // Mengambil data pendamping beserta jadwal kuliah
  const mentor = await prisma.mentor.findUnique({
    where: {
      id: mentorId,
    },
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

  const dayOfWeek = startAt.getDay();

  const requestedStart =
    startAt.getHours() * 60 +
    startAt.getMinutes();

  const requestedEnd =
    endAt.getHours() * 60 +
    endAt.getMinutes();

  // ========================================
  // CEK BENTROK DENGAN JADWAL KULIAH
  // ========================================

  const classscheduleConflict =
    mentor.user.classschedule.some((schedule) => {
      if (schedule.dayOfWeek !== dayOfWeek) {
        return false;
      }

      const classStart = schedule.startTime
        .split(":")
        .map(Number);

      const classEnd = schedule.endTime
        .split(":")
        .map(Number);

      const classStartMinutes =
        classStart[0] * 60 + classStart[1];

      const classEndMinutes =
        classEnd[0] * 60 + classEnd[1];

      return (
        requestedStart < classEndMinutes &&
        requestedEnd > classStartMinutes
      );
    });

  if (classscheduleConflict) {
    return {
      available: false,
      reason:
        "Pendamping memiliki jadwal kuliah pada waktu tersebut",
    };
  }

  // ========================================
  // CEK BENTROK DENGAN PENUGASAN LAIN
  // ========================================

  const assignmentConflict =
    await prisma.assignment.findFirst({
      where: {
        mentorId,
        status: {
          in: [
            "PENDING",
            "ACCEPTED",
            "ONGOING",
          ],
        },
        startAt: {
          lt: endAt,
        },
        endAt: {
          gt: startAt,
        },
      },
    });

  if (assignmentConflict) {
    return {
      available: false,
      reason:
        "Pendamping memiliki penugasan lain pada waktu tersebut",
    };
  }

  // ========================================
  // CEK BENTROK DENGAN PENGAJUAN IZIN
  // ========================================

  const permissionConflict =
    await prisma.permission.findFirst({
      where: {
        mentorId,
        status: {
          in: [
            "PENDING",
            "APPROVED",
          ],
        },
        startAt: {
          lt: endAt,
        },
        endAt: {
          gt: startAt,
        },
      },
    });

  if (permissionConflict) {
    return {
      available: false,
      reason:
        "Pendamping memiliki pengajuan izin pada waktu tersebut",
    };
  }

  // Jika tidak ada jadwal yang bertabrakan
  return {
    available: true,
    reason:
      "Pendamping tersedia pada waktu tersebut",
  };
}

// ==========================================
// MENCARI PENDAMPING YANG SESUAI
// DENGAN KEBUTUHAN MAHASISWA
// ==========================================

export async function getEligibleMentorsForStudent(
  studentId: number,
  startAt: Date,
  endAt: Date
) {
  // Validasi waktu pendampingan
  if (
    Number.isNaN(startAt.getTime()) ||
    Number.isNaN(endAt.getTime()) ||
    startAt >= endAt
  ) {
    throw new Error(
      "Rentang waktu pendampingan tidak valid"
    );
  }

  // Mengambil data mahasiswa
  const student = await prisma.student.findUnique({
    where: {
      id: studentId,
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

  if (!student) {
    throw new Error("Mahasiswa tidak ditemukan");
  }

  // ========================================
  // MENGAMBIL JADWAL KULIAH MAHASISWA
  // ========================================

  const studentSchedules =
    await prisma.classschedule.findMany({
      where: {
        userId: student.userId,
      },
    });

  const dayOfWeek = startAt.getDay();

  const requestedStart =
    startAt.getHours() * 60 +
    startAt.getMinutes();

  const requestedEnd =
    endAt.getHours() * 60 +
    endAt.getMinutes();

  // ========================================
  // CEK BENTROK JADWAL MAHASISWA
  // ========================================

  const studentScheduleConflict =
    studentSchedules.some((schedule) => {
      if (schedule.dayOfWeek !== dayOfWeek) {
        return false;
      }

      const classStart = schedule.startTime
        .split(":")
        .map(Number);

      const classEnd = schedule.endTime
        .split(":")
        .map(Number);

      const classStartMinutes =
        classStart[0] * 60 + classStart[1];

      const classEndMinutes =
        classEnd[0] * 60 + classEnd[1];

      return (
        requestedStart < classEndMinutes &&
        requestedEnd > classStartMinutes
      );
    });

  if (studentScheduleConflict) {
    return {
      student: {
        id: student.id,
        fullName: student.user.fullName,
        supportNeeds: student.supportNeeds,
      },
      candidates: [],
      reason:
        "Mahasiswa memiliki jadwal kuliah pada waktu tersebut",
    };
  }

  const mentors = await getMentorsForAssignment();

  const candidates = await Promise.all(
    mentors.map(async (mentor) => {
      const availability =
        await getMentorAvailability(
          mentor.id,
          startAt,
          endAt
        );

      const skillMatch = calculateSkillMatch(
        student.supportNeeds,
        mentor.skills
      );

      return {
        mentor,
        available: availability.available,
        reason: availability.reason,
        skillMatchScore: skillMatch.score,
        matchedSkills: skillMatch.matchedSkills,
      };
    })
  );

  const eligibleCandidates = candidates
    .filter(
      (candidate) => candidate.available
    )
    .sort(
      (a, b) =>
        b.skillMatchScore -
        a.skillMatchScore
    );

  return {
    student: {
      id: student.id,
      fullName: student.user.fullName,
      supportNeeds: student.supportNeeds,
    },
    candidates: eligibleCandidates,
    reason:
      "Pemeriksaan ketersediaan dan kecocokan keterampilan mentor selesai",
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
    permissions: true,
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

      // Relasi sesuai schema Prisma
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

// ==========================================
// DETAIL PENUGASAN MILIK PENDAMPING
// ==========================================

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
      permission: {
        orderBy: {
          createdAt: "desc",
        },
      },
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
