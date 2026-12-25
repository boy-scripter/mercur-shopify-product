import { Button, FocusModal, Heading, toast } from "@medusajs/ui"

type Props = {
  open: boolean
  title: string
  body: string
  onClose: () => void
}

/** Full, wrapped text (long errors, raw log rows) in a modal. */
export const TextDetailModal = ({ open, title, body, onClose }: Props) => (
  <FocusModal open={open} onOpenChange={(next) => !next && onClose()}>
    <FocusModal.Content>
      <FocusModal.Header>
        <Heading>{title}</Heading>
      </FocusModal.Header>
      <FocusModal.Body className="overflow-auto p-6">
        <div className="mb-3">
          <Button
            size="small"
            variant="secondary"
            onClick={() => navigator.clipboard.writeText(body).then(() => toast.success("Copied"))}
          >
            Copy
          </Button>
        </div>
        <pre className="text-ui-fg-base whitespace-pre-wrap break-words text-sm">{body}</pre>
      </FocusModal.Body>
    </FocusModal.Content>
  </FocusModal>
)
