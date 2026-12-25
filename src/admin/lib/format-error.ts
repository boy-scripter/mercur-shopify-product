/** Readable message for anything thrown by the API client (never "[object Object]"). */
export function toMessage(error: unknown): string {
  if (!error) return "Unknown error"
  if (typeof error === "string") return error
  if (Array.isArray(error)) return error.map(toMessage).join("; ")

  if (typeof error === "object") {
    const record = error as Record<string, unknown>
    const inner = record.message ?? record.error ?? record.detail ?? record.errors
    if (typeof inner === "string" && inner !== "[object Object]") return inner
    if (inner && inner !== error) return toMessage(inner)
    try {
      const json = JSON.stringify(error)
      if (json && json !== "{}") return json
    } catch {
      // circular, fall through
    }
  }
  return "Request failed"
}
