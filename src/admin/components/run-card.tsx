import { Button, StatusBadge, Text, toast, usePrompt } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { client } from "../lib/client"
import type { RunRow } from "../lib/routes"
import { toastError } from "../lib/toast-error"
import { TextDetailModal } from "./text-detail-modal"

const idleText = (seconds: number) =>
  seconds < 90 ? `${seconds}s` : seconds < 5400 ? `${Math.round(seconds / 60)} min` : `${Math.round(seconds / 3600)} h`

const failuresText = (run: RunRow) =>
  (run.failures ?? []).map((f) => `${f.handle}: ${f.error}`).join("\n\n") || "No details recorded."

/**
 * Progress of the current Sync Unsynced / Sync All run, with Resume (stuck) and Cancel.
 * Shows the result of the last run when nothing is running.
 */
export const RunCard = () => {
  const queryClient = useQueryClient()
  const prompt = usePrompt()
  const [failuresOf, setFailuresOf] = useState<RunRow | null>(null)

  const { data } = useQuery({
    queryKey: ["shopify-sync", "runs"],
    queryFn: () => client.admin.shopifySync.runs.query(),
    refetchInterval: 5000,
  })

  const done = () => queryClient.invalidateQueries({ queryKey: ["shopify-sync"] })
  const resume = useMutation({
    mutationFn: (id: string) => client.admin.shopifySync.runs.$id.resume.mutate({ $id: id }),
    onSuccess: () => (done(), toast.success("Run resumed")),
    onError: toastError,
  })
  const cancel = useMutation({
    mutationFn: (id: string) => client.admin.shopifySync.runs.$id.cancel.mutate({ $id: id }),
    onSuccess: () => (done(), toast.success("Run cancelled")),
    onError: toastError,
  })

  const confirmCancel = async (id: string) => {
    const isConfirmed = await prompt({
      title: "Cancel this run?",
      description: "Products already synced stay synced.",
      confirmText: "Cancel run",
      cancelText: "Keep running",
    })
    if (isConfirmed) cancel.mutate(id)
  }

  const active = data?.active ?? null
  const last = data?.recent.find((run) => run.status !== "running") ?? null
  if (!active && !last) return null

  if (active) {
    const percent = active.total ? Math.min(100, Math.round((active.next_index / active.total) * 100)) : 0
    return (
      <div className="flex flex-col gap-2 px-6 py-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Text size="small" weight="plus">
              {active.type === "all" ? "Sync all" : "Sync unsynced"}: {active.next_index} / {active.total}
            </Text>
            {active.stuck ? (
              <StatusBadge color="red">Stuck</StatusBadge>
            ) : (
              <StatusBadge color="blue">Running</StatusBadge>
            )}
          </div>
          <div className="flex gap-2">
            {active.stuck && (
              <Button size="small" isLoading={resume.isPending} onClick={() => resume.mutate(active.id)}>
                Resume
              </Button>
            )}
            <Button
              size="small"
              variant="secondary"
              isLoading={cancel.isPending}
              onClick={() => confirmCancel(active.id)}
            >
              Cancel
            </Button>
          </div>
        </div>

        <div className="bg-ui-bg-subtle h-2 w-full overflow-hidden rounded-full">
          <div className="bg-ui-bg-interactive h-2 rounded-full" style={{ width: `${percent}%` }} />
        </div>

        <Text size="small" className="text-ui-fg-subtle">
          {active.succeeded} synced · {active.failed} failed · {active.skipped} skipped · batches of {active.batch_size}
          {active.stuck && ` · no progress for ${idleText(active.idle_seconds)}, press Resume`}
          {active.resumes > 0 && ` · resumed ${active.resumes}×`}
        </Text>
        {active.failed > 0 && (
          <div>
            <Button size="small" variant="transparent" onClick={() => setFailuresOf(active)}>
              View failures
            </Button>
          </div>
        )}

        <TextDetailModal
          open={!!failuresOf}
          title="Failed products in this run"
          body={failuresOf ? failuresText(failuresOf) : ""}
          onClose={() => setFailuresOf(null)}
        />
      </div>
    )
  }

  return (
    <div className="flex items-center justify-between gap-3 px-6 py-3">
      <Text size="small" className="text-ui-fg-subtle">
        Last run {last!.status === "cancelled" ? "(cancelled)" : ""}: {last!.succeeded} synced, {last!.failed} failed,{" "}
        {last!.skipped} skipped
        {last!.finished_at ? ` · ${new Date(last!.finished_at).toLocaleString()}` : ""}
      </Text>
      {last!.failed > 0 && (
        <Button size="small" variant="transparent" onClick={() => setFailuresOf(last)}>
          View failures
        </Button>
      )}
      <TextDetailModal
        open={!!failuresOf}
        title="Failed products in this run"
        body={failuresOf ? failuresText(failuresOf) : ""}
        onClose={() => setFailuresOf(null)}
      />
    </div>
  )
}
