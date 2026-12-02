
import { prisma } from "../../config/prisma";

// =====================================================
// TYPE FILTER REKAP
// =====================================================

export type RecapSemester = "ODD" | "EVEN";

export interface RecapPeriodFilter {
  semester: RecapSemester;
  month: number;
  // 0 = Semua Minggu, 1–4 = Minggu tertentu.
  week: number;
}

// =====================================================
// HELPER PERHITUNGAN REKAP
// =====================================================

const completedAssignmentFilter = {
  status: "COMPLETED" as const,
  attendance: {
    isNot: null,
  },
};

function calculateDurationMinutes(
  startAt: Date,
  endAt: Date
): number {
  const milliseconds = endAt.getTime() - startAt.getTime();
  return Math.max(0, milliseconds / (1000 * 60));
}

function roundHours(minutes: number): number {
  return Number((minutes / 60).toFixed(2));
}

function getAcademicYearStart(): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date());

  const year = Number(
    parts.find((part) => part.type === "year")?.value
  );

  const month = Number(
    parts.find((part) => part.type === "month")?.value
  );

  return month >= 8 ? year : year - 1;
}

// Menghitung rentang satu bulan dan rentang minggu pilihan.
function getRecapDateRange(filter: RecapPeriodFilter) {
  const { semester, month, week } = filter;

  if (
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12 ||
    !Number.isInteger(week) ||
    week < 0 ||
    week > 4
  ) {
    throw new Error("Filter bulan atau minggu tidak valid.");
  }

  if (semester !== "ODD" && semester !== "EVEN") {
    throw new Error("Filter semester tidak valid.");
  }

  const academicYearStart = getAcademicYearStart();

  const validMonths =
    semester === "ODD"
      ? [8, 9, 10, 11, 12, 1]
      : [2, 3, 4, 5, 6, 7];

  if (!validMonths.includes(month)) {
    throw new Error(
      "Bulan tidak sesuai dengan semester yang dipilih."
    );
  }

  const year =
    semester === "ODD" && month >= 8
      ? academicYearStart
      : academicYearStart + 1;

  const monthStart = new Date(
    Date.UTC(year, month - 1, 1, -7)
  );

  const monthEnd = new Date(
    Date.UTC(year, month, 1, -7)
  );

  if (week === 0) {
    return {
      monthStart,
      monthEnd,
      startAt: monthStart,
      endAt: monthEnd,
    };
  }

  const totalDays = new Date(
    Date.UTC(year, month, 0)
  ).getUTCDate();

  const startDay = (week - 1) * 7 + 1;
  const endDay = week === 4 ? totalDays : week * 7;

  const startAt = new Date(
    Date.UTC(year, month - 1, startDay, -7)
  );

  const endAt = new Date(
    Date.UTC(year, month - 1, endDay + 1, -7)
  );

  return {
    monthStart,
    monthEnd,
    startAt,
    endAt,
  };
}

// =====================================================
// 1. DAFTAR REKAP SELURUH VOLUNTEER (ADMIN)
// =====================================================

export async function getAllVolunteerRecaps(
  filter: RecapPeriodFilter
) {
  const {
    monthStart,
    monthEnd,
    startAt,
    endAt,
  } = getRecapDateRange(filter);

  const mentors = await prisma.mentor.findMany({
    select: {
      id: true,
      userId: true,
      studentCode: true,
      department: true,
      user: {
        select: {
          fullName: true,
          email: true,
          photoUrl: true,
        },
      },

      assignment: {
        where: {
          ...completedAssignmentFilter,
          startAt: {
            gte: monthStart,
            lt: monthEnd,
          },
        },

        select: {
          startAt: true,
          endAt: true,
        },
      },
    },
  });

  let totalMonthActivities = 0;
  let totalWeekActivities = 0;

  const data = mentors.map((mentor) => {

    const monthAssignments = mentor.assignment;

    const selectedAssignments = monthAssignments.filter(
      (assignment) =>
        assignment.startAt >= startAt &&
        assignment.startAt < endAt
    );

    totalMonthActivities += monthAssignments.length;
    totalWeekActivities += selectedAssignments.length;

    const totalMinutes = selectedAssignments.reduce(

      (sum, assignment) =>
        sum +
        calculateDurationMinutes(
          assignment.startAt,
          assignment.endAt
        ),
      0
    );

    return {
      mentorId: mentor.id,
      userId: mentor.userId,
      nim: mentor.studentCode,
      fullName: mentor.user.fullName,
      email: mentor.user.email,
      photoUrl: mentor.user.photoUrl,
      department: mentor.department,
      totalActivities: selectedAssignments.length,
      totalHours: roundHours(totalMinutes),
    };
  });

  const filteredData = data.filter(
    (mentor) => mentor.totalActivities > 0
  );

  filteredData.sort(
    (a, b) => b.totalHours - a.totalHours
  );

  return {
    totalVolunteers: filteredData.length,
    totalMonthActivities,
    totalWeekActivities,
    volunteers: filteredData,
  };
}

// =====================================================
// 2. DETAIL REKAP DAN AKTIVITAS SATU VOLUNTEER
// =====================================================

export async function getVolunteerRecapById(
  mentorId: number
) {
  const mentor = await prisma.mentor.findUnique({
    where: {
      id: mentorId,
    },
    select: {
      id: true,
      userId: true,
      studentCode: true,
      department: true,
      skills: true,
      user: {
        select: {
          fullName: true,
          email: true,
          photoUrl: true,
        },
      },

      // Relasi sesuai schema Prisma
      assignment: {
        where: completedAssignmentFilter,
        orderBy: {
          startAt: "desc",
        },
        select: {
          id: true,
          startAt: true,
          endAt: true,
          location: true,
          status: true,
          student: {
            select: {
              id: true,
              user: {
                select: {
                  fullName: true,
                },
              },
            },
          },
          attendance: {
            select: {
              confirmedAt: true,
              notes: true,
            },
          },
        },
      },
    },
  });

  if (!mentor) {
    return null;
  }

  // Mengolah daftar aktivitas pendamping.
  const activities = mentor.assignment.map(
    (assignment) => {
      const durationMinutes = calculateDurationMinutes(
        assignment.startAt,
        assignment.endAt
      );

      return {
        assignmentId: assignment.id,
        studentId: assignment.student.id,
        studentName: assignment.student.user.fullName,
        startAt: assignment.startAt,
        endAt: assignment.endAt,
        location: assignment.location,
        status: assignment.status,
        confirmedAt: assignment.attendance?.confirmedAt,
        notes: assignment.attendance?.notes,
        durationHours: roundHours(durationMinutes),
      };
    }
  );

  // Menghitung total durasi seluruh aktivitas.
  const totalMinutes = mentor.assignment.reduce(
    (sum, assignment) =>
      sum +
      calculateDurationMinutes(
        assignment.startAt,
        assignment.endAt
      ),
    0
  );

  return {
    mentorId: mentor.id,
    userId: mentor.userId,
    nim: mentor.studentCode,
    fullName: mentor.user.fullName,
    email: mentor.user.email,
    photoUrl: mentor.user.photoUrl,
    department: mentor.department,
    skills: mentor.skills,
    totalActivities: activities.length,
    totalHours: roundHours(totalMinutes),
    activities,
  };
}

// =====================================================
// 3. REKAP PRIBADI PENDAMPING (MENTOR)
// =====================================================

export async function getMyVolunteerRecap(
  userId: number
) {
  const mentor = await prisma.mentor.findUnique({
    where: {
      userId,
    },
    select: {
      id: true,
    },
  });

  if (!mentor) {
    return null;
  }

  return getVolunteerRecapById(mentor.id);
}

// =====================================================
// EXPORT SERVICE
// =====================================================

export const recapsService = {
  getAllVolunteerRecaps,
  getVolunteerRecapById,
  getMyVolunteerRecap,
};
