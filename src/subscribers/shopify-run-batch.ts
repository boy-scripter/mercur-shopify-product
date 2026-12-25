import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ShopifySyncEvents } from "../lib/constants"
import { processBatch } from "../lib/run"

/** One batch of a Sync Unsynced / Sync All run. See lib/run.ts. */
export default async function shopifyRunBatchHandler({
  event: { data },
  container,
}: SubscriberArgs<{ run_id: string; seq: number }>) {
  await processBatch(container, data.run_id, data.seq)
}

export const config: SubscriberConfig = { event: ShopifySyncEvents.RUN_BATCH }
