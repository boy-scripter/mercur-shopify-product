import { toast } from "@medusajs/ui"
import { toMessage } from "./format-error"

const MAX_TOAST_LENGTH = 160

/** Error toast that stays small, however long the message is. */
export function toastError(error: unknown): void {
  const message = toMessage(error)
  const isTooLong = message.length > MAX_TOAST_LENGTH
  toast.error(isTooLong ? `${message.slice(0, MAX_TOAST_LENGTH - 1)}…` : message)
}
