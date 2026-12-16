
import { prisma } from "./src/config/prisma";

async function main() {
  // ======================================================
  // 1. MIGRATION HISTORY
  // ======================================================

  console.log("\n========== MIGRATION HISTORY ==========");

  const migrations = await prisma.$queryRaw<
    Array<{
      migration_name: string;
      finished_at: Date | null;
      rolled_back_at: Date | null;
    }>
  >`
    SELECT
      migration_name,
      finished_at,
      rolled_back_at
    FROM _prisma_migrations
    ORDER BY started_at
  `;

  console.table(migrations);

  // ======================================================
  // 2. DUPLICATE PERMISSION ASSIGNMENT
  // ======================================================

  console.log("\n========== DUPLICATE PERMISSION ASSIGNMENT ==========");

  const duplicates = await prisma.$queryRaw<
    Array<{
      assignmentId: number;
      total: bigint;
    }>
  >`
    SELECT
      assignmentId,
      COUNT(*) AS total
    FROM permission
    WHERE assignmentId IS NOT NULL
    GROUP BY assignmentId
    HAVING COUNT(*) > 1
  `;

  if (duplicates.length === 0) {
    console.log(
      "Tidak ditemukan Permission dengan assignmentId duplikat."
    );
  } else {
    console.table(
      duplicates.map((item) => ({
        assignmentId: item.assignmentId,
        total: Number(item.total),
      }))
    );
  }

  // ======================================================
  // 3. EXISTING DATABASE TABLES
  // ======================================================

  console.log("\n========== EXISTING DATABASE TABLES ==========");

  const tables = await prisma.$queryRaw<
    Array<{ TABLE_NAME: string }>
  >`
    SELECT TABLE_NAME
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
    ORDER BY TABLE_NAME
  `;

  console.table(tables);

  // ======================================================
  // 4. EXISTING DATA COUNTS
  // ======================================================

  console.log("\n========== EXISTING DATA COUNTS ==========");

  const rowCounts = [
    { table: "User", total: await prisma.user.count() },
    { table: "Student", total: await prisma.student.count() },
    { table: "Mentor", total: await prisma.mentor.count() },
    { table: "Assignment", total: await prisma.assignment.count() },
    { table: "Permission", total: await prisma.permission.count() },
    { table: "Notification", total: await prisma.notification.count() },
    { table: "ClassSchedule", total: await prisma.classschedule.count() },
    { table: "Attendance", total: await prisma.attendance.count() },
  ];

  console.table(rowCounts);

  // ======================================================
  // 5. PERMISSION STATUS COUNTS
  // Menggunakan SQL langsung karena processStatus
  // belum tersedia pada database saat ini.
  // ======================================================

  console.log("\n========== PERMISSION STATUS COUNTS ==========");

  const permissionGroups = await prisma.$queryRaw<
    Array<{
      status: string;
      total: bigint;
    }>
  >`
    SELECT
      status,
      COUNT(*) AS total
    FROM permission
    GROUP BY status
    ORDER BY status
  `;

  if (permissionGroups.length === 0) {
    console.log("Belum terdapat data Permission.");
  } else {
    console.table(
      permissionGroups.map((item) => ({
        status: item.status,
        total: Number(item.total),
      }))
    );
  }

  // ======================================================
  // 6. ASSIGNMENT STATUS COUNTS
  // ======================================================

  console.log("\n========== ASSIGNMENT STATUS COUNTS ==========");

  const assignmentGroups = await prisma.$queryRaw<
    Array<{
      status: string;
      total: bigint;
    }>
  >`
    SELECT
      status,
      COUNT(*) AS total
    FROM assignment
    GROUP BY status
    ORDER BY status
  `;

  if (assignmentGroups.length === 0) {
    console.log("Belum terdapat data Assignment.");
  } else {
    console.table(
      assignmentGroups.map((item) => ({
        status: item.status,
        total: Number(item.total),
      }))
    );
  }

  // ======================================================
  // 7. ASSIGNMENT WITHOUT MENTOR
  // ======================================================

  console.log("\n========== ASSIGNMENT WITHOUT MENTOR ==========");

  const assignmentsWithoutMentor =
    await prisma.assignment.count({
      where: {
        mentorId: null,
      },
    });

  console.log(
    "Jumlah Assignment tanpa mentor:",
    assignmentsWithoutMentor
  );

  // ======================================================
  // 8. AUDIT COMPLETED
  // ======================================================

  console.log("\n========== DATABASE AUDIT COMPLETED ==========");
}

main()
  .catch((error) => {
    console.error("\nDatabase audit failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
