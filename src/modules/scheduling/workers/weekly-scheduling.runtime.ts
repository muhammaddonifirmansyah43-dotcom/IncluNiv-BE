import { createAssignmentWithoutMentor } from "../../assignments/initial-matching.persistence.js";
import {
  getActiveSemester,
  getStudentClassSchedulesForSemester,
} from "../../schedules/schedules.persistence.js";
import { startWeeklySchedulingScheduler } from "../schedulers/weekly-scheduling.scheduler.js";
import {
  runWeeklySchedulingWorker,
  type WeeklySchedulingPersistence,
} from "./weekly-scheduling.worker.js";

/**
 * Membangun implementasi WeeklySchedulingPersistence konkret
 * yang terhubung ke Schedules Persistence dan Initial Matching Persistence.
 */
export function createWeeklySchedulingPersistence(): WeeklySchedulingPersistence {
  return {
    getActiveSemester,
    getStudentClassSchedulesForSemester,
    createAssignmentWithoutMentor,
  };
}

/**
 * Mengaktifkan Weekly Scheduling Scheduler (Minggu 15.00 WIB)
 * dengan dependency database nyata.
 */
export function startWeeklySchedulingRuntime(): () => void {
  const persistence = createWeeklySchedulingPersistence();

  return startWeeklySchedulingScheduler(() =>
    runWeeklySchedulingWorker(persistence, new Date()),
  );
}
