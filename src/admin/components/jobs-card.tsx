import { Button, Container, Heading, Input, Label, StatusBadge, Switch, Text, toast } from "@medusajs/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { client } from "../lib/client"
import type { JobInfo, JobKey, JobSettings, ShopifySyncSettings } from "../lib/routes"
import { toastError } from "../lib/toast-error"
import { ScheduleField } from "./schedule-field"
import { TruncatedText } from "./truncated-text"

const JOBS: readonly { key: JobKey; title: string; description: string }[] = [
  {
    key: "reconcile",
    title: "Check for missed changes",
    description: "Compares all Shopify products with the stored data and syncs what changed.",
  },
  {
    key: "webhooks",
    title: "Check webhooks",
    description: "Creates the Shopify webhooks again if Shopify removed them.",
  },
  {
    key: "auto_resume",
    title: "Resume stuck syncs",
    description: "Continues a bulk sync that stopped making progress.",
  },
  { key: "purge", title: "Clean up logs", description: "Deletes old webhook and sync logs." },
]

const STATUS_COLOR = { running: "blue", success: "green", failed: "red" } as const

const formatTime = (value: string | null) => (value ? new Date(value).toLocaleString() : "-")

type Props = {
  settings: ShopifySyncSettings
  jobs: readonly JobInfo[]
  onJobChange: (key: JobKey, patch: Partial<JobSettings>) => void
  onTimezoneChange: (timezone: string) => void
}

/** On/off, schedule, last result and "Run now" for every background job. */
export const JobsCard = ({ settings, jobs, onJobChange, onTimezoneChange }: Props) => {
  const queryClient = useQueryClient()
  const runNow = useMutation({
    mutationFn: (key: JobKey) => client.admin.shopifySync.settings.jobs.$key.run.mutate({ $key: key }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["shopify-sync", "settings"], exact: true })
      toast.success("The job will start within a minute")
    },
    onError: toastError,
  })

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Background jobs</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          New times apply as soon as you save. No restart or redeploy is needed.
        </Text>
      </div>

      <div className="flex flex-col gap-2 px-6 py-4">
        <Label size="small" htmlFor="shopify-timezone">
          Time zone
        </Label>
        <div style={{ maxWidth: 300 }}>
          <Input
            id="shopify-timezone"
            size="small"
            placeholder="Asia/Kolkata"
            value={settings.timezone}
            onChange={(event) => onTimezoneChange(event.target.value)}
          />
        </div>
      </div>

      {JOBS.map(({ key, title, description }) => {
        const job = settings.jobs[key]
        const info = jobs.find((item) => item.key === key)
        return (
          <div key={key} className="flex flex-col gap-3 px-6 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Switch
                  aria-label={title}
                  checked={job.enabled}
                  onCheckedChange={(enabled) => onJobChange(key, { enabled })}
                />
                <div>
                  <Text size="small" weight="plus">
                    {title}
                  </Text>
                  <Text size="small" className="text-ui-fg-subtle">
                    {description}
                  </Text>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <ScheduleField
                  label={title}
                  value={job.schedule}
                  disabled={!job.enabled}
                  onChange={(schedule) => onJobChange(key, { schedule })}
                />
                <Button
                  size="small"
                  variant="secondary"
                  disabled={runNow.isPending || info?.run_requested || info?.status === "running"}
                  onClick={() => runNow.mutate(key)}
                >
                  {info?.run_requested ? "Starting…" : "Run now"}
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {info?.status && <StatusBadge color={STATUS_COLOR[info.status]}>{info.status}</StatusBadge>}
              <Text size="xsmall" className="text-ui-fg-subtle">
                Last run: {formatTime(info?.last_run_at ?? null)} · Next run: {formatTime(info?.next_run_at ?? null)}
              </Text>
            </div>
            {info?.message && (
              <Text as="div" size="xsmall" className="text-ui-fg-subtle">
                <TruncatedText text={info.message} />
              </Text>
            )}
          </div>
        )
      })}
    </Container>
  )
}
