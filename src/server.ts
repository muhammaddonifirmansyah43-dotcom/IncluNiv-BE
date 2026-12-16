import "dotenv/config";

process.env.TZ = "Asia/Jakarta";

async function startServer() {
  const appModule = await import("./app.js");
  const app = appModule.default as unknown as import("express").Express;

  const assignmentExpiryModule = await import("./modules/assignments/assignment-expiry.scheduler.js");
  assignmentExpiryModule.startAssignmentExpiryScheduler();
  const PORT = process.env.PORT || 3000;

  app.listen(PORT, () => {
    console.log(
      `Timezone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`
    );
    console.log(`IncluNiv Backend berjalan di port ${PORT}`);
    console.log(`URL: http://localhost:${PORT}`);
  });
}

void startServer();



