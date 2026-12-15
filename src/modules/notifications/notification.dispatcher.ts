import {
  notificationTemplates,
  type NotificationTemplateKey,
} from "./notification.templates";

import type {
  NotificationDraft,
  NotificationType,
  NotificationWorkerEvent,
} from "./notification.types";

// ==========================================================
// ERROR
// ==========================================================

export class NotificationTemplateRenderError extends Error {
  readonly code = "NOTIFICATION_TEMPLATE_RENDER_FAILED";

  constructor(message: string) {
    super(message);
    this.name = "NotificationTemplateRenderError";
  }
}

// ==========================================================
// DATE FORMATTER
// ==========================================================

function formatJakartaDateTime(value: unknown): string {
  if (typeof value !== "string") {
    throw new NotificationTemplateRenderError(
      "startAt harus berupa ISO 8601 string."
    );
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new NotificationTemplateRenderError(
      "Nilai startAt bukan tanggal yang valid."
    );
  }

  return (
    new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      dateStyle: "full",
      timeStyle: "short",
    }).format(date) + " WIB"
  );
}

// ==========================================================
// TEMPLATE RENDERER
// ==========================================================

function renderTemplateBody(
  templateKey: NotificationTemplateKey,
  data: object
): string {
  const template = notificationTemplates[templateKey];
  const templateData = data as Record<string, unknown>;

  const renderedBody = template.body.replace(
    /\{\{([a-zA-Z0-9_]+)\}\}/g,
    (_match, fieldName: string) => {
      if (
        !Object.prototype.hasOwnProperty.call(
          templateData,
          fieldName
        )
      ) {
        throw new NotificationTemplateRenderError(
          "Data " + fieldName + " tidak tersedia untuk template " + templateKey + "."
        );
      }

      const value = templateData[fieldName];

      if (fieldName === "startAt") {
        return formatJakartaDateTime(value);
      }

      if (
        typeof value !== "string" &&
        typeof value !== "number"
      ) {
        throw new NotificationTemplateRenderError(
          "Data " + fieldName + " harus berupa string atau number."
        );
      }

      return String(value);
    }
  );

  if (/\{\{[^}]+\}\}/.test(renderedBody)) {
    throw new NotificationTemplateRenderError(
      "Masih terdapat placeholder yang belum terisi pada template " + templateKey + "."
    );
  }

  return renderedBody;
}

// ==========================================================
// NOTIFICATION BUILDER
// ==========================================================

function buildNotificationDraft(
  eventType: NotificationType,
  userId: number,
  templateKey: NotificationTemplateKey,
  assignmentId: number,
  data: object
): NotificationDraft {
  const template = notificationTemplates[templateKey];

  if (template.eventType !== eventType) {
    throw new NotificationTemplateRenderError(
      "Template " + templateKey + " tidak sesuai dengan event " + eventType + "."
    );
  }

  if (template.referenceIdField !== "assignmentId") {
    throw new NotificationTemplateRenderError(
      "Reference field template " + templateKey + " belum didukung."
    );
  }

  return {
    userId,
    title: template.title,
    body: renderTemplateBody(templateKey, data),
    type: template.notificationType,
    referenceId: assignmentId,
  };
}

// ==========================================================
// MULTI-RECIPIENT BUILDER
// ==========================================================

interface RecipientInput {
  userId: number;
  templateKey: NotificationTemplateKey;
  data: object;
}

function buildRecipientDrafts(
  eventType: NotificationType,
  assignmentId: number,
  recipients: RecipientInput[]
): NotificationDraft[] {
  return recipients.map((recipient) =>
    buildNotificationDraft(
      eventType,
      recipient.userId,
      recipient.templateKey,
      assignmentId,
      recipient.data
    )
  );
}

// ==========================================================
// PUBLIC DISPATCHER
// ==========================================================

export function dispatchNotificationEvent(
  event: NotificationWorkerEvent
): NotificationDraft[] {
  switch (event.eventType) {
    case "PERMISSION_SUBMITTED": {
      const payload = event.payload;

      return payload.recipientUserIds.map((userId) =>
        buildNotificationDraft(
          "PERMISSION_SUBMITTED",
          userId,
          "PERMISSION_SUBMITTED_ADMIN",
          payload.assignmentId,
          {
            mentorName: payload.mentorName,
            studentName: payload.studentName,
          }
        )
      );
    }

    case "REPLACEMENT_STARTED": {
      // Event internal. Tidak menghasilkan Notification.
      return [];
    }

    case "REPLACEMENT_COMPLETED": {
      return buildRecipientDrafts(
        event.eventType,
        event.payload.assignmentId,
        event.payload.recipients
      );
    }

    case "REPLACEMENT_UNFULFILLED": {
      return buildRecipientDrafts(
        event.eventType,
        event.payload.assignmentId,
        event.payload.recipients
      );
    }

    case "ASSIGNMENT_ASSIGNED": {
      return buildRecipientDrafts(
        event.eventType,
        event.payload.assignmentId,
        event.payload.recipients
      );
    }

    case "ASSIGNMENT_UNFULFILLED": {
      return buildRecipientDrafts(
        event.eventType,
        event.payload.assignmentId,
        event.payload.recipients
      );
    }

    case "ASSIGNMENT_STARTED": {
      return buildRecipientDrafts(
        event.eventType,
        event.payload.assignmentId,
        event.payload.recipients
      );
    }

    case "ASSIGNMENT_ATTENDANCE_UNCONFIRMED": {
      return buildRecipientDrafts(
        event.eventType,
        event.payload.assignmentId,
        event.payload.recipients
      );
    }

    case "ASSIGNMENT_UPCOMING": {
      return buildRecipientDrafts(
        event.eventType,
        event.payload.assignmentId,
        event.payload.recipients
      );
    }

    default: {
      const unsupportedEvent: never = event;

      throw new NotificationTemplateRenderError(
        "Event Notification tidak didukung: " +
          String(unsupportedEvent)
      );
    }
  }
}
