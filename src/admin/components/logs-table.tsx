import { Button, Input, StatusBadge, Table, Text } from "@medusajs/ui"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { client } from "../lib/client"
import type { LogSource, LogStatus, SyncLogRow } from "../lib/routes"
import { TextDetailModal } from "./text-detail-modal"
import { TruncatedText } from "./truncated-text"

const PAGE_SIZE = 20
const SEARCH_DELAY_MS = 400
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

const SELECT_CLASS = "bg-ui-bg-field text-ui-fg-base shadow-borders-base rounded-md px-2 py-1 text-sm"

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)

const productUrl = (row: SyncLogRow) =>
  row.shop_domain && row.handle ? `https://${row.shop_domain}/products/${row.handle}` : null

/** Everything the plugin received or ran: webhook deliveries, manual syncs, batches, pulls, price syncs. */
export const LogsTable = () => {
  const [page, setPage] = useState(0)
  const [status, setStatus] = useState<LogStatus | undefined>()
  const [source, setSource] = useState<LogSource | undefined>()
  const [search, setSearch] = useState("")
  const [detail, setDetail] = useState<SyncLogRow | null>(null)

  const [q, setQ] = useState<string | undefined>()

  // Search only after typing stops, not on every key press.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search.trim() || undefined)
      setPage(0)
    }, SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [search])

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
    placeholderData: keepPreviousData, // no empty flash while a new filter loads
  })

  const pageCount = Math.max(1, Math.ceil((data?.count ?? 0) / PAGE_SIZE))

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-6 py-3">
        <select
          aria-label="Filter by status"
          className={SELECT_CLASS}
          value={status ?? ""}
          onChange={(event) => {
            setStatus(STATUSES.find((s) => s === event.target.value))
            setPage(0)
          }}
        >
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {capitalize(s)}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by source"
          className={SELECT_CLASS}
          value={source ?? ""}
          onChange={(event) => {
            setSource(SOURCES.find((s) => s === event.target.value))
            setPage(0)
          }}
        >
          <option value="">All sources</option>
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {capitalize(s)}
            </option>
          ))}
        </select>
        <div className="ml-auto w-64">
          <Input
            size="small"
            aria-label="Search logs"
            placeholder="Search handle, product id, webhook id"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>

      <div style={{ overflowX: "auto" }}>
        <Table style={{ tableLayout: "fixed", minWidth: 1100 }}>
        <Table.Header>
          <Table.Row>
            <Table.HeaderCell style={{ width: 190 }}>Time</Table.HeaderCell>
            <Table.HeaderCell style={{ width: 90 }}>Source</Table.HeaderCell>
            <Table.HeaderCell>Topic / URL</Table.HeaderCell>
            <Table.HeaderCell>Product</Table.HeaderCell>
            <Table.HeaderCell style={{ width: 140 }}>Status</Table.HeaderCell>
            <Table.HeaderCell>Result</Table.HeaderCell>
            <Table.HeaderCell style={{ width: 75 }}>Took</Table.HeaderCell>
            <Table.HeaderCell style={{ width: 110 }} />
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {!isLoading && !data?.logs.length && (
            <Table.Row>
              <td colSpan={8} style={{ padding: "12px 16px" }}>
                <Text size="small" className="text-ui-fg-subtle">
                  {status || source || q
                    ? "No log entries match these filters."
                    : "No log entries yet. Webhook deliveries and syncs show up here."}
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
                  <TruncatedText text={row.topic} />
                  {row.url && (
                    <Text as="div" size="xsmall" className="text-ui-fg-subtle">
                      <TruncatedText text={row.url} />
                    </Text>
                  )}
                </Table.Cell>
                <Table.Cell>
                  {link ? (
                    <a href={link} target="_blank" rel="noreferrer" className="text-ui-fg-interactive">
                      <TruncatedText text={row.handle} />
                    </a>
                  ) : (
                    <TruncatedText text={row.handle ?? row.shopify_product_id} />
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
                <Table.Cell>
                  <TruncatedText
                    text={row.error ?? row.message}
                    onOpen={row.error ? () => setDetail(row) : undefined}
                  />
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

      <TextDetailModal
        open={!!detail}
        title={detail ? `${detail.source} · ${detail.status}` : ""}
        body={detail ? JSON.stringify(detail, null, 2) : ""}
        onClose={() => setDetail(null)}
      />
    </>
  )
}
