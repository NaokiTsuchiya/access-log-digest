const HOUR = 3_600_000;

const DAY = 24 * HOUR;

function localDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function offset(date: Date, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(date)
      .map((part) => [part.type, Number(part.value)]),
  ) as Record<string, number>;
  const asUtc = Date.UTC(
    parts["year"] as number,
    (parts["month"] as number) - 1,
    parts["day"] as number,
    parts["hour"] as number,
    parts["minute"] as number,
    parts["second"] as number,
  );
  return asUtc - (date.getTime() - date.getMilliseconds());
}

function startOfDay(day: string, timeZone: string): Date {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(year, month - 1, date);
  const first = guess - offset(new Date(guess), timeZone);
  return new Date(guess - offset(new Date(first), timeZone));
}

function nextDay(day: string): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, date) + DAY).toISOString().slice(0, 10);
}

// The last `days` complete calendar days in `timeZone` before `now`.
function previousDays(now: Date, days: number, timeZone: string): Period {
  const today = localDate(now, timeZone);
  let first = today;
  for (let index = 0; index < days; index += 1) {
    first = localDate(new Date(startOfDay(first, timeZone).getTime() - HOUR), timeZone);
  }
  const list: string[] = [];
  for (let day = first; day !== today; day = nextDay(day)) {
    list.push(day);
  }
  return { start: startOfDay(first, timeZone), end: startOfDay(today, timeZone), days: list };
}

export interface Period {
  start: Date;
  end: Date;
  days: string[];
}

export { localDate, previousDays, startOfDay };
