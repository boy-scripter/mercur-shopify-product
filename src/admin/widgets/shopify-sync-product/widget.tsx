import { defineWidgetConfig } from "@mercurjs/dashboard-sdk"
import { Button, Container, Heading, StatusBadge, Text } from "@medusajs/ui"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { DeleteProductModal } from "../../components/delete-product-modal"
import { PreviewDiffModal } from "../../components/preview-diff-modal"
import { SyncOptionsModal } from "../../components/sync-options-modal"
import { client } from "../../lib/client"
import type { SyncRow } from "../../lib/routes"

const STATUS_COLOR: Record<SyncRow["status"], "grey" | "blue" | "green" | "red" | "orange"> = {
  pending: "grey",
  queued: "blue",
  synced: "green",
  failed: "red",
  deleted: "orange",
}

/**
 * Product details page widget: shows the Shopify sync state of this master
 * product and lets an admin sync it straight from here (live fetch) or preview
 * the diff of the stored payload before queueing it.
 *
 * Mercur renders product detail widgets in the "product.detail.*" zones with
 * `data` = the product object itself.
 */
const ShopifySyncProductWidget = ({ data }: { data?: { id?: string } | null }) => {
  const productId = data?.id
  const queryClient = useQueryClient()
  const [syncRow, setSyncRow] = useState<SyncRow | null>(null)
  const [previewRow, setPreviewRow] = useState<string | null>(null)
  const [deleteRow, setDeleteRow] = useState<SyncRow | null>(null)

  const { data: result, isLoading } = useQuery({
    queryKey: ["shopify-sync", "by-product", productId],
    queryFn: () => client.admin.shopifySync.byProduct.$productId.query({ $productId: productId as string }),
    enabled: !!productId,
    refetchInterval: 5000,
  })
  const row = result?.row ?? null

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["shopify-sync", "by-product", productId] })

  if (!productId) return null

  return (
    <Container className="flex flex-col gap-2">
      <Heading level="h3">Shopify sync</Heading>

      {isLoading ? (
        <Text size="small" className="text-ui-fg-subtle">
          Checking Shopify sync state…
        </Text>
      ) : !row ? (
        <Text size="small" className="text-ui-fg-subtle">
          This product is not managed by the Shopify sync plugin. Use Admin → Shopify Sync → Pull
          Products to import it.
        </Text>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <StatusBadge color={STATUS_COLOR[row.status]}>{row.status}</StatusBadge>
            {row.synced_at && (
              <Text size="small" className="text-ui-fg-subtle">
                Last synced {new Date(row.synced_at).toLocaleString()}
              </Text>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="small" variant="secondary" onClick={() => setSyncRow(row)}>
              Sync…
            </Button>
            <Button size="small" variant="secondary" onClick={() => setPreviewRow(row.id)}>
              Preview diff
            </Button>
            <Button size="small" variant="danger" onClick={() => setDeleteRow(row)}>
              Delete…
            </Button>
          </div>
        </div>
      )}

      <SyncOptionsModal
        row={syncRow}
        onClose={() => setSyncRow(null)}
        onDone={() => setSyncRow(null)}
      />
      <DeleteProductModal
        row={deleteRow}
        onClose={() => setDeleteRow(null)}
        onDone={() => setDeleteRow(null)}
      />
      <PreviewDiffModal
        rowId={previewRow}
        onClose={() => setPreviewRow(null)}
        onDone={() => {
          setPreviewRow(null)
          refresh()
        }}
      />
    </Container>
  )
}

export const config = defineWidgetConfig({
  zone: "product.detail.after",
})

export default ShopifySyncProductWidget
