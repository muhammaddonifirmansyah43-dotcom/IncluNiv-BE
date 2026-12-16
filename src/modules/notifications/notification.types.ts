import {
  notificationTemplates,
  type NotificationEventType,
  type NotificationTemplateKey,
} from "./notification.templates";

// ==========================================================
// EVENT TYPES
// ==========================================================

// Event yang menghasilkan Notification.
export type NotificationType = NotificationEventType;

// Event internal yang tidak menghasilkan Notification.
export type InternalNotificationEventType = "REPLACEMENT_STARTED";

export type NotificationOutboxEventType =
  | NotificationType
  | InternalNotificationEventType;

// ==========================================================
// TEMPLATE DATA
// ==========================================================

type EmptyTemplateData = Record<string, never>;

export interface NotificationTemplateDataMap {
  PERMISSION_SUBMITTED_ADMIN: {
    mentorName: string;
    studentName: string;
  };

  REPLACEMENT_COMPLETED_OLD_MENTOR: EmptyTemplateData;
  REPLACEMENT_COMPLETED_NEW_MENTOR: {
    studentName: string;
  };
  REPLACEMENT_COMPLETED_STUDENT: {
    replacementMentorName: string;
  };
  REPLACEMENT_COMPLETED_ADMIN: {
    studentName: string;
    oldMentorName: string;
    replacementMentorName: string;
  };

  REPLACEMENT_UNFULFILLED_OLD_MENTOR: EmptyTemplateData;
  REPLACEMENT_UNFULFILLED_STUDENT: EmptyTemplateData;
  REPLACEMENT_UNFULFILLED_ADMIN: {
    studentName: string;
  };

  ASSIGNMENT_ASSIGNED_STUDENT: {
    mentorName: string;
  };
  ASSIGNMENT_ASSIGNED_MENTOR: {
    studentName: string;
  };

  ASSIGNMENT_UNFULFILLED_STUDENT: EmptyTemplateData;
  ASSIGNMENT_UNFULFILLED_ADMIN: {
    assignmentId: number;
    studentName: string;
  };

  ASSIGNMENT_STARTED_ADMIN: {
    mentorName: string;
    assignmentId: number;
  };

  ASSIGNMENT_ATTENDANCE_UNCONFIRMED_ADMIN: {
    studentName: string;
  };

  ASSIGNMENT_UPCOMING_STUDENT: {
    startAt: string;
    mentorName: string;
  };
}

// ==========================================================
// RECIPIENT TYPES
// ==========================================================

type TemplateKeysForEvent<
  TEvent extends NotificationEventType
> = {
  [K in NotificationTemplateKey]:
    (typeof notificationTemplates)[K]["eventType"] extends TEvent
      ? K
      : never;
}[NotificationTemplateKey];

export type NotificationRecipientForEvent<
  TEvent extends NotificationEventType
> = {
  [K in TemplateKeysForEvent<TEvent>]: {
    userId: number;
    templateKey: K;
    data: NotificationTemplateDataMap[K];
  };
}[TemplateKeysForEvent<TEvent>];

// ==========================================================
// EVENT PAYLOADS
// ==========================================================

// Payload khusus PERMISSION_SUBMITTED.
export interface PermissionSubmittedPayload {
  permissionId: number;
  assignmentId: number;
  recipientUserIds: number[];
  mentorName: string;
  studentName: string;
}

// Payload event internal tanpa Notification.
// Struktur bisnis lengkap akan mengikuti kontrak Persistence.
export type ReplacementStartedPayload = Record<string, unknown>;

// Payload REPLACEMENT_COMPLETED.
export interface ReplacementCompletedPayload {
  assignmentId: number;
  triggerType?: string;
  recipients: NotificationRecipientForEvent<
    "REPLACEMENT_COMPLETED"
  >[];
}

// Payload REPLACEMENT_UNFULFILLED.
export interface ReplacementUnfulfilledPayload {
  assignmentId: number;
  recipients: NotificationRecipientForEvent<
    "REPLACEMENT_UNFULFILLED"
  >[];
}

// Payload ASSIGNMENT_ASSIGNED.
export interface AssignmentAssignedPayload {
  assignmentId: number;
  recipients: NotificationRecipientForEvent<
    "ASSIGNMENT_ASSIGNED"
  >[];
}

// Payload ASSIGNMENT_UNFULFILLED.
export interface AssignmentUnfulfilledPayload {
  assignmentId: number;
  recipients: NotificationRecipientForEvent<
    "ASSIGNMENT_UNFULFILLED"
  >[];
}

// Payload ASSIGNMENT_STARTED.
export interface AssignmentStartedPayload {
  assignmentId: number;
  recipients: NotificationRecipientForEvent<
    "ASSIGNMENT_STARTED"
  >[];
}

// Payload ASSIGNMENT_ATTENDANCE_UNCONFIRMED.
export interface AssignmentAttendanceUnconfirmedPayload {
  assignmentId: number;
  recipients: NotificationRecipientForEvent<
    "ASSIGNMENT_ATTENDANCE_UNCONFIRMED"
  >[];
}

// Payload ASSIGNMENT_UPCOMING.
export interface AssignmentUpcomingPayload {
  assignmentId: number;
  recipients: NotificationRecipientForEvent<
    "ASSIGNMENT_UPCOMING"
  >[];
}

// ==========================================================
// DISCRIMINATED EVENT PAYLOAD MAP
// ==========================================================

export interface NotificationEventPayloadMap {
  PERMISSION_SUBMITTED: PermissionSubmittedPayload;
  REPLACEMENT_STARTED: ReplacementStartedPayload;
  REPLACEMENT_COMPLETED: ReplacementCompletedPayload;
  REPLACEMENT_UNFULFILLED: ReplacementUnfulfilledPayload;
  ASSIGNMENT_ASSIGNED: AssignmentAssignedPayload;
  ASSIGNMENT_UNFULFILLED: AssignmentUnfulfilledPayload;
  ASSIGNMENT_STARTED: AssignmentStartedPayload;
  ASSIGNMENT_ATTENDANCE_UNCONFIRMED: AssignmentAttendanceUnconfirmedPayload;
  ASSIGNMENT_UPCOMING: AssignmentUpcomingPayload;
}

// Event beserta payload yang sudah dibedakan berdasarkan eventType.
// Claim token dan metadata claim akan mengikuti interface Persistence final.
export type NotificationWorkerEvent = {
  [K in keyof NotificationEventPayloadMap]: {
    eventType: K;
    payload: NotificationEventPayloadMap[K];
  };
}[keyof NotificationEventPayloadMap];

// ==========================================================
// NOTIFICATION DRAFT
// ==========================================================

// Notification yang sudah dibentuk Worker dan akan dikirim
// kepada completeOutboxEvent().
// eventId berasal dari Outbox dan dikelola Persistence.
export interface NotificationDraft {
  userId: number;
  title: string;
  body: string;
  type: NotificationType;
  referenceId: number;
}
