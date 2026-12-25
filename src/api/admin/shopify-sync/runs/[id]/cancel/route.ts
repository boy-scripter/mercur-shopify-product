import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { cancelRun } from "../../../../../../lib/run"

/** Stops the run. Products already synced stay synced. */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  await cancelRun(req.scope, req.params.id)
  res.json({ cancelled: true })
}
