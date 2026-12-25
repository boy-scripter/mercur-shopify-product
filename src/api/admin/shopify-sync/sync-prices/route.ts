import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ShopifySyncEvents } from "../../../../lib/constants"
import { emitEvent } from "../../../../lib/enqueue"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  await emitEvent(req.scope, ShopifySyncEvents.PRICES_SYNC)
  res.status(202).json({ started: true })
}
