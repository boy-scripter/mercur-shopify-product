import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SHOPIFY_SYNC_MODULE } from "../../../../lib/constants"
import { idleMs, isStuck, stuckAfterMs } from "../../../../lib/run"
import type { RunRecord } from "../../../../lib/types"
import type { ShopifySyncModuleService } from "../../../../modules/shopify-sync"

const decorate = (run: RunRecord) => ({
  ...run,
  stuck: isStuck(run),
  idle_seconds: Math.round(idleMs(run) / 1000),
})

/** The running run (if any) and the latest few runs. The product list is never sent. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const [active, recent] = await Promise.all([service.findActiveRun(), service.listRecentRuns(5)])

  res.json({
    active: active ? decorate(active) : null,
    recent: recent.map(decorate),
    stuck_after_seconds: Math.round(stuckAfterMs() / 1000),
  })
}
