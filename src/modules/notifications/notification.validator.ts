import { z } from "zod";

import {
  notificationTemplates,
  type NotificationEventType,
  type NotificationTemplateKey,
} from "./notification.templates";
import type { NotificationWorkerEvent } from "./notification.types";

// ==========================================================
// COMMON SCHEMAS
// ==========================================================

const positiveIdSchema = z.number().int().positive();

const nonEmptyStringSchema = z.string().trim().min(1);

const recipientSchema = z
  .object({
    userId: positiveIdSchema,
    templateKey: nonEmptyStringSchema,
    data: z.record(z.string(), z.unknown()),
  })
  .strict();

const recipientsSchema = z.array(recipientSchema).min(1);

// ==========================================================
// EVENT PAYLOAD SCHEMAS
// ==========================================================

const permissionSubmittedPayloadSchema = z
  .object({
    permissionId: positiveIdSchema,
    assignmentId: positiveIdSchema,
    recipientUserIds: z.array(positiveIdSchema).length(1),
    mentorName: nonEmptyStringSchema,
    studentName: nonEmptyStringSchema,
  })
  .strict();

const replacementStartedPayloadSchema = z.record(
  z.string(),
  z.unknown()
);

const replacementCompletedPayloadSchema = z
  .object({
    assignmentId: positiveIdSchema,
    triggerType: nonEmptyStringSchema.optional(),
    recipients: recipientsSchema,
  })
  .strict();

const replacementUnfulfilledPayloadSchema = z
  .object({
    assignmentId: positiveIdSchema,
    recipients: recipientsSchema,
  })
  .strict();

const assignmentAssignedPayloadSchema = z
  .object({
    assignmentId: positiveIdSchema,
    recipients: recipientsSchema,
  })
  .strict();

const assignmentUnfulfilledPayloadSchema = z
  .object({
    assignmentId: positiveIdSchema,
    recipients: recipientsSchema,
  })
  .strict();

const assignmentStartedPayloadSchema = z
  .object({
    assignmentId: positiveIdSchema,
    recipients: recipientsSchema,
  })
  .strict();

const assignmentAttendanceUnconfirmedPayloadSchema = z
  .object({
    assignmentId: positiveIdSchema,
    recipients: recipientsSchema,
  })
  .strict();

const assignmentUpcomingPayloadSchema = z
  .object({
    assignmentId: positiveIdSchema,
    recipients: recipientsSchema,
  })
  .strict();

// ==========================================================
// DISCRIMINATED EVENT SCHEMA
// ==========================================================

export const notificationWorkerEventSchema = z.discriminatedUnion(
  "eventType",
  [
    z
      .object({
        eventType: z.literal("PERMISSION_SUBMITTED"),
        payload: permissionSubmittedPayloadSchema,
      })
      .strict(),

    z
      .object({
        eventType: z.literal("REPLACEMENT_STARTED"),
        payload: replacementStartedPayloadSchema,
      })
      .strict(),

    z
      .object({
        eventType: z.literal("REPLACEMENT_COMPLETED"),
        payload: replacementCompletedPayloadSchema,
      })
      .strict(),

    z
      .object({
        eventType: z.literal("REPLACEMENT_UNFULFILLED"),
        payload: replacementUnfulfilledPayloadSchema,
      })
      .strict(),

    z
      .object({
        eventType: z.literal("ASSIGNMENT_ASSIGNED"),
        payload: assignmentAssignedPayloadSchema,
      })
      .strict(),

    z
      .object({
        eventType: z.literal("ASSIGNMENT_UNFULFILLED"),
        payload: assignmentUnfulfilledPayloadSchema,
      })
      .strict(),

    z
      .object({
        eventType: z.literal("ASSIGNMENT_STARTED"),
        payload: assignmentStartedPayloadSchema,
      })
      .strict(),

    z
      .object({
        eventType: z.literal("ASSIGNMENT_ATTENDANCE_UNCONFIRMED"),
        payload: assignmentAttendanceUnconfirmedPayloadSchema,
      })
      .strict(),

    z
      .object({
        eventType: z.literal("ASSIGNMENT_UPCOMING"),
        payload: assignmentUpcomingPayloadSchema,
      })
      .strict(),
  ]
);

// ==========================================================
// TEMPLATE DATA VALIDATORS
// ==========================================================

const emptyDataSchema = z.object({}).strict();

const templateDataSchemas = {
  PERMISSION_SUBMITTED_ADMIN: z
    .object({
      mentorName: nonEmptyStringSchema,
      studentName: nonEmptyStringSchema,
    })
    .strict(),

  REPLACEMENT_COMPLETED_OLD_MENTOR: emptyDataSchema,

  REPLACEMENT_COMPLETED_NEW_MENTOR: z
    .object({
      studentName: nonEmptyStringSchema,
    })
    .strict(),

  REPLACEMENT_COMPLETED_STUDENT: z
    .object({
      replacementMentorName: nonEmptyStringSchema,
    })
    .strict(),

  REPLACEMENT_COMPLETED_ADMIN: z
    .object({
      studentName: nonEmptyStringSchema,
      oldMentorName: nonEmptyStringSchema,
      replacementMentorName: nonEmptyStringSchema,
    })
    .strict(),

  REPLACEMENT_UNFULFILLED_OLD_MENTOR: emptyDataSchema,

  REPLACEMENT_UNFULFILLED_STUDENT: emptyDataSchema,

  REPLACEMENT_UNFULFILLED_ADMIN: z
    .object({
      studentName: nonEmptyStringSchema,
    })
    .strict(),

  ASSIGNMENT_ASSIGNED_STUDENT: z
    .object({
      mentorName: nonEmptyStringSchema,
    })
    .strict(),

  ASSIGNMENT_ASSIGNED_MENTOR: z
    .object({
      studentName: nonEmptyStringSchema,
    })
    .strict(),

  ASSIGNMENT_UNFULFILLED_STUDENT: emptyDataSchema,

  ASSIGNMENT_UNFULFILLED_ADMIN: z
    .object({
      assignmentId: positiveIdSchema,
      studentName: nonEmptyStringSchema,
    })
    .strict(),

  ASSIGNMENT_STARTED_ADMIN: z
    .object({
      mentorName: nonEmptyStringSchema,
      assignmentId: positiveIdSchema,
    })
    .strict(),

  ASSIGNMENT_ATTENDANCE_UNCONFIRMED_ADMIN: z
    .object({
      studentName: nonEmptyStringSchema,
    })
    .strict(),

  ASSIGNMENT_UPCOMING_STUDENT: z
    .object({
      startAt: z.string().datetime({ offset: true }),
      mentorName: nonEmptyStringSchema,
    })
    .strict(),
};

// ==========================================================
// RECIPIENT CONTRACT RULES
// ==========================================================

interface RecipientRule {
  templateKey: NotificationTemplateKey;
  min: number;
  max?: number;
}

const recipientRules: Record<
  NotificationEventType,
  RecipientRule[]
> = {
  REPLACEMENT_COMPLETED: [
    { templateKey: "REPLACEMENT_COMPLETED_OLD_MENTOR", min: 1, max: 1 },
    { templateKey: "REPLACEMENT_COMPLETED_NEW_MENTOR", min: 1, max: 1 },
    { templateKey: "REPLACEMENT_COMPLETED_STUDENT", min: 1, max: 1 },
    { templateKey: "REPLACEMENT_COMPLETED_ADMIN", min: 1, max: 1 },
  ],

  REPLACEMENT_UNFULFILLED: [
    { templateKey: "REPLACEMENT_UNFULFILLED_OLD_MENTOR", min: 1, max: 1 },
    { templateKey: "REPLACEMENT_UNFULFILLED_STUDENT", min: 1, max: 1 },
    { templateKey: "REPLACEMENT_UNFULFILLED_ADMIN", min: 1 },
  ],

  ASSIGNMENT_ASSIGNED: [
    { templateKey: "ASSIGNMENT_ASSIGNED_STUDENT", min: 1, max: 1 },
    { templateKey: "ASSIGNMENT_ASSIGNED_MENTOR", min: 1, max: 1 },
  ],

  ASSIGNMENT_UNFULFILLED: [
    { templateKey: "ASSIGNMENT_UNFULFILLED_STUDENT", min: 1, max: 1 },
    { templateKey: "ASSIGNMENT_UNFULFILLED_ADMIN", min: 1 },
  ],

  ASSIGNMENT_STARTED: [
    { templateKey: "ASSIGNMENT_STARTED_ADMIN", min: 1, max: 1 },
  ],

  ASSIGNMENT_ATTENDANCE_UNCONFIRMED: [
    {
      templateKey: "ASSIGNMENT_ATTENDANCE_UNCONFIRMED_ADMIN",
      min: 1,
      max: 1,
    },
  ],

  ASSIGNMENT_UPCOMING: [
    { templateKey: "ASSIGNMENT_UPCOMING_STUDENT", min: 1, max: 1 },
  ],

  PERMISSION_SUBMITTED: [],
};

function validateRecipients(
  eventType: NotificationEventType,
  recipients: Array<{
    userId: number;
    templateKey: string;
    data: Record<string, unknown>;
  }>,
  assignmentId: number
): void {
  const rules = recipientRules[eventType];

  const userIds = recipients.map((recipient) => recipient.userId);

  if (new Set(userIds).size !== userIds.length) {
    throw new NotificationPayloadValidationError(
      "User yang sama tidak boleh menerima Notification lebih dari satu kali dalam satu event."
    );
  }

  const allowedKeys = new Set(
    rules.map((rule) => rule.templateKey)
  );

  for (const recipient of recipients) {
    if (
      !Object.prototype.hasOwnProperty.call(
        notificationTemplates,
        recipient.templateKey
      )
    ) {
      throw new NotificationPayloadValidationError(
        "Template tidak dikenal: " + recipient.templateKey
      );
    }

    const templateKey =
      recipient.templateKey as NotificationTemplateKey;

    const template = notificationTemplates[templateKey];

    if (
      template.eventType !== eventType ||
      !allowedKeys.has(templateKey)
    ) {
      throw new NotificationPayloadValidationError(
        "Template " + templateKey + " tidak sesuai dengan event " + eventType + "."
      );
    }

    const dataSchema = templateDataSchemas[templateKey];

    const dataResult = dataSchema.safeParse(recipient.data);

    if (!dataResult.success) {
      throw new NotificationPayloadValidationError(
        "Data template " + templateKey + " tidak valid.",
        dataResult.error
      );
    }

    const data = dataResult.data as Record<string, unknown>;

    if (
      typeof data.assignmentId === "number" &&
      data.assignmentId !== assignmentId
    ) {
      throw new NotificationPayloadValidationError(
        "assignmentId pada template " + templateKey + " tidak sesuai dengan payload event."
      );
    }
  }

  for (const rule of rules) {
    const count = recipients.filter(
      (recipient) => recipient.templateKey === rule.templateKey
    ).length;

    if (count < rule.min || (rule.max !== undefined && count > rule.max)) {
      throw new NotificationPayloadValidationError(
        "Jumlah penerima untuk template " + rule.templateKey + " tidak sesuai."
      );
    }
  }
}

// ==========================================================
// VALIDATION ERROR
// ==========================================================

export class NotificationPayloadValidationError extends Error {
  readonly code = "INVALID_NOTIFICATION_PAYLOAD";

  constructor(
    message: string,
    readonly validationError?: z.ZodError
  ) {
    super(message);
    this.name = "NotificationPayloadValidationError";
  }
}

// ==========================================================
// PUBLIC VALIDATOR
// ==========================================================

export function validateNotificationWorkerEvent(
  input: unknown
): NotificationWorkerEvent {
  const result = notificationWorkerEventSchema.safeParse(input);

  if (!result.success) {
    throw new NotificationPayloadValidationError(
      "Struktur event atau payload Notification tidak valid.",
      result.error
    );
  }

  const event = result.data;

  if (event.eventType === "PERMISSION_SUBMITTED") {
    return event as NotificationWorkerEvent;
  }

  if (event.eventType === "REPLACEMENT_STARTED") {
    return event as NotificationWorkerEvent;
  }

  const payload = event.payload as {
    assignmentId: number;
    recipients: Array<{
      userId: number;
      templateKey: string;
      data: Record<string, unknown>;
    }>;
  };

  validateRecipients(
    event.eventType,
    payload.recipients,
    payload.assignmentId
  );

  return event as NotificationWorkerEvent;
}
