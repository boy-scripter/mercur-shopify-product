import { Button, Checkbox, FocusModal, Heading, RadioGroup, Text, toast } from "@medusajs/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { client } from "../lib/client"
import type { SyncRow } from "../lib/routes"
import { toastError } from "../lib/toast-error"

type Props = { row: SyncRow | null; onClose: () => void; onDone: () => void }

type Combo = { source: "live" | "stored"; hardDelete: boolean }

const DONE_LABEL: Record<string, string> = {
  "live|false": "Synced from Shopify (live)",
  "stored|false": "Queued for sync from stored data",
  "live|true": "Hard-deleted and re-synced from Shopify",
  "stored|true": "Hard-deleted and re-synced from stored data",
}

/**
 * The one sync popup: choose the source (live Shopify vs stored data) and
 * optionally hard-delete the master product first. Replaces the separate
 * "Sync from Shopify" / "Sync stored data" / "Fresh sync" buttons.
 */
export const SyncOptionsModal = ({ row, onClose, onDone }: Props) => {
  const queryClient = useQueryClient()
  const [source, setSource] = useState<"live" | "stored">("live")
  const [hardDelete, setHardDelete] = useState(false)

  const run = useMutation({
    mutationFn: async ({ source, hardDelete }: Combo) => {
      if (!row) throw new Error("Nothing to sync")
      if (hardDelete) {
        return client.admin.shopifySync.products.$id.freshSync.mutate({ $id: row.id, source })
      }
      if (source === "live") {
        if (!row.handle) throw new Error("This product has no Shopify handle")
        const { results } = await client.admin.shopifySync.syncManual.mutate({ handles: [row.handle] })
        // The endpoint answers 200 even when a product fails; the outcome is in `results`.
        const failure = results.find((result) => !result.ok)
        if (failure) throw new Error(failure.error ?? "Sync failed")
        return results
      }
      return client.admin.shopifySync.products.$id.sync.mutate({ $id: row.id })
    },
    onSuccess: (_result, combo) => {
      toast.success(DONE_LABEL[`${combo.source}|${combo.hardDelete}`] ?? "Synced")
      queryClient.invalidateQueries({ queryKey: ["shopify-sync"] })
      onDone()
    },
    onError: (error) => {
      toastError(error)
      // A failed sync can still change the row and adds a log entry.
      queryClient.invalidateQueries({ queryKey: ["shopify-sync"] })
    },
  })

  const cancel = () => !run.isPending && onClose()

  return (
    <FocusModal open={!!row} onOpenChange={(next) => !next && cancel()}>
      <FocusModal.Content>
        <FocusModal.Header>
          <Heading>Sync “{row?.title ?? "product"}”</Heading>
        </FocusModal.Header>
        <FocusModal.Body className="flex flex-col gap-4 overflow-auto p-6">
          <Text size="small" className="text-ui-fg-subtle">
            Choose how to sync this product, then Proceed.
          </Text>

          <div className="flex flex-col gap-1">
            <Text size="small" weight="plus">
              Sync from
            </Text>
            <RadioGroup value={source} onValueChange={(value) => setSource(value as "live" | "stored")}>
              <RadioGroup.ChoiceBox
                value="live"
                label="Shopify (live)"
                description="Fetches the current product from Shopify, then runs the full sync."
                disabled={!row?.handle}
              />
              <RadioGroup.ChoiceBox
                value="stored"
                label="Stored data"
                description="Re-syncs from the last stored Shopify payload (no fetch)."
              />
            </RadioGroup>
            {!row?.handle && (
              <Text size="small" className="text-ui-fg-subtle">
                Live is unavailable: this row has no Shopify handle.
              </Text>
            )}
          </div>

          <div className="flex items-start gap-2">
            <Checkbox
              id="hard-delete"
              checked={hardDelete}
              onCheckedChange={(checked) => setHardDelete(checked === true)}
            />
            <div className="flex flex-col gap-1">
              <label htmlFor="hard-delete" className="text-ui-fg-base text-sm font-medium">
                Hard delete first, then sync from scratch
              </label>
              <Text size="small" className="text-ui-fg-subtle">
                Deletes the master product and its vendor offers, then recreates it — fixes stale
                options and variants.
              </Text>
            </div>
          </div>
          {hardDelete && (
            <Text size="small" className="text-ui-fg-error">
              This permanently removes the current master product before the sync.
            </Text>
          )}
        </FocusModal.Body>
        <FocusModal.Footer>
          <Button variant="secondary" onClick={cancel}>
            Cancel
          </Button>
          <Button
            variant={hardDelete ? "danger" : "primary"}
            isLoading={run.isPending}
            disabled={source === "live" && !row?.handle}
            onClick={() => run.mutate({ source, hardDelete })}
          >
            Proceed
          </Button>
        </FocusModal.Footer>
      </FocusModal.Content>
    </FocusModal>
  )
}
