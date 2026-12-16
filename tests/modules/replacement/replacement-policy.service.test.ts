
import { describe, expect, it } from "vitest";

import {
  getReplacementAction,
  canAttemptAnotherCandidate,
  decideCandidateFailure,
} from "../../../src/modules/replacement/replacement-policy.service";

describe("Replacement Policy Service", () => {
  describe("getReplacementAction()", () => {
    const startAt = new Date("2026-12-13T10:00:00.000Z");

    it("mengizinkan Matcher sebelum cutoff H-15", () => {
      const result = getReplacementAction({
        startAt,
        now: new Date("2026-12-13T09:44:59.999Z"),
      });

      expect(result).toBe("RUN_MATCHER");
    });

    it("menghentikan Matcher tepat pada cutoff H-15", () => {
      const result = getReplacementAction({
        startAt,
        now: new Date("2026-12-13T09:45:00.000Z"),
      });

      expect(result).toBe("FINALIZE_WITHOUT_REPLACEMENT");
    });

    it("tetap melakukan finalisasi setelah cutoff", () => {
      const result = getReplacementAction({
        startAt,
        now: new Date("2026-12-13T09:50:00.000Z"),
      });

      expect(result).toBe("FINALIZE_WITHOUT_REPLACEMENT");
    });

    it("menolak waktu mulai yang tidak valid", () => {
      expect(() =>
        getReplacementAction({
          startAt: new Date("invalid"),
          now: new Date(),
        })
      ).toThrow("Waktu Replacement tidak valid");
    });

    it("menolak waktu pemeriksaan yang tidak valid", () => {
      expect(() =>
        getReplacementAction({
          startAt,
          now: new Date("invalid"),
        })
      ).toThrow("Waktu Replacement tidak valid");
    });
  });

  describe("canAttemptAnotherCandidate()", () => {
    it("mengizinkan percobaan jika kandidat masih tersedia", () => {
      expect(
        canAttemptAnotherCandidate({
          initialCandidateCount: 4,
          attemptedDistinctCandidateCount: 2,
        })
      ).toBe(true);
    });

    it("mengizinkan percobaan kandidat terakhir", () => {
      expect(
        canAttemptAnotherCandidate({
          initialCandidateCount: 4,
          attemptedDistinctCandidateCount: 3,
        })
      ).toBe(true);
    });

    it("menolak percobaan jika batas kandidat sudah habis", () => {
      expect(
        canAttemptAnotherCandidate({
          initialCandidateCount: 4,
          attemptedDistinctCandidateCount: 4,
        })
      ).toBe(false);
    });

    it("menolak percobaan jika hasil awal tidak memiliki kandidat", () => {
      expect(
        canAttemptAnotherCandidate({
          initialCandidateCount: 0,
          attemptedDistinctCandidateCount: 0,
        })
      ).toBe(false);
    });

    it("menolak jumlah kandidat awal negatif", () => {
      expect(() =>
        canAttemptAnotherCandidate({
          initialCandidateCount: -1,
          attemptedDistinctCandidateCount: 0,
        })
      ).toThrow("Jumlah kandidat awal tidak valid");
    });

    it("menolak jumlah kandidat yang sudah dicoba tidak valid", () => {
      expect(() =>
        canAttemptAnotherCandidate({
          initialCandidateCount: 4,
          attemptedDistinctCandidateCount: -1,
        })
      ).toThrow("Jumlah kandidat yang dicoba tidak valid");
    });
  });

  describe("decideCandidateFailure()", () => {
    it("mengecualikan kandidat yang gagal validasi permanen", () => {
      expect(
        decideCandidateFailure({
          errorCode: "CANDIDATE_INVALID",
          technicalAttemptsUsed: 0,
        })
      ).toBe("EXCLUDE_AND_CONTINUE");
    });

    it("mengulangi kandidat yang sama jika konflik teknis terjadi", () => {
      expect(
        decideCandidateFailure({
          errorCode: "SERIALIZATION_CONFLICT",
          technicalAttemptsUsed: 1,
        })
      ).toBe("RETRY_SAME_CANDIDATE");
    });

    it("mengizinkan percobaan teknis ketiga", () => {
      expect(
        decideCandidateFailure({
          errorCode: "SERIALIZATION_CONFLICT",
          technicalAttemptsUsed: 2,
        })
      ).toBe("RETRY_SAME_CANDIDATE");
    });

    it("menjadwalkan recovery setelah tiga percobaan teknis gagal", () => {
      expect(
        decideCandidateFailure({
          errorCode: "SERIALIZATION_CONFLICT",
          technicalAttemptsUsed: 3,
        })
      ).toBe("SCHEDULE_TECHNICAL_RECOVERY");
    });

    it("meneruskan error yang tidak dikenal", () => {
      expect(
        decideCandidateFailure({
          errorCode: "PROCESS_NOT_FOUND",
          technicalAttemptsUsed: 0,
        })
      ).toBe("PROPAGATE_ERROR");
    });

    it("menolak jumlah percobaan teknis yang melebihi batas", () => {
      expect(() =>
        decideCandidateFailure({
          errorCode: "SERIALIZATION_CONFLICT",
          technicalAttemptsUsed: 4,
        })
      ).toThrow("Jumlah percobaan teknis tidak valid");
    });
  });
});
