/**
 * Small 5-field cron matcher (minute hour day month weekday) with time zone support.
 * Supports `*`, lists (1,2), ranges (1-5) and steps (star/5, 0-30/10).
 * Medusa fixes a job's cron at boot; the plugin's jobs tick every minute and use this
 * to check the schedule saved in the admin.
 */

const MINUTE_MS = 60_000
const DAYS_AHEAD = 8

type Field = { readonly values: ReadonlySet<number>; readonly isAny: boolean }

type Cron = {
  readonly minute: Field
  readonly hour: Field
  readonly day: Field
  readonly month: Field
  readonly weekday: Field
}

type ClockParts = { minute: number; hour: number; day: number; month: number; weekday: number }

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

const RANGES = {
  minute: [0, 59],
  hour: [0, 23],
  day: [1, 31],
  month: [1, 12],
  weekday: [0, 7],
} as const

function parseField(text: string, [min, max]: readonly [number, number]): Field {
  const values = new Set<number>()

  for (const part of text.split(",")) {
    const match = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/)
    if (!match) throw new Error(`"${part}" is not a valid cron value`)

    const [, range = "*", stepText] = match
    const step = stepText === undefined ? 1 : Number(stepText)
    const [startText, endText] = range.split("-")
    const isSingleValue = endText === undefined && stepText === undefined
    const start = range === "*" ? min : Number(startText)
    let end = max
    if (endText !== undefined) end = Number(endText)
    else if (range !== "*" && isSingleValue) end = start

    const isInRange = start >= min && end <= max && start <= end && step >= 1
    if (!isInRange) throw new Error(`"${part}" is outside ${min}-${max}`)
    for (let value = start; value <= end; value += step) values.add(value)
  }

  return { values, isAny: text.startsWith("*") }
}

/** Throws a readable error when the expression is not valid. */
export function parseCron(expression: string): Cron {
  const fields = expression.trim().split(/\s+/)
  const [minute, hour, day, month, weekday] = fields
  const hasFiveFields =
    fields.length === 5 && minute && hour && day && month && weekday
  if (!hasFiveFields) {
    throw new Error("A cron schedule needs 5 parts: minute hour day month weekday")
  }

  const weekdays = parseField(weekday, RANGES.weekday)
  const normalizedWeekdays = new Set([...weekdays.values].map((value) => value % 7)) // 7 = Sunday too
  return {
    minute: parseField(minute, RANGES.minute),
    hour: parseField(hour, RANGES.hour),
    day: parseField(day, RANGES.day),
    month: parseField(month, RANGES.month),
    weekday: { values: normalizedWeekdays, isAny: weekdays.isAny },
  }
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone })
    return true
  } catch {
    return false
  }
}

/** The server's own time zone: what schedules used before they could be edited. */
export const serverTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone

function clockReader(timeZone: string): (time: number) => ClockParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    minute: "numeric",
    hour: "numeric",
    day: "numeric",
    month: "numeric",
    weekday: "short",
  })
  return (time) => {
    const parts = new Map(formatter.formatToParts(time).map((part) => [part.type, part.value]))
    return {
      minute: Number(parts.get("minute")),
      hour: Number(parts.get("hour")),
      day: Number(parts.get("day")),
      month: Number(parts.get("month")),
      weekday: WEEKDAYS.indexOf(parts.get("weekday") ?? ""),
    }
  }
}

function matches(cron: Cron, clock: ClockParts): boolean {
  const isTimeMatch =
    cron.minute.values.has(clock.minute) &&
    cron.hour.values.has(clock.hour) &&
    cron.month.values.has(clock.month)
  if (!isTimeMatch) return false

  const isDayMatch = cron.day.values.has(clock.day)
  const isWeekdayMatch = cron.weekday.values.has(clock.weekday)
  // Standard cron rule: when both day fields are restricted, either one is enough.
  const areBothRestricted = !cron.day.isAny && !cron.weekday.isAny
  return areBothRestricted ? isDayMatch || isWeekdayMatch : isDayMatch && isWeekdayMatch
}

/**
 * Does the schedule fire at this minute? When clocks jump forward (02:00 -> 03:00), a run inside
 * the skipped hour fires at the first minute after the jump instead of being lost.
 */
function firesAt(cron: Cron, readClock: (time: number) => ClockParts, time: number): boolean {
  const clock = readClock(time)
  if (matches(cron, clock)) return true

  const couldFollowJump = clock.minute === 0
  if (!couldFollowJump) return false
  const previous = readClock(time - MINUTE_MS)
  const isJump = previous.minute === 59 && (previous.hour + 2) % 24 === clock.hour
  if (!isJump) return false

  const skippedHour = (previous.hour + 1) % 24
  return [...cron.minute.values].some((minute) => matches(cron, { ...clock, hour: skippedHour, minute }))
}

const floorToMinute = (time: number) => Math.floor(time / MINUTE_MS) * MINUTE_MS

/** True when the schedule had a run time after `after`, up to and including `now`. */
export function hadRunBetween(expression: string, timeZone: string, after: Date, now: Date): boolean {
  const cron = parseCron(expression)
  const readClock = clockReader(timeZone)
  for (let time = floorToMinute(now.getTime()); time > after.getTime(); time -= MINUTE_MS) {
    if (firesAt(cron, readClock, time)) return true
  }
  return false
}

/** Next run time after `from`, or null when there is none in the next 8 days. */
export function nextRun(expression: string, timeZone: string, from: Date): Date | null {
  const cron = parseCron(expression)
  const readClock = clockReader(timeZone)
  const start = floorToMinute(from.getTime()) + MINUTE_MS
  const end = start + DAYS_AHEAD * 24 * 60 * MINUTE_MS
  for (let time = start; time < end; time += MINUTE_MS) {
    if (firesAt(cron, readClock, time)) return new Date(time)
  }
  return null
}
