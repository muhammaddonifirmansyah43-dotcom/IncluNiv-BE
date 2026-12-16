import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

const { schedulesServiceMock } = vi.hoisted(() => ({
  schedulesServiceMock: {
    createSchedule: vi.fn(),
    getMySchedules: vi.fn(),
    updateSchedule: vi.fn(),
    deleteSchedule: vi.fn(),
  },
}));

vi.mock("../../../src/modules/schedules/schedules.service", () => schedulesServiceMock);

import {
  createScheduleController,
  deleteScheduleController,
  updateScheduleController,
} from "../../../src/modules/schedules/schedules.controller";
import { ScheduleChangePersistenceError } from "../../../src/modules/schedules/schedules.persistence";

function createMockResponse() {
  const res = {
    status: vi.fn(),
    json: vi.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res as unknown as Response & {
    status: ReturnType<typeof vi.fn>;
    json: ReturnType<typeof vi.fn>;
  };
}

function createMockRequest(options: {
  role?: "STUDENT" | "MENTOR";
  body?: Record<string, unknown>;
  params?: Record<string, string>;
  idempotencyKey?: string;
}): Request {
  return {
    user: {
      userId: options.role === "MENTOR" ? 200 : 100,
      role: options.role ?? "MENTOR",
    },
    body: options.body ?? {},
    params: options.params ?? {},
    get: (header: string) =>
      header.toLowerCase() === "idempotency-key"
        ? options.idempotencyKey
        : undefined,
  } as unknown as Request;
}

describe("schedules.controller — konsistensi HTTP error mapping & respons sukses", () => {
  const validBody = {
    courseName: "Algoritma",
    dayOfWeek: 1,
    startTime: "08:00",
    endTime: "10:00",
    location: "R-101",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  describe("ScheduleChangePersistenceError — INVALID_INPUT (400) & IDEMPOTENCY_KEY_CONFLICT (409)", () => {
    it("CREATE dengan INVALID_INPUT menghasilkan 400", async () => {
      schedulesServiceMock.createSchedule.mockRejectedValueOnce(
        new ScheduleChangePersistenceError(
          "INVALID_INPUT",
          "Idempotency-Key wajib diisi",
        ),
      );

      const req = createMockRequest({ role: "MENTOR", body: validBody });
      const res = createMockResponse();

      await createScheduleController(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Idempotency-Key wajib diisi",
      });
    });

    it("UPDATE dengan INVALID_INPUT menghasilkan 400", async () => {
      schedulesServiceMock.updateSchedule.mockRejectedValueOnce(
        new ScheduleChangePersistenceError(
          "INVALID_INPUT",
          "Idempotency-Key wajib diisi",
        ),
      );

      const req = createMockRequest({
        role: "MENTOR",
        params: { id: "10" },
        body: { startTime: "09:00" },
      });
      const res = createMockResponse();

      await updateScheduleController(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Idempotency-Key wajib diisi",
      });
    });

    it("DELETE dengan INVALID_INPUT menghasilkan 400", async () => {
      schedulesServiceMock.deleteSchedule.mockRejectedValueOnce(
        new ScheduleChangePersistenceError(
          "INVALID_INPUT",
          "Idempotency-Key wajib diisi",
        ),
      );

      const req = createMockRequest({
        role: "MENTOR",
        params: { id: "10" },
      });
      const res = createMockResponse();

      await deleteScheduleController(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Idempotency-Key wajib diisi",
      });
    });

    it("CREATE dengan IDEMPOTENCY_KEY_CONFLICT menghasilkan 409", async () => {
      schedulesServiceMock.createSchedule.mockRejectedValueOnce(
        new ScheduleChangePersistenceError(
          "IDEMPOTENCY_KEY_CONFLICT",
          "Idempotency-Key sudah digunakan untuk perubahan jadwal berbeda",
        ),
      );

      const req = createMockRequest({
        role: "MENTOR",
        body: validBody,
        idempotencyKey: "dup-key",
      });
      const res = createMockResponse();

      await createScheduleController(req, res);

      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message:
          "Idempotency-Key sudah digunakan untuk perubahan jadwal berbeda",
      });
    });

    it("UPDATE dengan IDEMPOTENCY_KEY_CONFLICT menghasilkan 409", async () => {
      schedulesServiceMock.updateSchedule.mockRejectedValueOnce(
        new ScheduleChangePersistenceError(
          "IDEMPOTENCY_KEY_CONFLICT",
          "Idempotency-Key sudah digunakan untuk perubahan jadwal berbeda",
        ),
      );

      const req = createMockRequest({
        role: "MENTOR",
        params: { id: "10" },
        body: { startTime: "09:00" },
        idempotencyKey: "dup-key",
      });
      const res = createMockResponse();

      await updateScheduleController(req, res);

      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message:
          "Idempotency-Key sudah digunakan untuk perubahan jadwal berbeda",
      });
    });

    it("DELETE dengan IDEMPOTENCY_KEY_CONFLICT menghasilkan 409", async () => {
      schedulesServiceMock.deleteSchedule.mockRejectedValueOnce(
        new ScheduleChangePersistenceError(
          "IDEMPOTENCY_KEY_CONFLICT",
          "Idempotency-Key sudah digunakan untuk perubahan jadwal berbeda",
        ),
      );

      const req = createMockRequest({
        role: "MENTOR",
        params: { id: "10" },
        idempotencyKey: "dup-key",
      });
      const res = createMockResponse();

      await deleteScheduleController(req, res);

      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message:
          "Idempotency-Key sudah digunakan untuk perubahan jadwal berbeda",
      });
    });
  });

  describe("Error tak dikenal (500 tanpa bocor detail internal)", () => {
    it("CREATE, UPDATE, dan DELETE mengembalikan 500 dengan pesan generik untuk error tak dikenal", async () => {
      const internalErr = new Error("ECONNREFUSED 127.0.0.1:3306 secret");

      schedulesServiceMock.createSchedule.mockRejectedValueOnce(internalErr);
      const resCreate = createMockResponse();
      await createScheduleController(
        createMockRequest({ role: "STUDENT", body: validBody }),
        resCreate,
      );
      expect(resCreate.status).toHaveBeenCalledWith(500);
      expect(resCreate.json).toHaveBeenCalledWith({
        success: false,
        message: "Terjadi kesalahan pada server",
      });

      schedulesServiceMock.updateSchedule.mockRejectedValueOnce(internalErr);
      const resUpdate = createMockResponse();
      await updateScheduleController(
        createMockRequest({
          role: "STUDENT",
          params: { id: "10" },
          body: { courseName: "Baru" },
        }),
        resUpdate,
      );
      expect(resUpdate.status).toHaveBeenCalledWith(500);
      expect(resUpdate.json).toHaveBeenCalledWith({
        success: false,
        message: "Terjadi kesalahan pada server",
      });

      schedulesServiceMock.deleteSchedule.mockRejectedValueOnce(internalErr);
      const resDelete = createMockResponse();
      await deleteScheduleController(
        createMockRequest({ role: "STUDENT", params: { id: "10" } }),
        resDelete,
      );
      expect(resDelete.status).toHaveBeenCalledWith(500);
      expect(resDelete.json).toHaveBeenCalledWith({
        success: false,
        message: "Terjadi kesalahan pada server",
      });
    });
  });

  describe("Error bisnis STUDENT & respons sukses tetap terjaga", () => {
    it("memetakan error bisnis STUDENT (bentrok -> 409, tidak ditemukan -> 404, semester lama -> 400)", async () => {
      schedulesServiceMock.createSchedule.mockRejectedValueOnce(
        new Error("Jadwal kuliah bertabrakan dengan jadwal lain"),
      );
      const resConflict = createMockResponse();
      await createScheduleController(
        createMockRequest({ role: "STUDENT", body: validBody }),
        resConflict,
      );
      expect(resConflict.status).toHaveBeenCalledWith(409);

      schedulesServiceMock.updateSchedule.mockRejectedValueOnce(
        new Error("Jadwal tidak ditemukan atau bukan milik Anda"),
      );
      const resNotFound = createMockResponse();
      await updateScheduleController(
        createMockRequest({
          role: "STUDENT",
          params: { id: "99" },
          body: { courseName: "X" },
        }),
        resNotFound,
      );
      expect(resNotFound.status).toHaveBeenCalledWith(404);

      schedulesServiceMock.deleteSchedule.mockRejectedValueOnce(
        new Error("Jadwal semester sebelumnya tidak dapat dihapus"),
      );
      const resOldSemester = createMockResponse();
      await deleteScheduleController(
        createMockRequest({ role: "STUDENT", params: { id: "9" } }),
        resOldSemester,
      );
      expect(resOldSemester.status).toHaveBeenCalledWith(400);
    });

    it("mempertahankan respons sukses CREATE (201), UPDATE (200), dan DELETE (200)", async () => {
      const schedule = { id: 10, ...validBody };

      schedulesServiceMock.createSchedule.mockResolvedValueOnce(schedule);
      const resCreate = createMockResponse();
      await createScheduleController(
        createMockRequest({ role: "STUDENT", body: validBody }),
        resCreate,
      );
      expect(resCreate.status).toHaveBeenCalledWith(201);
      expect(resCreate.json).toHaveBeenCalledWith({
        success: true,
        message: "Jadwal kuliah berhasil ditambahkan",
        data: schedule,
      });

      schedulesServiceMock.updateSchedule.mockResolvedValueOnce(schedule);
      const resUpdate = createMockResponse();
      await updateScheduleController(
        createMockRequest({
          role: "STUDENT",
          params: { id: "10" },
          body: { courseName: "Algoritma" },
        }),
        resUpdate,
      );
      expect(resUpdate.status).toHaveBeenCalledWith(200);
      expect(resUpdate.json).toHaveBeenCalledWith({
        success: true,
        message: "Jadwal kuliah berhasil diperbarui",
        data: schedule,
      });

      schedulesServiceMock.deleteSchedule.mockResolvedValueOnce(schedule);
      const resDelete = createMockResponse();
      await deleteScheduleController(
        createMockRequest({ role: "STUDENT", params: { id: "10" } }),
        resDelete,
      );
      expect(resDelete.status).toHaveBeenCalledWith(200);
      expect(resDelete.json).toHaveBeenCalledWith({
        success: true,
        message: "Jadwal kuliah berhasil dihapus",
      });
    });
  });
});
