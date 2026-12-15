/**
 * Notification Template Registry
 *
 * Menyimpan template notifikasi berdasarkan eventType dan templateKey.
 *
 * Catatan:
 * - Worker bertanggung jawab merender placeholder {{field}}.
 * - requiredData berisi field yang harus tersedia untuk template.
 * - referenceIdField menentukan sumber Notification.referenceId.
 * - notificationType mengikuti eventType.
 *
 * REPLACEMENT_STARTED tidak mempunyai template karena hanya merupakan
 * event internal dan tidak menghasilkan Notification.
 *
 * ASSIGNMENT_COMPLETED belum dimasukkan karena mekanisme konfirmasinya
 * masih menunggu kepastian dari Scheduling Engine.
 */

export const notificationTemplates = {
  // ==========================================================
  // PERMISSION SUBMITTED
  // ==========================================================

  PERMISSION_SUBMITTED_ADMIN: {
    eventType: "PERMISSION_SUBMITTED",
    notificationType: "PERMISSION_SUBMITTED",
    title: "Pengajuan Izin Pendamping Baru",
    body: "Pendamping {{mentorName}} mengajukan izin untuk jadwal mahasiswa {{studentName}}. Pengajuan sedang diproses.",
    requiredData: ["mentorName", "studentName"],
    referenceIdField: "assignmentId",
  },

  // ==========================================================
  // REPLACEMENT COMPLETED
  // ==========================================================

  REPLACEMENT_COMPLETED_OLD_MENTOR: {
    eventType: "REPLACEMENT_COMPLETED",
    notificationType: "REPLACEMENT_COMPLETED",
    title: "Pengajuan Izin Disetujui",
    body: "Pengajuan izin Anda telah disetujui. Pendamping pengganti telah ditemukan untuk jadwal tersebut.",
    requiredData: [],
    referenceIdField: "assignmentId",
  },

  REPLACEMENT_COMPLETED_NEW_MENTOR: {
    eventType: "REPLACEMENT_COMPLETED",
    notificationType: "REPLACEMENT_COMPLETED",
    title: "Penugasan Pengganti Baru",
    body: "Anda resmi menjadi Pendamping pengganti untuk mahasiswa {{studentName}}. Jadwal pendampingan telah ditambahkan ke daftar jadwal Anda.",
    requiredData: ["studentName"],
    referenceIdField: "assignmentId",
  },

  REPLACEMENT_COMPLETED_STUDENT: {
    eventType: "REPLACEMENT_COMPLETED",
    notificationType: "REPLACEMENT_COMPLETED",
    title: "Pendamping Pengganti Ditemukan",
    body: "Pendamping untuk jadwal Anda telah dialihkan kepada {{replacementMentorName}}.",
    requiredData: ["replacementMentorName"],
    referenceIdField: "assignmentId",
  },

  REPLACEMENT_COMPLETED_ADMIN: {
    eventType: "REPLACEMENT_COMPLETED",
    notificationType: "REPLACEMENT_COMPLETED",
    title: "Pendamping Pengganti Ditetapkan",
    body: "Jadwal mahasiswa {{studentName}} telah dialihkan dari {{oldMentorName}} kepada {{replacementMentorName}}.",
    requiredData: [
      "studentName",
      "oldMentorName",
      "replacementMentorName",
    ],
    referenceIdField: "assignmentId",
  },

  // ==========================================================
  // REPLACEMENT UNFULFILLED
  // ==========================================================

  REPLACEMENT_UNFULFILLED_OLD_MENTOR: {
    eventType: "REPLACEMENT_UNFULFILLED",
    notificationType: "REPLACEMENT_UNFULFILLED",
    title: "Pengajuan Izin Disetujui",
    body: "Pengajuan izin Anda disetujui. Namun, Pendamping pengganti tidak ditemukan hingga batas waktu pencarian.",
    requiredData: [],
    referenceIdField: "assignmentId",
  },

  REPLACEMENT_UNFULFILLED_STUDENT: {
    eventType: "REPLACEMENT_UNFULFILLED",
    notificationType: "REPLACEMENT_UNFULFILLED",
    title: "Jadwal Pendampingan Belum Terpenuhi",
    body: "Jadwal pendampingan Anda belum dapat dipenuhi karena Pendamping pengganti tidak ditemukan.",
    requiredData: [],
    referenceIdField: "assignmentId",
  },

  REPLACEMENT_UNFULFILLED_ADMIN: {
    eventType: "REPLACEMENT_UNFULFILLED",
    notificationType: "REPLACEMENT_UNFULFILLED",
    title: "Jadwal Pendampingan Belum Terpenuhi",
    body: "Jadwal mahasiswa {{studentName}} belum terpenuhi karena tidak ditemukan Pendamping pengganti.",
    requiredData: ["studentName"],
    referenceIdField: "assignmentId",
  },

  // ==========================================================
  // ASSIGNMENT ASSIGNED
  // ==========================================================

  ASSIGNMENT_ASSIGNED_STUDENT: {
    eventType: "ASSIGNMENT_ASSIGNED",
    notificationType: "ASSIGNMENT_ASSIGNED",
    title: "Pendamping Berhasil Ditetapkan",
    body: "Pendamping {{mentorName}} telah resmi ditetapkan untuk jadwal pendampingan Anda.",
    requiredData: ["mentorName"],
    referenceIdField: "assignmentId",
  },

  ASSIGNMENT_ASSIGNED_MENTOR: {
    eventType: "ASSIGNMENT_ASSIGNED",
    notificationType: "ASSIGNMENT_ASSIGNED",
    title: "Penugasan Pendampingan Baru",
    body: "Anda mendapatkan penugasan pendampingan untuk mahasiswa {{studentName}}. Silakan periksa jadwal pendampingan Anda.",
    requiredData: ["studentName"],
    referenceIdField: "assignmentId",
  },

  // ==========================================================
  // ASSIGNMENT UNFULFILLED
  // ==========================================================

  ASSIGNMENT_UNFULFILLED_STUDENT: {
    eventType: "ASSIGNMENT_UNFULFILLED",
    notificationType: "ASSIGNMENT_UNFULFILLED",
    title: "Jadwal Pendampingan Belum Terpenuhi",
    body: "Jadwal pendampingan Anda belum dapat dipenuhi karena tidak ditemukan pendamping sampai batas waktu pencarian.",
    requiredData: [],
    referenceIdField: "assignmentId",
  },

  ASSIGNMENT_UNFULFILLED_ADMIN: {
    eventType: "ASSIGNMENT_UNFULFILLED",
    notificationType: "ASSIGNMENT_UNFULFILLED",
    title: "Jadwal Pendampingan Belum Terpenuhi",
    body: "Penugasan #{{assignmentId}} untuk mahasiswa {{studentName}} tidak terpenuhi karena tidak ditemukan pendamping sampai cutoff H-15.",
    requiredData: ["assignmentId", "studentName"],
    referenceIdField: "assignmentId",
  },

  // ==========================================================
  // ASSIGNMENT STARTED
  // ==========================================================

  ASSIGNMENT_STARTED_ADMIN: {
    eventType: "ASSIGNMENT_STARTED",
    notificationType: "ASSIGNMENT_STARTED",
    title: "Pendamping Mulai Bertugas",
    body: "{{mentorName}} telah mengonfirmasi dimulainya pelaksanaan penugasan #{{assignmentId}}.",
    requiredData: ["mentorName", "assignmentId"],
    referenceIdField: "assignmentId",
  },

  // ==========================================================
  // ASSIGNMENT ATTENDANCE UNCONFIRMED
  // ==========================================================

  ASSIGNMENT_ATTENDANCE_UNCONFIRMED_ADMIN: {
    eventType: "ASSIGNMENT_ATTENDANCE_UNCONFIRMED",
    notificationType: "ASSIGNMENT_ATTENDANCE_UNCONFIRMED",
    title: "Jadwal Pendampingan Belum Terpenuhi",
    body: "Jadwal pendampingan mahasiswa {{studentName}} belum terpenuhi karena tanggal pelaksanaan telah lewat tanpa konfirmasi kehadiran.",
    requiredData: ["studentName"],
    referenceIdField: "assignmentId",
  },

  // ==========================================================
  // ASSIGNMENT UPCOMING
  // ==========================================================

  ASSIGNMENT_UPCOMING_STUDENT: {
    eventType: "ASSIGNMENT_UPCOMING",
    notificationType: "ASSIGNMENT_UPCOMING",
    title: "Jadwal Pendampingan Akan Segera Dimulai",
    body: "Jadwal pendampingan Anda akan segera dimulai pada {{startAt}}. Pendamping: {{mentorName}}.",
    requiredData: ["startAt", "mentorName"],
    referenceIdField: "assignmentId",
  },
} as const;

export type NotificationTemplateKey = keyof typeof notificationTemplates;

export type NotificationEventType =
  (typeof notificationTemplates)[NotificationTemplateKey]["eventType"];

export type NotificationTemplate =
  (typeof notificationTemplates)[NotificationTemplateKey];
