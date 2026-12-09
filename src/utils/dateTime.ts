export const APP_TIME_ZONE = "Asia/Jakarta";

export interface JakartaDateTimeParts {
  year: number;
  month: number;
  day: number;
  dayOfWeek: number;
  hour: number;
  minute: number;
  second: number;
}

const jakartaDateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
  hourCycle: "h23",
});

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getJakartaDateTimeParts(
  date: Date
): JakartaDateTimeParts {
  if (Number.isNaN(date.getTime())) {
    throw new Error("Tanggal tidak valid");
  }

  const parts = jakartaDateTimeFormatter.formatToParts(date);

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    dayOfWeek: WEEKDAY_MAP[values.weekday],
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

export function getJakartaDayOfWeek(date: Date): number {
  return getJakartaDateTimeParts(date).dayOfWeek;
}

export function getJakartaMinutesOfDay(date: Date): number {
  const parts = getJakartaDateTimeParts(date);

  return parts.hour * 60 + parts.minute;
}
