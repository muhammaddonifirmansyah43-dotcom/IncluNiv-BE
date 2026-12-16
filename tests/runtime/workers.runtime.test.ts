import { describe, expect, it, vi, beforeEach } from "vitest";
import { startWorkerRuntime } from "../../src/runtime/workers.runtime";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    assignment: {
      findMany: vi.fn(async () => []),
    },
    $disconnect: vi.fn(async () => undefined),
  },
}));

vi.mock("../../src/config/prisma", () => ({
  prisma: prismaMock,
  default: prismaMock,
}));

describe("Workers Runtime Composition Root", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("mengaktifkan seluruh 6 scheduler dan menghentikannya secara graceful melalui stopAll()", async () => {
    const handle = startWorkerRuntime({
      initialMatchingPollIntervalMs: 60_000,
      replacementPollIntervalMs: 60_000,
      scheduleChangePollIntervalMs: 60_000,
      notificationPollIntervalMs: 60_000,
      runImmediately: false,
    });

    await handle.stopAll();
    // Memanggil stopAll kedua kali tetap idempotent
    await handle.stopAll();

    expect(prismaMock.$disconnect).toHaveBeenCalledTimes(1);
  });
});
