import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { resumeRun } from "../../../../../../lib/run"

/** Re-queues the unfinished part of the current batch. Only works while the run is stuck. */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const run = await resumeRun(req.scope, req.params.id)
  res.status(202).json({ resumed: true, next_index: run.next_index, total: run.total })
}
