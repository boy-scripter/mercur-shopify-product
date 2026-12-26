import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE } from "../../../../../../../lib/constants"
import { isJobKey } from "../../../../../../../lib/settings"
import type { ShopifySyncModuleService } from "../../../../../../../modules/shopify-sync"

/** "Run now": the job starts on its next tick, within a minute, on the server that runs jobs. */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { key } = req.params
  if (!isJobKey(key)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Unknown job")

  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  await service.saveJobState(key, { run_requested: true })
  res.json({ requested: true })
}
