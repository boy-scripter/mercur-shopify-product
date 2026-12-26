import { Button, Container, Heading, Input, Label, Switch, Text, toast } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Link } from "react-router-dom"
import { JobsCard } from "../../../components/jobs-card"
import { WebhooksCard } from "../../../components/webhooks-card"
import { client } from "../../../lib/client"
import { toMessage } from "../../../lib/format-error"
import type { JobKey, JobSettings, ShopifySyncSettings } from "../../../lib/routes"
import { toastError } from "../../../lib/toast-error"

const QUERY_KEY = ["shopify-sync", "settings"]
const REFRESH_MS = 10_000

type NumberKey = "batch_size" | "log_retention_days" | "stuck_minutes" | "auto_resume_max"

const NUMBER_FIELDS: readonly { key: NumberKey; label: string; hint: string; max: number }[] = [
  { key: "batch_size", label: "Products per batch", hint: "Used by the next bulk sync.", max: 500 },
  { key: "log_retention_days", label: "Keep logs for (days)", hint: "Older logs are deleted.", max: 3650 },
  {
    key: "stuck_minutes",
    label: "Stuck after (minutes)",
    hint: "A bulk sync with no progress for this long counts as stuck.",
    max: 1440,
  },
  { key: "auto_resume_max", label: "Automatic resumes per sync", hint: "After this it waits for you.", max: 100 },
]

const ShopifySyncSettingsPage = () => {
  const queryClient = useQueryClient()
  // Only set while there are unsaved edits, so background refreshes never overwrite them.
  const [draft, setDraft] = useState<ShopifySyncSettings | null>(null)

  const { data, error } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => client.admin.shopifySync.settings.query(),
    refetchInterval: REFRESH_MS, // job results change in the background
  })

  const save = useMutation({
    mutationFn: (settings: ShopifySyncSettings) => client.admin.shopifySync.settings.mutate(settings),
    onSuccess: (saved) => {
      queryClient.setQueryData(QUERY_KEY, saved)
      queryClient.invalidateQueries({ queryKey: QUERY_KEY })
      setDraft(null)
      toast.success("Settings saved")
    },
    onError: toastError,
  })

  const settings = draft ?? data?.settings
  if (!settings) {
    return (
      <Container>
        <Text size="small" className={error ? "text-ui-fg-error" : "text-ui-fg-subtle"}>
          {error ? `Could not load settings: ${toMessage(error)}` : "Loading settings…"}
        </Text>
      </Container>
    )
  }

  const change = (patch: Partial<ShopifySyncSettings>) => setDraft({ ...settings, ...patch })
  const changeJob = (key: JobKey, patch: Partial<JobSettings>) =>
    change({ jobs: { ...settings.jobs, [key]: { ...settings.jobs[key], ...patch } } })

  return (
    <div className="flex flex-col gap-3">
      <Container className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Heading>Shopify Sync settings</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Shopify credentials, currency and shipping profile stay in the server configuration.
          </Text>
        </div>
        <div className="flex items-center gap-2">
          <Button size="small" variant="secondary" asChild>
            <Link to="/shopify-sync">Back</Link>
          </Button>
          <Button size="small" variant="secondary" disabled={!draft || save.isPending} onClick={() => setDraft(null)}>
            Discard
          </Button>
          <Button size="small" disabled={!draft} isLoading={save.isPending} onClick={() => save.mutate(settings)}>
            Save
          </Button>
        </div>
      </Container>

      <WebhooksCard
        baseUrl={settings.webhook_base_url ?? ""}
        hasUnsavedChanges={!!draft}
        onBaseUrlChange={(value) => change({ webhook_base_url: value })}
      />

      <JobsCard
        settings={settings}
        jobs={data?.jobs ?? []}
        onJobChange={changeJob}
        onTimezoneChange={(timezone) => change({ timezone })}
      />

      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading level="h2">Sync options</Heading>
        </div>
        <div className="flex flex-wrap gap-4 px-6 py-4">
          {NUMBER_FIELDS.map(({ key, label, hint, max }) => (
            <div key={key} className="flex flex-col gap-1" style={{ width: 240 }}>
              <Label size="small" htmlFor={`shopify-${key}`}>
                {label}
              </Label>
              <Input
                id={`shopify-${key}`}
                type="number"
                size="small"
                min={1}
                max={max}
                value={settings[key] || ""}
                onChange={(event) => change({ [key]: Number(event.target.value) })}
              />
              <Text size="xsmall" className="text-ui-fg-subtle">
                {hint}
              </Text>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3 px-6 py-4">
          <Switch
            id="shopify-reconcile-deletes"
            checked={settings.reconcile_deletes}
            onCheckedChange={(checked) => change({ reconcile_deletes: checked })}
          />
          <div>
            <Label size="small" htmlFor="shopify-reconcile-deletes">
              Delete products that no longer exist in Shopify
            </Label>
            <Text size="small" className="text-ui-fg-subtle">
              When off, &quot;Check for missed changes&quot; only counts them.
            </Text>
          </div>
        </div>
      </Container>
    </div>
  )
}

export default ShopifySyncSettingsPage
