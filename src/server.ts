
import "dotenv/config";
import type { Express } from "express";
import { prisma } from "./config/prisma.js";

process.env.TZ = "Asia/Jakarta";

async function startServer() {
  let workerRuntime:
    | Awaited<
        ReturnType<
          typeof import("./runtime/workers.runtime.js").startWorkerRuntime
        >
      >
    | undefined;

  let server: ReturnType<Express["listen"]> | undefined;
  let shuttingDown = false;

  try {
    const appModule = await import("./app.js");

    const importedDefault = appModule.default as unknown as {
      default?: Express;
    };

    const app = importedDefault.default ?? (appModule.default as unknown as Express);

    if (typeof app.listen !== "function") {
      throw new TypeError("Express app tidak valid: app.listen bukan function.");
    }

    const { startWorkerRuntime } = await import(
      "./runtime/workers.runtime.js"
    );

    workerRuntime = startWorkerRuntime();

    const PORT = process.env.PORT || 3000;

    server = app.listen(PORT, () => {
      console.log(
        `Timezone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`
      );
      console.log(`IncluNiv Backend berjalan di port ${PORT}`);
      console.log(`URL: http://localhost:${PORT}`);
    });

    const shutdown = async (signal: string) => {
      if (shuttingDown) return;
      shuttingDown = true;

      console.log(
        `[Server] Menerima sinyal ${signal}. Memulai graceful shutdown...`
      );

      try {
        await new Promise<void>((resolve, reject) => {
          server!.close((error) => {
            if (error) reject(error);
            else resolve();
          });
        });
      } finally {
        await workerRuntime?.stopAll();
        console.log("[Server] Graceful shutdown selesai.");
      }

      process.exit(0);
    };

    process.on("SIGINT", () => {
      void shutdown("SIGINT");
    });

    process.on("SIGTERM", () => {
      void shutdown("SIGTERM");
    });
  } catch (error) {
    console.error("[Server] Gagal memulai server:", error);

    if (workerRuntime) {
      await workerRuntime.stopAll();
    } else {
      await prisma.$disconnect();
    }

    process.exit(1);
  }
}

void startServer();
