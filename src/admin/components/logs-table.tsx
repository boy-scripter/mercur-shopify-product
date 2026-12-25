import { Button, Input, StatusBadge, Table, Text } from "@medusajs/ui"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { client } from "../lib/client"
import type { LogSource, LogStatus, SyncLogRow } from "../lib/routes"
import { TextDetailModal } from "./text-detail-modal"

const PAGE_SIZE = 20
const STATUSES: LogStatus[] = [
  "received",
  "queued",
  "processing",
  "success",
  "failed",
  "ignored",
  "rejected",
  "error",
]
const SOURCES: LogSource[] = ["webhook", "manual", "bulk", "pull", "prices", "reconcile"]

const STATUS_COLOR: Record<LogStatus, "grey" | "blue" | "green" | "red" | "orange"> = {
  received: "grey",
  queued: "blue",
  processing: "orange",
  success: "green",
  failed: "red",
  ignored: "grey",
  rejected: "red",
  error: "red",
}

const productUrl = (row: SyncLogRow) =>
  row.shop_domain && row.handle ? `https://${row.shop_domain}/products/${row.handle}` : null

/** Everything the plugin received or ran: webhook deliveries, manual syncs, batches, pulls, price syncs. */
export const LogsTable = () => {
  const [page, setPage] = useState(0)
  const [status, setStatus] = useState<LogStatus | undefined>()
  const [source, setSource] = useState<LogSource | undefined>()
  const [search, setSearch] = useState("")
  const [detail, setDetail] = useState<SyncLogRow | null>(null)

  const q = search.trim() || undefined
  const { data, isLoading } = useQuery({
    queryKey: ["shopify-sync", "logs", page, status, source, q],
    queryFn: () =>
      client.admin.shopifySync.logs.query({
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
        status,
        source,
        q,
      }),
    refetchInterval: 5000,
  })

  const pageCount = Math.max(1, Math.ceil((data?.count ?? 0) / PAGE_SIZE))
  const reset = () => setPage(0)

  return (
    <>
      <div className="flex flex-col gap-2 px-6 py-3">
        <div className="flex flex-wrap gap-2">
          <Button size="small" variant={status ? "secondary" : "primary"} onClick={() => (setStatus(undefined), reset())}>
            All statuses
          </Button>
          {STATUSES.map((s) => (
            <Button key={s} size="small" variant={status === s ? "primary" : "secondary"} onClick={() => (setStatus(s), reset())}>
              {s}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="small" variant={source ? "secondary" : "primary"} onClick={() => (setSource(undefined), reset())}>
            All sources
          </Button>
          {SOURCES.map((s) => (
            <Button key={s} size="small" variant={source === s ? "primary" : "secondary"} onClick={() => (setSource(s), reset())}>
              {s}
            </Button>
          ))}
          <div className="ml-auto w-64">
            <Input
              size="small"
              placeholder="Search handle, product id, webhook id"
              value={search}
              onChange={(event) => (setSearch(event.target.value), reset())}
            />
          </div>
        </div>
      </div>

      <Table>
        <Table.Header>
          <Table.Row>
            <Table.HeaderCell>Time</Table.HeaderCell>
            <Table.HeaderCell>Source</Table.HeaderCell>
            <Table.HeaderCell>Topic / URL</Table.HeaderCell>
            <Table.HeaderCell>Product</Table.HeaderCell>
            <Table.HeaderCell>Status</Table.HeaderCell>
            <Table.HeaderCell>Result</Table.HeaderCell>
            <Table.HeaderCell>Took</Table.HeaderCell>
            <Table.HeaderCell />
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {!isLoading && !data?.logs.length && (
            <Table.Row>
              <td colSpan={8} style={{ padding: "12px 16px" }}>
                <Text size="small" className="text-ui-fg-subtle">
                  No log entries yet. Webhook deliveries and syncs show up here.
                </Text>
              </td>
            </Table.Row>
          )}
          {data?.logs.map((row) => {
            const link = productUrl(row)
            return (
              <Table.Row key={row.id}>
                <Table.Cell className="whitespace-nowrap">{new Date(row.created_at).toLocaleString()}</Table.Cell>
                <Table.Cell>{row.source}</Table.Cell>
                <Table.Cell>
                  <div>{row.topic ?? "-"}</div>
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    {row.url ?? ""}
                  </Text>
                </Table.Cell>
                <Table.Cell>
                  {link ? (
                    <a href={link} target="_blank" rel="noreferrer" className="text-ui-fg-interactive">
                      {row.handle}
                    </a>
                  ) : (
                    row.handle ?? row.shopify_product_id ?? "-"
                  )}
                </Table.Cell>
                <Table.Cell>
                  <StatusBadge color={STATUS_COLOR[row.status]}>{row.status}</StatusBadge>
                  {row.duplicates > 0 && (
                    <Text size="xsmall" className="text-ui-fg-subtle">
                      +{row.duplicates} duplicate{row.duplicates > 1 ? "s" : ""} skipped
                    </Text>
                  )}
                </Table.Cell>
                <Table.Cell className="max-w-[320px] truncate" title={row.error ?? row.message ?? undefined}>
                  {row.error ?? row.message ?? "-"}
                </Table.Cell>
                <Table.Cell>{row.duration_ms != null ? `${(row.duration_ms / 1000).toFixed(1)}s` : "-"}</Table.Cell>
                <Table.Cell>
                  <Button size="small" variant="secondary" onClick={() => setDetail(row)}>
                    Details
                  </Button>
                </Table.Cell>
              </Table.Row>
            )
          })}
        </Table.Body>
      </Table>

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

      <TextDetailModal
        open={!!detail}
        title={detail ? `${detail.source} · ${detail.status}` : ""}
        body={detail ? JSON.stringify(detail, null, 2) : ""}
        onClose={() => setDetail(null)}
      />
    </>
  )
}
