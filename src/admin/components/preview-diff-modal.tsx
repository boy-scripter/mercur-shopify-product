import { Badge, Button, FocusModal, Heading, StatusBadge, Table, Text, toast } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { client } from "../lib/client"
import { toMessage } from "../lib/format-error"
import type { PreviewOutput } from "../lib/routes"
import { toastError } from "../lib/toast-error"

type Props = { rowId: string | null; onClose: () => void; onDone: () => void }

const ACTION_COLOR: Record<PreviewOutput["action"], "green" | "orange" | "grey"> = {
  create: "green",
  update: "orange",
  noop: "grey",
}

const VARIANT_COLOR: Record<string, "green" | "orange" | "red"> = {
  create: "green",
  update: "orange",
  remove: "red",
}

/** What a sync of one row would do: master product, variants, vendor offers. Nothing is written. */
export const PreviewDiffModal = ({ rowId, onClose, onDone }: Props) => {
  const queryClient = useQueryClient()

  const { data, isLoading, error } = useQuery({
    queryKey: ["shopify-sync", "preview", rowId],
    queryFn: () => client.admin.shopifySync.products.$id.preview.query({ $id: rowId as string }),
    enabled: !!rowId,
  })

  const queue = useMutation({
    mutationFn: () => client.admin.shopifySync.products.$id.sync.mutate({ $id: rowId as string }),
    onSuccess: ({ queued }) => {
      toast.success(`Queued ${data?.title ?? "product"} for sync (${queued})`)
      onDone()
      queryClient.invalidateQueries({ queryKey: ["shopify-sync", "products"] })
    },
    onError: toastError,
  })

  return (
    <FocusModal open={!!rowId} onOpenChange={(next) => !next && !queue.isPending && onClose()}>
      <FocusModal.Content>
        <FocusModal.Header>
          <div className="flex items-center gap-2">
            <Heading>Preview diff · {data?.title ?? "…"}</Heading>
            {data && (
              <StatusBadge color={ACTION_COLOR[data.action]}>
                would {data.action === "noop" ? "do nothing" : data.action}
              </StatusBadge>
            )}
          </div>
        </FocusModal.Header>
        <FocusModal.Body className="flex flex-col gap-4 overflow-auto p-6">
          {isLoading && <Text className="text-ui-fg-subtle">Computing what this sync would do…</Text>}
          {error && <Text className="text-ui-fg-error">Failed to build preview: {toMessage(error)}</Text>}

          {data?.action === "noop" && (
            <Text size="small" className="text-ui-fg-subtle">
              Everything is already up to date — the stored Shopify payload matches the master
              product and every vendor offer. Nothing to sync.
            </Text>
          )}

          {data && data.action !== "noop" && (
            <>
              {data.changed_fields.length > 0 && (
                <div className="flex flex-col gap-1">
                  <Text size="small" weight="plus">
                    Product fields
                  </Text>
                  <div className="flex flex-wrap gap-1">
                    {data.changed_fields.map((field) => (
                      <Badge key={field}>{field}</Badge>
                    ))}
                  </div>
                </div>
              )}

              {data.variants.length > 0 && (
                <div className="flex flex-col gap-1">
                  <Text size="small" weight="plus">
                    Variants
                  </Text>
                  <Table>
                    <Table.Header>
                      <Table.Row>
                        <Table.HeaderCell>Variant</Table.HeaderCell>
                        <Table.HeaderCell>SKU</Table.HeaderCell>
                        <Table.HeaderCell>Price</Table.HeaderCell>
                        <Table.HeaderCell>Action</Table.HeaderCell>
                      </Table.Row>
                    </Table.Header>
                    <Table.Body>
                      {data.variants.map((variant, index) => (
                        <Table.Row key={`${variant.title}-${index}`}>
                          <Table.Cell>
                            <div>{variant.title}</div>
                            {Object.keys(variant.options).length > 0 && (
                              <Text size="xsmall" className="text-ui-fg-subtle">
                                {Object.entries(variant.options)
                                  .map(([name, value]) => `${name}: ${value}`)
                                  .join(" · ")}
                              </Text>
                            )}
                          </Table.Cell>
                          <Table.Cell>{variant.sku ?? "-"}</Table.Cell>
                          <Table.Cell>{variant.price}</Table.Cell>
                          <Table.Cell>
                            <StatusBadge color={VARIANT_COLOR[variant.action]}>{variant.action}</StatusBadge>
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table>
                </div>
              )}

              {data.offers && (
                <Text size="small">
                  Vendor offers:{" "}
                  <span className="text-ui-fg-interactive">{data.offers.create}</span> created,{" "}
                  <span className="text-ui-fg-interactive">{data.offers.price_changes}</span> repriced
                  {data.offers.estimated ? " (estimate — variants would be created first)" : ""}
                </Text>
              )}
              {data.offers_error && (
                <Text size="small" className="text-ui-fg-error">
                  Offer plan unavailable: {data.offers_error}
                </Text>
              )}
            </>
          )}
        </FocusModal.Body>
        <FocusModal.Footer>
          <div className="flex w-full items-center justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
            {data && data.action !== "noop" && (
              <Button isLoading={queue.isPending} onClick={() => queue.mutate()}>
                Queue this sync
              </Button>
            )}
          </div>
        </FocusModal.Footer>
      </FocusModal.Content>
    </FocusModal>
  )
}
