import { prisma } from "../../../config/prisma.js";
import {
  claimOutboxEvents,
  completeOutboxEvent,
  failOutboxEvent,
} from "../../notifications/outbox.persistence.js";
import {
  createActivityConflictReplacementProcessOnce,
  getActivityConflictAssignmentCandidates,
} from "../../replacements/replacement.persistence.js";
import type {
  ClaimedScheduleChangeEvent,
  CreateActivityConflictReplacementResult,
  MentorScheduleSnapshot,
  ScheduleChangePersistence,
} from "./schedule-change.processor.js";

export interface ScheduleChangePersistenceAdapterDependencies {
  claimOutboxEvents: typeof claimOutboxEvents;
  completeOutboxEvent: typeof completeOutboxEvent;
  failOutboxEvent: typeof failOutboxEvent;
  getActivityConflictAssignmentCandidates: typeof getActivityConflictAssignmentCandidates;
  createActivityConflictReplacementProcessOnce: typeof createActivityConflictReplacementProcessOnce;
  findMentorUserId?: (mentorId: number) => Promise<number | null>;
}

async function defaultFindMentorUserId(
  mentorId: number,
): Promise<number | null> {
  const mentor = await prisma.mentor.findUnique({
    where: { id: mentorId },
    select: { userId: true },
  });

  return mentor?.userId ?? null;
}

/**
 * Adapter yang menghubungkan ScheduleChangeProcessor dengan
 * Outbox Persistence dan Replacement Persistence.
 */
export function createScheduleChangePersistenceAdapter(
  deps: ScheduleChangePersistenceAdapterDependencies = {
    claimOutboxEvents,
    completeOutboxEvent,
    failOutboxEvent,
    getActivityConflictAssignmentCandidates,
    createActivityConflictReplacementProcessOnce,
  },
): ScheduleChangePersistence {
  const findMentorUserId =
    deps.findMentorUserId ?? defaultFindMentorUserId;

  async function toActivityConflictSchedule(
    mentorId: number,
    schedule: MentorScheduleSnapshot,
  ) {
    const userId =
      schedule.userId ?? (await findMentorUserId(mentorId));

    if (!userId) {
      throw new Error(
        `User ID untuk Mentor ${mentorId} tidak ditemukan`,
      );
    }

    return {
      id: schedule.id,
      userId,
      semesterId: schedule.semesterId ?? null,
      courseName: schedule.courseName,
      dayOfWeek: schedule.dayOfWeek,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      location: schedule.location,
    };
  }

  return {
    async claimOutboxEvents(input): Promise<ClaimedScheduleChangeEvent[]> {
      const claimed = await deps.claimOutboxEvents(input);

      return claimed.map((event) => ({
        ...event,
        nextRetryAt: null,
      }));
    },

    async getActivityConflictAssignmentCandidates(input) {
      const schedule = await toActivityConflictSchedule(
        input.mentorId,
        input.schedule,
      );

      return deps.getActivityConflictAssignmentCandidates({
        mentorId: input.mentorId,
        changedAt: input.changedAt,
        schedule,
      });
    },

    async createActivityConflictReplacementProcessOnce(
      input,
    ): Promise<CreateActivityConflictReplacementResult> {
      const schedule = await toActivityConflictSchedule(
        input.mentorId,
        input.schedule,
      );

      const triggerEventId = `ACTIVITY_CONFLICT:${input.scheduleChangeEventId}:${input.assignmentId}`;

      const result = await deps.createActivityConflictReplacementProcessOnce({
        assignmentId: input.assignmentId,
        mentorId: input.mentorId,
        scheduleChangeEventId: input.scheduleChangeEventId,
        changedAt: input.changedAt,
        schedule,
      });

      if (result.outcome === "SUPERSEDED") {
        return {
          outcome: "SUPERSEDED",
          replacementProcessId: result.replacementProcessId,
          assignmentId: input.assignmentId,
          triggerEventId,
        };
      }

      if (result.outcome === "DEFERRED") {
        return {
          outcome: "DEFERRED",
          replacementProcessId: result.replacementProcessId,
          assignmentId: input.assignmentId,
          triggerEventId,
          nextRetryAt: result.nextRetryAt,
        };
      }

      if (result.outcome === "ALREADY_EXISTS") {
        return {
          outcome: "ALREADY_EXISTS",
          replacementProcessId: result.replacementProcessId,
          assignmentId: input.assignmentId,
          triggerEventId,
          nextRetryAt: result.nextRetryAt,
        };
      }

      return {
        outcome: "CREATED",
        replacementProcessId: result.replacementProcessId,
        assignmentId: input.assignmentId,
        triggerEventId,
        nextRetryAt: null,
      };
    },

    async completeOutboxEvent(input) {
      return deps.completeOutboxEvent({
        eventId: input.eventId,
        claimToken: input.claimToken,
        notifications: input.notifications,
        now: input.now,
      });
    },

    async failOutboxEvent(input) {
      return deps.failOutboxEvent({
        eventId: input.eventId,
        claimToken: input.claimToken,
        decision: input.decision,
        errorCode: input.errorCode,
        errorMessage: input.errorMessage,
        now: input.now,
      });
    },
  };
}
