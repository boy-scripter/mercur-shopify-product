import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { startRun } from "../../../../lib/run"

/**
 * Everything except deleted rows. Existing products are updated, never duplicated.
 * Starts a tracked run: one batch queued at a time, progress visible, resumable.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const run = await startRun(req.scope, "all")
  res.status(202).json({ queued: run?.total ?? 0, run_id: run?.id ?? null })
}
