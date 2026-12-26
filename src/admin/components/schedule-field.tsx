import { Input, Select } from "@medusajs/ui"
import { useState } from "react"

const PRESETS = [
  { value: "*/5 * * * *", label: "Every 5 minutes" },
  { value: "*/15 * * * *", label: "Every 15 minutes" },
  { value: "*/30 * * * *", label: "Every 30 minutes" },
  { value: "0 * * * *", label: "Every hour" },
  { value: "0 */6 * * *", label: "Every 6 hours" },
  { value: "0 */12 * * *", label: "Every 12 hours" },
] as const

const DAILY = "daily"
const CUSTOM = "custom"
const DEFAULT_DAILY = "0 2 * * *"

/** "30 2 * * *" -> "02:30"; null when the schedule is not once a day. */
function toDailyTime(schedule: string): string | null {
  const match = schedule.trim().match(/^(\d{1,2}) (\d{1,2}) \* \* \*$/)
  if (!match) return null
  const [, minute = "0", hour = "0"] = match
  return `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`
}

/** "02:30" -> "30 2 * * *" */
function toDailyCron(time: string): string | null {
  const [hour, minute] = time.split(":").map(Number)
  const isComplete = Number.isInteger(hour) && Number.isInteger(minute)
  return isComplete ? `${minute} ${hour} * * *` : null
}

function modeOf(schedule: string): string {
  if (PRESETS.some((preset) => preset.value === schedule)) return schedule
  return toDailyTime(schedule) ? DAILY : CUSTOM
}

type Props = { label: string; value: string; disabled: boolean; onChange: (schedule: string) => void }

/** Pick a common schedule, a daily time, or type a cron expression. */
export const ScheduleField = ({ label, value, disabled, onChange }: Props) => {
  // "Custom" stays selected even while the typed cron happens to equal a preset.
  const [isCustom, setIsCustom] = useState(false)
  const mode = isCustom ? CUSTOM : modeOf(value)

  const changeMode = (next: string) => {
    setIsCustom(next === CUSTOM)
    if (next === CUSTOM) return
    onChange(next === DAILY ? DEFAULT_DAILY : next)
  }

  return (
    <div className="flex items-center gap-2">
      <div style={{ width: 170 }}>
        <Select size="small" value={mode} onValueChange={changeMode} disabled={disabled}>
          <Select.Trigger aria-label={`${label}: how often`}>
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            {PRESETS.map((preset) => (
              <Select.Item key={preset.value} value={preset.value}>
                {preset.label}
              </Select.Item>
            ))}
            <Select.Item value={DAILY}>Every day at…</Select.Item>
            <Select.Item value={CUSTOM}>Custom (cron)</Select.Item>
          </Select.Content>
        </Select>
      </div>
      {mode === DAILY && (
        <div style={{ width: 120 }}>
          <Input
            type="time"
            size="small"
            aria-label={`${label}: time`}
            value={toDailyTime(value) ?? ""}
            disabled={disabled}
            onChange={(event) => {
              const cron = toDailyCron(event.target.value)
              if (cron) onChange(cron)
            }}
          />
        </div>
      )}
      {mode === CUSTOM && (
        <div style={{ width: 150 }}>
          <Input
            size="small"
            aria-label={`${label}: cron`}
            placeholder="0 2 * * 1-5"
            value={value}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
      )}
    </div>
  )
}
