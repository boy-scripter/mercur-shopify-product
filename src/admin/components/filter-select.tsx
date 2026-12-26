import { Select } from "@medusajs/ui"

// The Medusa Select does not allow an empty item value.
const ALL = "all"

type Props<T extends string> = {
  label: string
  allLabel: string
  options: readonly { value: T; label: string }[]
  value: T | undefined
  onChange: (value: T | undefined) => void
}

/** Small filter dropdown with an "All" entry (`undefined`). */
export function FilterSelect<T extends string>({ label, allLabel, options, value, onChange }: Props<T>) {
  return (
    <div style={{ width: 180 }}>
      <Select
        size="small"
        value={value ?? ALL}
        onValueChange={(next) => onChange(options.find((option) => option.value === next)?.value)}
      >
        <Select.Trigger aria-label={label}>
          <Select.Value />
        </Select.Trigger>
        <Select.Content>
          <Select.Item value={ALL}>{allLabel}</Select.Item>
          {options.map((option) => (
            <Select.Item key={option.value} value={option.value}>
              {option.label}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    </div>
  )
}
