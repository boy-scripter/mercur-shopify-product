import { defineRouteConfig } from "@medusajs/admin-sdk"
import { CloudArrowDown } from "@medusajs/icons"
import { Button, Container, DropdownMenu, Heading, StatusBadge, Table, Text, toast, usePrompt } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { DeleteProductModal } from "../../components/delete-product-modal"
import { FilterSelect } from "../../components/filter-select"
import { LogsTable } from "../../components/logs-table"
import { ManualSyncModal } from "../../components/manual-sync-modal"
import { PreviewDiffModal } from "../../components/preview-diff-modal"
import { RunCard } from "../../components/run-card"
import { SyncOptionsModal } from "../../components/sync-options-modal"
import { TextDetailModal } from "../../components/text-detail-modal"
import { TruncatedText } from "../../components/truncated-text"
import { client } from "../../lib/client"
import type { SyncRow, SyncStatus } from "../../lib/routes"
import { toastError } from "../../lib/toast-error"

const PAGE_SIZE = 20
const QUERY_KEY = ["shopify-sync", "products"]
const STATUSES: SyncStatus[] = ["pending", "queued", "synced", "failed", "deleted"]

const STATUS_LABEL: Record<SyncStatus, string> = {
  pending: "Not synced",
  queued: "Waiting",
  synced: "Synced",
  failed: "Failed",
  deleted: "Deleted",
}

const STATUS_COLOR: Record<SyncStatus, "grey" | "blue" | "green" | "red" | "orange"> = {
  pending: "grey",
  queued: "blue",
  synced: "green",
  failed: "red",
  deleted: "orange",
}

const ShopifySyncPage = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const prompt = usePrompt()
  const [page, setPage] = useState(0)
  const [status, setStatus] = useState<SyncStatus | undefined>()
  const [tab, setTab] = useState<"products" | "logs">("products")
  const [manualOpen, setManualOpen] = useState(false)
  const [previewRow, setPreviewRow] = useState<string | null>(null)
  const [syncRow, setSyncRow] = useState<SyncRow | null>(null)
  const [deleteRow, setDeleteRow] = useState<SyncRow | null>(null)
  const [errorDetail, setErrorDetail] = useState<{ title: string; body: string } | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: [...QUERY_KEY, page, status],
    queryFn: () =>
      client.admin.shopifySync.products.query({
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
        status,
      }),
    refetchInterval: 5000, // rows move pending -> queued -> synced in the background
  })

  // Products, runs and logs all live under ["shopify-sync", ...].
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["shopify-sync"] })
  const onError = toastError

  const pull = useMutation({
    mutationFn: () => client.admin.shopifySync.pull.mutate({}),
    onSuccess: () => toast.success("Pulling products from Shopify"),
    onError,
  })
  const syncUnsynced = useMutation({
    mutationFn: () => client.admin.shopifySync.syncUnsynced.mutate({}),
    onSuccess: ({ queued }) => (refresh(), toast.success(queued ? `Sync run started: ${queued} products` : "Nothing to sync")),
    onError,
  })
  const syncAll = useMutation({
    mutationFn: () => client.admin.shopifySync.syncAll.mutate({}),
    onSuccess: ({ queued }) => (refresh(), toast.success(queued ? `Sync run started: ${queued} products` : "Nothing to sync")),
    onError,
  })
  const syncPrices = useMutation({
    mutationFn: () => client.admin.shopifySync.syncPrices.mutate({}),
    onSuccess: () => toast.success("Syncing prices from Shopify"),
    onError,
  })
  const retry = useMutation({
    mutationFn: (id: string) => client.admin.shopifySync.products.$id.retry.mutate({ $id: id }),
    onSuccess: () => (refresh(), toast.success("Product queued again")),
    onError,
  })
  const confirmSyncAll = async () => {
    const isConfirmed = await prompt({
      title: "Sync all products?",
      description: "Re-syncs every product from the stored Shopify data. This can take a long time.",
      confirmText: "Sync all",
      cancelText: "Cancel",
      variant: "confirmation",
    })
    if (isConfirmed) syncAll.mutate()
  }

  /** Product detail pages are /products/:id (history router; basename handled by react-router). */
  const openProduct = (id: string) => navigate(`/products/${id}`)

  const pageCount = Math.max(1, Math.ceil((data?.count ?? 0) / PAGE_SIZE))

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading>Shopify Sync</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            One master product per Shopify product, one offer per vendor.
          </Text>
        </div>
        <div className="flex gap-2">
          <Button size="small" variant="secondary" onClick={() => setManualOpen(true)}>
            Manual Sync
          </Button>
          <Button size="small" variant="secondary" isLoading={pull.isPending} onClick={() => pull.mutate()}>
            Pull Products
          </Button>
          <Button size="small" variant="secondary" isLoading={syncUnsynced.isPending} onClick={() => syncUnsynced.mutate()}>
            Sync Unsynced
          </Button>
          <DropdownMenu>
            <DropdownMenu.Trigger asChild>
              <Button size="small" variant="secondary">
                More
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end">
              <DropdownMenu.Item onClick={confirmSyncAll}>Sync all products</DropdownMenu.Item>
              <DropdownMenu.Item onClick={() => syncPrices.mutate()}>Sync prices only</DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu>
          <Button size="small" variant="secondary" asChild>
            <Link to="/shopify-sync/settings">Settings</Link>
          </Button>
        </div>
      </div>

      <RunCard />

      <div className="flex gap-2 px-6 py-3">
        <Button size="small" variant={tab === "products" ? "primary" : "secondary"} onClick={() => setTab("products")}>
          Products
        </Button>
        <Button size="small" variant={tab === "logs" ? "primary" : "secondary"} onClick={() => setTab("logs")}>
          Webhook &amp; sync logs
        </Button>
      </div>

      {tab === "logs" && <LogsTable />}

      {tab === "products" && (
        <>
      <div className="flex items-center gap-2 px-6 py-3">
        <FilterSelect
          label="Filter by status"
          allLabel={`All (${STATUSES.reduce((sum, s) => sum + (data?.counts[s] ?? 0), 0)})`}
          options={STATUSES.map((s) => ({ value: s, label: `${STATUS_LABEL[s]} (${data?.counts[s] ?? 0})` }))}
          value={status}
          onChange={(next) => {
            setStatus(next)
            setPage(0)
          }}
        />
      </div>

      <div style={{ overflowX: "auto" }}>
        <Table style={{ tableLayout: "fixed", minWidth: 1100 }}>
        <Table.Header>
          <Table.Row>
            <Table.HeaderCell>Product</Table.HeaderCell>
            <Table.HeaderCell style={{ width: 150 }}>Shopify ID</Table.HeaderCell>
            <Table.HeaderCell style={{ width: 120 }}>Status</Table.HeaderCell>
            <Table.HeaderCell style={{ width: 85 }}>Attempts</Table.HeaderCell>
            <Table.HeaderCell>Last error</Table.HeaderCell>
            <Table.HeaderCell style={{ width: 185 }}>Synced</Table.HeaderCell>
            <Table.HeaderCell style={{ width: 255 }} />
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {!isLoading && !data?.products.length && (
            <Table.Row>
              <td colSpan={7} style={{ padding: "12px 16px" }}>
                <Text size="small" className="text-ui-fg-subtle">
                  No products here yet. Use Pull Products to import them from Shopify.
                </Text>
              </td>
            </Table.Row>
          )}
          {data?.products.map((row) => (
            <Table.Row key={row.id}>
              <Table.Cell>
                <TruncatedText text={row.title} />
              </Table.Cell>
              <Table.Cell>
                <TruncatedText text={row.shopify_product_id} />
              </Table.Cell>
              <Table.Cell>
                <StatusBadge color={STATUS_COLOR[row.status]}>{STATUS_LABEL[row.status]}</StatusBadge>
              </Table.Cell>
              <Table.Cell>{row.attempts}</Table.Cell>
              <Table.Cell>
                <TruncatedText
                  text={row.last_error}
                  onOpen={() => setErrorDetail({ title: row.title, body: row.last_error ?? "" })}
                />
              </Table.Cell>
              <Table.Cell>
                <TruncatedText text={row.synced_at ? new Date(row.synced_at).toLocaleString() : null} />
              </Table.Cell>
              <Table.Cell className="whitespace-nowrap">
                <div className="flex gap-2">
                  <Button size="small" variant="secondary" onClick={() => setPreviewRow(row.id)}>
                    Preview
                  </Button>
                  {row.status === "failed" && (
                    <Button size="small" variant="secondary" isLoading={retry.isPending} onClick={() => retry.mutate(row.id)}>
                      Retry
                    </Button>
                  )}
                  <DropdownMenu>
                    <DropdownMenu.Trigger asChild>
                      <Button size="small" variant="secondary">
                        More
                      </Button>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Content align="end">
                      <DropdownMenu.Item
                        disabled={!row.product_id}
                        onClick={() => row.product_id && openProduct(row.product_id)}
                      >
                        Open master product
                      </DropdownMenu.Item>
                      <DropdownMenu.Item onClick={() => setSyncRow(row)}>Sync options…</DropdownMenu.Item>
                      <DropdownMenu.Item onClick={() => setDeleteRow(row)}>Delete…</DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu>
                </div>
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
        </Table>
      </div>

      <Table.Pagination
        count={data?.count ?? 0}
        pageSize={PAGE_SIZE}
        pageIndex={page}
        pageCount={pageCount}
        canPreviousPage={page > 0}
        canNextPage={page + 1 < pageCount}
        previousPage={() => setPage((p) => Math.max(0, p - 1))}
        nextPage={() => setPage((p) => p + 1)}
      />
        </>
      )}

      <ManualSyncModal open={manualOpen} onClose={() => setManualOpen(false)} onDone={refresh} />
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
        onDone={() => setPreviewRow(null)}
      />
      <TextDetailModal
        open={!!errorDetail}
        title={errorDetail ? `Last error · ${errorDetail.title}` : ""}
        body={errorDetail?.body ?? ""}
        onClose={() => setErrorDetail(null)}
      />
    </Container>
  )
}

export const config = defineRouteConfig({
  label: "Shopify Sync",
  icon: CloudArrowDown,
})

export default ShopifySyncPage
