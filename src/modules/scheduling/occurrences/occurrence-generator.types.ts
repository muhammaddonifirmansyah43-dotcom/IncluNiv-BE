export interface ActiveSemester {
  id: number;
  startDate: Date;
  endDate: Date;
}

export interface StudentClassSchedule {
  id: number;
  studentId: number;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  location: string | null;
}

export interface GenerateOccurrenceInput {
  now: Date;
}

export interface OccurrenceCandidate {
  classScheduleId: number;
  occurrenceDate: Date;
  startAt: Date;
  endAt: Date;
}