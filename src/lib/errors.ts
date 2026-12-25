const MAX_LENGTH = 2000

/**
 * Turns anything that can be thrown into a readable string.
 * Medusa workflows often throw plain objects ({ action, handlerType, error }) or arrays,
 * which `String(error)` renders as "[object Object]".
 */
export function formatError(error: unknown): string {
  const text = describe(error, 0).trim() || "Unknown error"
  return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH - 1)}…` : text
}

function describe(error: unknown, depth: number): string {
  if (error === null || error === undefined) return "Unknown error"
  if (typeof error === "string") return error

  if (error instanceof Error) {
    const base = error.message || error.name
    const cause = (error as Error & { cause?: unknown }).cause
    return cause && depth < 3 ? `${base} (cause: ${describe(cause, depth + 1)})` : base
  }

  if (Array.isArray(error)) {
    return error.map((item) => describe(item, depth + 1)).filter(Boolean).join("; ")
  }

  if (typeof error === "object") {
    const record = error as Record<string, unknown>
    const inner = record.error ?? record.message ?? record.errors ?? record.detail
    if (inner !== undefined && inner !== error && depth < 4) {
      const step = typeof record.action === "string" ? `[${record.action}] ` : ""
      return step + describe(inner, depth + 1)
    }
    try {
      const json = JSON.stringify(error)
      if (json && json !== "{}") return json
    } catch {
      // circular structure, fall through
    }
    return "Unknown error (no message)"
  }

  return String(error)
}
