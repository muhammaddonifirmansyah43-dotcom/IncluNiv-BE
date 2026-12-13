
import { prisma } from "../../config/prisma";
import { Prisma } from "../../generated/prisma/client";
import {
  getJakartaDayOfWeek,
  getJakartaMinutesOfDay,
} from "../../utils/dateTime";

// ======================================================
// TYPES
// ======================================================

type ReplacementProcessLockInput = {
  replacementProcessId: string;
  processLockToken: string;
};

type GetEligibleMentorCandidatesInput =
  ReplacementProcessLockInput & {
    replacementLockToken: string;
    assignmentId: number;
    candidateMentorIds: number[];
    excludedMentorIds: number[];
  };

export type MentorCandidate = {
  mentorId: number;
  userId: number;
  fullName: string;
};

// ======================================================
// INTERNAL LOCK VALIDATION
// ======================================================

/**
 * Mengambil ReplacementProcess sekaligus memvalidasi
 * kepemilikan processLockToken.
 *
 * Proses harus berstatus PROCESSING dan lock belum kedaluwarsa.
 */
async function getLockedReplacementProcess(
  tx: Prisma.TransactionClient,
  input: ReplacementProcessLockInput
) {
  const process = await tx.replacementProcess.findUnique({
    where: {
      id: input.replacementProcessId,
    },
    select: {
      id: true,
      status: true,
      processLockToken: true,
      processLockUntil: true,

      assignment: {
        select: {
          id: true,
          mentorId: true,
          startAt: true,
          endAt: true,
          replacementOwnerProcessId: true,
          replacementLockToken: true,
          replacementLockUntil: true,
        },
      },

      candidateSnapshot: {
        select: {
          createdAt: true,
          candidates: {
            select: {
              mentorId: true,
              position: true,
            },
            orderBy: {
              position: "asc",
            },
          },
        },
      },
    },
  });

  if (!process) {
    throw new Error("REPLACEMENT_PROCESS_NOT_FOUND");
  }

  const now = new Date();

  if (
    process.status !== "PROCESSING" ||
    !input.processLockToken ||
    process.processLockToken !== input.processLockToken ||
    !process.processLockUntil ||
    process.processLockUntil <= now
  ) {
    throw new Error("REPLACEMENT_PROCESS_LOCK_LOST");
  }

  return process;
}

// ======================================================
// 1. SAVE INITIAL CANDIDATE SNAPSHOT
// ======================================================

/**
 * Membuat Candidate Snapshot secara permanen untuk satu
 * ReplacementProcess.
 *
 * Ketentuan:
 * - Semua mentor terdaftar menjadi kandidat awal.
 * - Mentor yang sedang digantikan dikecualikan.
 * - Tidak menggunakan filter active/inactive.
 * - Snapshot hanya dibuat satu kali.
 * - Snapshot tetap dibuat meskipun kandidat kosong.
 */
export async function saveInitialCandidateSnapshot(
  input: ReplacementProcessLockInput
): Promise<number[]> {
  if (
    !input.replacementProcessId ||
    !input.processLockToken
  ) {
    throw new Error("INVALID_REPLACEMENT_PROCESS_LOCK_INPUT");
  }

  return prisma.$transaction(
    async (tx) => {
      const process = await getLockedReplacementProcess(
        tx,
        input
      );

      // Snapshot sudah tersedia, gunakan snapshot yang sama.
      if (process.candidateSnapshot) {
        return process.candidateSnapshot.candidates.map(
          (candidate) => candidate.mentorId
        );
      }

      // Ambil seluruh mentor selain mentor yang sedang digantikan.
      const mentorWhere =
        process.assignment.mentorId === null
          ? {}
          : {
              id: {
                not: process.assignment.mentorId,
              },
            };

      const mentors = await tx.mentor.findMany({
        where: mentorWhere,
        select: {
          id: true,
        },
        orderBy: {
          id: "asc",
        },
      });

      // Buat header terlebih dahulu agar snapshot tetap tersimpan
      // meskipun tidak ada satu pun kandidat.
      await tx.replacementProcessCandidateSnapshot.create({
        data: {
          replacementProcessId: process.id,
        },
      });

      // Simpan detail kandidat jika tersedia.
      if (mentors.length > 0) {
        await tx.replacementProcessCandidate.createMany({
          data: mentors.map((mentor, position) => ({
            replacementProcessId: process.id,
            mentorId: mentor.id,
            position,
          })),
        });
      }

      return mentors.map((mentor) => mentor.id);
    },
    {
      isolationLevel:
        Prisma.TransactionIsolationLevel.Serializable,
    }
  );
}

// ======================================================
// 2. GET ATTEMPTED MENTOR IDS
// ======================================================

/**
 * Mengambil mentor yang sudah memiliki attempt REJECTED
 * pada ReplacementProcess yang sedang diproses.
 *
 * Attempt dari ReplacementProcess lain tidak dikecualikan.
 * SERIALIZATION_CONFLICT bukan status REJECTED.
 */
export async function getAttemptedMentorIds(
  input: ReplacementProcessLockInput
): Promise<number[]> {
  if (
    !input.replacementProcessId ||
    !input.processLockToken
  ) {
    throw new Error("INVALID_REPLACEMENT_PROCESS_LOCK_INPUT");
  }

  return prisma.$transaction(async (tx) => {
    await getLockedReplacementProcess(tx, input);

    const attempts = await tx.replacementattempt.findMany({
      where: {
        replacementProcessId: input.replacementProcessId,
        status: "REJECTED",
      },
      select: {
        mentorId: true,
      },
    });

    return [
      ...new Set(
        attempts.map((attempt) => attempt.mentorId)
      ),
    ].sort((a, b) => a - b);
  });
}

// ======================================================
// 3. GET ELIGIBLE MENTOR CANDIDATES
// ======================================================

/**
 * Mengambil kandidat yang memenuhi persyaratan ketersediaan.
 *
 * Ketentuan:
 * - Kandidat wajib berasal dari Candidate Snapshot.
 * - Mentor yang sedang digantikan dikecualikan.
 * - Mentor dalam excludedMentorIds dikecualikan.
 * - Wajib memiliki process lock dan assignment lock yang valid.
 * - Tidak memiliki benturan jadwal kuliah.
 * - Tidak memiliki Assignment aktif yang bentrok.
 * - Tidak melakukan skill matching.
 * - Tidak menggunakan filter active/inactive.
 *
 * Pemilihan acak kandidat merupakan tanggung jawab Matcher.
 */
export async function getEligibleMentorCandidates(
  input: GetEligibleMentorCandidatesInput
): Promise<MentorCandidate[]> {
  if (
    !input.replacementProcessId ||
    !input.processLockToken ||
    !input.replacementLockToken ||
    !Number.isInteger(input.assignmentId) ||
    input.assignmentId <= 0
  ) {
    throw new Error("INVALID_REPLACEMENT_CANDIDATE_INPUT");
  }

  if (
    !input.candidateMentorIds.every(
      (id) => Number.isInteger(id) && id > 0
    ) ||
    !input.excludedMentorIds.every(
      (id) => Number.isInteger(id) && id > 0
    )
  ) {
    throw new Error("INVALID_MENTOR_ID_LIST");
  }

  return prisma.$transaction(
    async (tx) => {
      const process = await getLockedReplacementProcess(
        tx,
        input
      );

      const assignment = process.assignment;
      const now = new Date();

      // Pastikan Assignment merupakan Assignment milik proses ini.
      if (assignment.id !== input.assignmentId) {
        throw new Error("REPLACEMENT_ASSIGNMENT_NOT_FOUND");
      }

      // Validasi assignment replacement lock.
      if (
        assignment.replacementOwnerProcessId !== process.id ||
        assignment.replacementLockToken !==
          input.replacementLockToken ||
        !assignment.replacementLockUntil ||
        assignment.replacementLockUntil <= now
      ) {
        throw new Error("REPLACEMENT_ASSIGNMENT_LOCK_LOST");
      }

      if (!process.candidateSnapshot) {
        throw new Error(
          "REPLACEMENT_CANDIDATE_SNAPSHOT_NOT_FOUND"
        );
      }

      // Daftar mentor yang tercatat di snapshot.
      const snapshotIds = new Set(
        process.candidateSnapshot.candidates.map(
          (candidate) => candidate.mentorId
        )
      );

      const excludedIds = new Set(
        input.excludedMentorIds
      );

      // Mentor saat ini juga selalu dikecualikan.
      if (assignment.mentorId !== null) {
        excludedIds.add(assignment.mentorId);
      }

      // Batasi kandidat berdasarkan snapshot.
      const allowedIds = [
        ...new Set(input.candidateMentorIds),
      ].filter(
        (mentorId) =>
          snapshotIds.has(mentorId) &&
          !excludedIds.has(mentorId)
      );

      if (allowedIds.length === 0) {
        return [];
      }

      // Ambil mentor beserta jadwal kuliah.
      const mentors = await tx.mentor.findMany({
        where: {
          id: {
            in: allowedIds,
          },
        },
        select: {
          id: true,
          user: {
            select: {
              id: true,
              fullName: true,
              classschedule: {
                select: {
                  dayOfWeek: true,
                  startTime: true,
                  endTime: true,
                },
              },
            },
          },
        },
        orderBy: {
          id: "asc",
        },
      });

      // Waktu permintaan menggunakan Asia/Jakarta.
      const dayOfWeek = getJakartaDayOfWeek(
        assignment.startAt
      );

      const requestedStart = getJakartaMinutesOfDay(
        assignment.startAt
      );

      const requestedEnd = getJakartaMinutesOfDay(
        assignment.endAt
      );

      // ------------------------------------------
      // PERIKSA BENTROK JADWAL KULIAH
      // ------------------------------------------

      const mentorsWithoutClassConflict = mentors.filter(
        (mentor) => {
          return !mentor.user.classschedule.some(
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
        }
      );

      if (mentorsWithoutClassConflict.length === 0) {
        return [];
      }

      // ------------------------------------------
      // PERIKSA BENTROK ASSIGNMENT AKTIF
      // ------------------------------------------

      const remainingMentorIds =
        mentorsWithoutClassConflict.map(
          (mentor) => mentor.id
        );

      const conflictingAssignments =
        await tx.assignment.findMany({
          where: {
            mentorId: {
              in: remainingMentorIds,
            },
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
            mentorId: true,
          },
        });

      const conflictingMentorIds = new Set(
        conflictingAssignments
          .map((item) => item.mentorId)
          .filter(
            (id): id is number => id !== null
          )
      );

      // ------------------------------------------
      // HASIL KANDIDAT
      // ------------------------------------------

      return mentorsWithoutClassConflict
        .filter(
          (mentor) =>
            !conflictingMentorIds.has(mentor.id)
        )
        .map((mentor) => ({
          mentorId: mentor.id,
          userId: mentor.user.id,
          fullName: mentor.user.fullName,
        }));
    },
    {
      isolationLevel:
        Prisma.TransactionIsolationLevel.Serializable,
    }
  );
}
