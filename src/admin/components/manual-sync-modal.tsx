import { Button, FocusModal, Heading, StatusBadge, Text, Textarea, toast } from "@medusajs/ui"
import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { toMessage } from "../lib/format-error"
import { client } from "../lib/client"
import type { ManualSyncResult } from "../lib/routes"

const MAX_HANDLES = 10

type Props = { open: boolean; onClose: () => void; onDone: () => void }

/** Sync 1..10 specific products by the handle in their URL, full flow, result shown inline. */
export const ManualSyncModal = ({ open, onClose, onDone }: Props) => {
  const [value, setValue] = useState("")
  const [results, setResults] = useState<ManualSyncResult[]>([])

  const entries = value
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)

  const sync = useMutation({
    mutationFn: (handles: string[]) => client.admin.shopifySync.syncManual.mutate({ handles }),
    onSuccess: ({ results }) => {
      setResults(results)
      onDone()
      const failed = results.filter((r) => !r.ok).length
      if (failed) toast.error(`${failed} of ${results.length} failed`)
      else toast.success(`${results.length} synced`)
    },
    onError: (error) => toast.error(toMessage(error)),
  })

  return (
    <FocusModal open={open} onOpenChange={(next) => !next && !sync.isPending && onClose()}>
      <FocusModal.Content>
        <FocusModal.Header>
          <Heading>Manual sync</Heading>
        </FocusModal.Header>
        <FocusModal.Body className="flex flex-col gap-4 overflow-auto p-6">
          <Text size="small" className="text-ui-fg-subtle">
            One handle or product URL per line (max {MAX_HANDLES}), e.g.{" "}
            <code>https://my-shop.com/products/blue-headphones</code> or <code>blue-headphones</code>. Each
            product is fetched live from Shopify and runs the full flow: master product, then vendor
            offers, one after another.
          </Text>

          <Textarea
            rows={6}
            value={value}
            placeholder={"blue-headphones\nhttps://my-shop.com/products/usb-c-cable"}
            onChange={(event) => setValue(event.target.value)}
            disabled={sync.isPending}
          />

          <div className="flex items-center gap-3">
            <Button
              isLoading={sync.isPending}
              disabled={!entries.length || entries.length > MAX_HANDLES}
              onClick={() => sync.mutate(entries)}
            >
              Sync {entries.length || ""} {entries.length === 1 ? "product" : "products"}
            </Button>
            {entries.length > MAX_HANDLES && (
              <Text size="small" className="text-ui-fg-error">
                Max {MAX_HANDLES} per run
              </Text>
            )}
          </div>

          {results.length > 0 && (
            <div className="flex flex-col gap-2">
              {results.map((result, index) => (
                <div key={`${result.input}-${index}`} className="rounded-md border p-3">
                  <div className="flex items-center gap-2">
                    <StatusBadge color={result.ok ? "green" : "red"}>
                      {result.ok ? "synced" : "failed"}
                    </StatusBadge>
                    <Text size="small" weight="plus">
                      {result.title ?? result.handle ?? result.input}
                    </Text>
                  </div>
                  {result.ok && result.product_id && (
                    <Text size="small" className="text-ui-fg-subtle mt-1">
                      Product {result.product_id}
                    </Text>
                  )}
                  {result.error && (
                    <Text size="small" className="text-ui-fg-error mt-1 whitespace-pre-wrap break-words">
                      {result.error}
                    </Text>
                  )}
                </div>
              ))}
            </div>
          )}
        </FocusModal.Body>
      </FocusModal.Content>
    </FocusModal>
  )
}
