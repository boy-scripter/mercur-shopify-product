import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE } from "./constants"
import { formatError } from "./errors"
import type { SyncLogInput, SyncLogPatch, SyncLogRecord } from "./types"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"

const service = (container: MedusaContainer) =>
  container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)

function warn(container: MedusaContainer, action: string, error: unknown) {
  try {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .warn(`Shopify sync log: could not ${action}: ${formatError(error)}`)
  } catch {
    // logging must never break a sync
  }
}

/** Log helpers never throw: a logging problem must not fail a sync. */
export async function createLog(
  container: MedusaContainer,
  data: SyncLogInput
): Promise<SyncLogRecord | undefined> {
  try {
    return await service(container).createLog(data)
  } catch (error) {
    warn(container, "create log row", error)
    return undefined
  }
}

export async function updateLog(
  container: MedusaContainer,
  id: string | undefined,
  patch: SyncLogPatch
) {
  if (!id) return
  try {
    await service(container).updateLog(id, patch)
  } catch (error) {
    warn(container, "update log row", error)
  }
}

export async function startLogAttempt(container: MedusaContainer, id: string | undefined) {
  if (!id) return
  try {
    await service(container).startLogAttempt(id)
  } catch (error) {
    warn(container, "start log attempt", error)
  }
}
