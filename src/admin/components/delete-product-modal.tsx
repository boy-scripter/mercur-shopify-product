import { Button, FocusModal, Heading, Text, toast } from "@medusajs/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { client } from "../lib/client"
import { toMessage } from "../lib/format-error"
import type { SyncRow } from "../lib/routes"

type Props = { row: SyncRow | null; onClose: () => void; onDone: () => void }

/**
 * Two-choice delete popup: "Delete master product too" (hard) removes the
 * master product; "Only delete from here" (soft) keeps it but unpublishes it.
 * Vendor offers are removed either way. Used by the products table and the
 * product-page widget.
 */
export const DeleteProductModal = ({ row, onClose, onDone }: Props) => {
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<"hard" | "soft" | null>(null)

  const del = useMutation({
    mutationFn: (m: "hard" | "soft") =>
      client.admin.shopifySync.products.$id.delete.mutate({ $id: row!.id, mode: m }),
    onSuccess: () => {
      toast.success(mode === "hard" ? "Deleted with master product" : "Deleted (product kept, unpublished)")
      queryClient.invalidateQueries({ queryKey: ["shopify-sync"] })
      onDone()
    },
    onError: (error) => toast.error(toMessage(error)),
  })

  const cancel = () => !del.isPending && onClose()

  return (
    <FocusModal open={!!row} onOpenChange={(next) => !next && cancel()}>
      <FocusModal.Content>
        <FocusModal.Header>
          <Heading>Delete “{row?.title ?? "product"}”</Heading>
        </FocusModal.Header>
        <FocusModal.Body className="flex flex-col gap-4 p-6">
          <Text size="small" className="text-ui-fg-subtle">
            This removes the sync row{row?.product_id ? " and the vendor offers it created" : ""}. How
            far should the delete go?
          </Text>

          <div className="flex flex-col gap-2">
            <Button
              variant="danger"
              isLoading={del.isPending && mode === "hard"}
              onClick={() => {
                setMode("hard")
                del.mutate("hard")
              }}
            >
              Delete master product too
            </Button>
            <Text size="small" className="text-ui-fg-subtle">
              Hard delete: removes the master product, its options/variants and vendor offers. The
              row becomes “deleted” — re-import it with Pull Products to sync again.
            </Text>

            <Button
              variant="secondary"
              isLoading={del.isPending && mode === "soft"}
              onClick={() => {
                setMode("soft")
                del.mutate("soft")
              }}
            >
              Only delete from here
            </Button>
            <Text size="small" className="text-ui-fg-subtle">
              Keeps the master product (sets it to draft) and removes the vendor offers.
            </Text>
          </div>
        </FocusModal.Body>
        <FocusModal.Footer>
          <Button variant="secondary" onClick={cancel}>
            Cancel
          </Button>
        </FocusModal.Footer>
      </FocusModal.Content>
    </FocusModal>
  )
}
