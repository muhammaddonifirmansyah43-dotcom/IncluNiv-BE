
import prisma from "../../config/prisma";
import { user_role } from "../../generated/prisma/client";
import { AppError } from "../../utils/appError";

// ======================================
// PROFIL MAHASISWA
// ======================================

export async function getStudentProfileByUserId(userId: number) {
  const student = await prisma.student.findUnique({
    where: { userId },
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
          email: true,
          phoneNumber: true,
          photoUrl: true,
          createdAt: true,
        },
      },
    },
  });

  if (!student) {
    throw new AppError(404, "Profil mahasiswa tidak ditemukan");
  }

  return {
    userId: student.user.id,
    studentId: student.id,
    fullName: student.user.fullName,
    email: student.user.email,
    phoneNumber: student.user.phoneNumber,
    photoUrl: student.user.photoUrl,
    studentCode: student.studentCode,
    department: student.department,
    disabilityType: student.disabilityType,
    supportNeeds: student.supportNeeds,
    createdAt: student.user.createdAt,
  };
}

// ======================================
// DATA MAHASISWA ADMIN
// ======================================

type StudentRow = {
  id: number;
  studentCode: string | null;
  department: string | null;
  disabilityType: string | null;
  supportNeeds: string | null;
  user: {
    id: number;
    fullName: string;
    email: string;
    phoneNumber: string | null;
    photoUrl: string | null;
    createdAt: Date;
  };
};

const studentAdminSelect = {
  id: true,
  studentCode: true,
  department: true,
  disabilityType: true,
  supportNeeds: true,
  user: {
    select: {
      id: true,
      fullName: true,
      email: true,
      phoneNumber: true,
      photoUrl: true,
      createdAt: true,
    },
  },
} as const;

function mapStudentRow(s: StudentRow) {
  return {
    userId: s.user.id,
    studentId: s.id,
    fullName: s.user.fullName,
    email: s.user.email,
    phoneNumber: s.user.phoneNumber,
    photoUrl: s.user.photoUrl,
    studentCode: s.studentCode,
    department: s.department,
    disabilityType: s.disabilityType,
    supportNeeds: s.supportNeeds,
    createdAt: s.user.createdAt,
  };
}

export async function listStudents(params: {
  page: number;
  limit: number;
  search: string;
}) {
  const { page, limit, search } = params;

  const where = search
    ? { user: { fullName: { contains: search } } }
    : {};

  const [total, rows] = await Promise.all([
    prisma.student.count({ where }),
    prisma.student.findMany({
      where,
      orderBy: { id: "asc" },
      skip: (page - 1) * limit,
      take: limit,
      select: studentAdminSelect,
    }),
  ]);

  return {
    items: rows.map(mapStudentRow),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getStudentDetailById(studentId: number) {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: studentAdminSelect,
  });

  if (!student) {
    throw new AppError(404, "Mahasiswa tidak ditemukan");
  }

  return mapStudentRow(student);
}

// ======================================
// JADWAL KULIAH MAHASISWA
// ======================================

export async function getStudentSchedulesById(studentId: number) {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: {
      id: true,
      userId: true,
    },
  });

  if (!student) {
    throw new AppError(404, "Mahasiswa tidak ditemukan");
  }

  return prisma.classschedule.findMany({
    where: {
      userId: student.userId,
    },
    orderBy: [
      { dayOfWeek: "asc" },
      { startTime: "asc" },
    ],
    select: {
      id: true,
      courseName: true,
      dayOfWeek: true,
      startTime: true,
      endTime: true,
      location: true,
      createdAt: true,
    },
  });
}

// ======================================
// PENGHAPUSAN MAHASISWA DAN PENDAMPING
// ======================================

export async function deleteAdminUser(userId: number) {
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
      },
    });

    if (!user) {
      throw new AppError(404, "Pengguna tidak ditemukan");
    }

    if (user.role === user_role.ADMIN) {
      throw new AppError(403, "Akun admin tidak dapat dihapus");
    }

    // ----------------------------------
    // PENGHAPUSAN MAHASISWA
    // ----------------------------------

    if (user.role === user_role.STUDENT) {
      const student = await tx.student.findUnique({
        where: { userId },
        select: { id: true },
      });

      if (!student) {
        throw new AppError(404, "Profil mahasiswa tidak ditemukan");
      }

      const assignments = await tx.assignment.findMany({
        where: { studentId: student.id },
        select: { id: true },
      });

      const assignmentIds = assignments.map(
        (assignment) => assignment.id
      );

      if (assignmentIds.length > 0) {
        await tx.attendance.deleteMany({
          where: {
            assignmentId: { in: assignmentIds },
          },
        });

        await tx.permission.deleteMany({
          where: {
            assignmentId: { in: assignmentIds },
          },
        });

        await tx.assignment.deleteMany({
          where: {
            id: { in: assignmentIds },
          },
        });
      }

      await tx.classschedule.deleteMany({
        where: { userId },
      });

      await tx.notification.deleteMany({
        where: { userId },
      });

      await tx.student.delete({
        where: { id: student.id },
      });
    }

    // ----------------------------------
    // PENGHAPUSAN PENDAMPING
    // ----------------------------------

    else if (user.role === user_role.MENTOR) {
      const mentor = await tx.mentor.findUnique({
        where: { userId },
        select: { id: true },
      });

      if (!mentor) {
        throw new AppError(404, "Profil pendamping tidak ditemukan");
      }

      const assignments = await tx.assignment.findMany({
        where: { mentorId: mentor.id },
        select: { id: true },
      });

      const assignmentIds = assignments.map(
        (assignment) => assignment.id
      );

      if (assignmentIds.length > 0) {
        await tx.attendance.deleteMany({
          where: {
            assignmentId: { in: assignmentIds },
          },
        });
      }

      // Hapus seluruh permission milik pendamping.
      await tx.permission.deleteMany({
        where: { mentorId: mentor.id },
      });

      if (assignmentIds.length > 0) {
        await tx.assignment.deleteMany({
          where: {
            id: { in: assignmentIds },
          },
        });
      }

      await tx.classschedule.deleteMany({
        where: { userId },
      });

      await tx.notification.deleteMany({
        where: { userId },
      });

      await tx.mentor.delete({
        where: { id: mentor.id },
      });
    }

    else {
      throw new AppError(400, "Role pengguna tidak dikenali");
    }

    // ----------------------------------
    // HAPUS AKUN USER
    // ----------------------------------

    await tx.user.delete({
      where: { id: userId },
    });

    return {
      userId,
      role: user.role,
    };
  });
}
