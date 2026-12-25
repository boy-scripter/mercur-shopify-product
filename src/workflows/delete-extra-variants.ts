import { deleteProductVariantsWorkflow } from "@medusajs/medusa/core-flows"
import {
  createWorkflow,
  createStep,
  StepResponse,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { deleteOffersWorkflow } from "@mercurjs/core/workflows"
import { MedusaError } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE, STEP_MAX_RETRIES, VARIANT_METADATA_KEY } from "../lib/constants"
import { loadProduct } from "../lib/matching/existing-product"
import { queryAll } from "../lib/query"
import type { ShopifyProduct } from "../lib/types"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"

export type ExtraVariantsPlan = {
  /** Variants to delete (no order/cart references). */
  variant_ids: string[]
  /** Variants referenced by orders/carts, kept and reported. */
  skipped_ids: string[]
  /** Offers on the to-be-deleted variants. */
  offer_ids: string[]
}

/**
 * Finds variants of the master product that no Shopify variant maps to.
 * Variants referenced by order/cart line items are kept (never delete what a
 * cart or an order points at); the rest are reported for deletion along with
 * their offers.
 */
export const findExtraVariantsStep = createStep(
  { name: "find-shopify-extra-variants", maxRetries: STEP_MAX_RETRIES },
  async (input: { product_id: string; shopify_product_id: string }, { container }) => {
    const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
    const row = await service.findByShopifyId(input.shopify_product_id)
    const product = await loadProduct(container, input.product_id)
    if (!row || !product) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product or sync row disappeared mid-sync")
    }

    const plan: ExtraVariantsPlan = { variant_ids: [], skipped_ids: [], offer_ids: [] }
    const shopify = row.payload as unknown as ShopifyProduct
    const shopifyVariantIds = new Set(shopify.variants.map((v) => v.id))
    const unclaimed = product.variants.filter(
      (v) => !shopifyVariantIds.has(String(v.metadata?.[VARIANT_METADATA_KEY]))
    )
    const unclaimedIds = unclaimed.map((v) => v.id)
    if (!unclaimedIds.length) return new StepResponse(plan)

    // Keep variants referenced by carts or orders (completed orders still point
    // at their line items); report the skipped ones.
    const referenced = new Set<string>()
    for (const entity of ["order_line_item", "line_items"]) {
      const rows = await queryAll<{ variant_id: string | null }>(
        container,
        entity,
        ["variant_id"],
        { variant_id: unclaimedIds }
      )
      for (const item of rows) {
        if (item.variant_id) referenced.add(item.variant_id)
      }
    }

    const deletable = unclaimed.filter((v) => !referenced.has(v.id))
    plan.variant_ids = deletable.map((v) => v.id)
    plan.skipped_ids = unclaimed.filter((v) => referenced.has(v.id)).map((v) => v.id)
    if (plan.variant_ids.length) {
      const offers = await queryAll<{ id: string }>(container, "offer", ["id"], {
        variant_id: plan.variant_ids,
      })
      plan.offer_ids = offers.map((o) => o.id)
    }
    return new StepResponse(plan)
  }
)

/**
 * Deletes variants that Shopify no longer has (plus their offers), keeping any
 * variant referenced by a cart or an order. The sync workflow calls this after
 * variants are created/updated, so nothing is removed that a Shopify variant
 * just matched.
 */
export const deleteExtraVariantsWorkflow = createWorkflow(
  "delete-extra-variants",
  (input: { product_id: string; shopify_product_id: string }) => {
    const plan = findExtraVariantsStep(input)

    when("delete-orphan-offers", { plan }, ({ plan }) => plan.offer_ids.length > 0).then(() =>
      deleteOffersWorkflow.runAsStep({
        input: transform({ plan }, ({ plan }) => ({ ids: plan.offer_ids })),
      })
    )

    const deleted = when("delete-extra-variants", { plan }, ({ plan }) => plan.variant_ids.length > 0).then(
      () =>
        deleteProductVariantsWorkflow.runAsStep({
          input: transform({ plan }, ({ plan }) => ({ ids: plan.variant_ids })),
        })
    )

    return new WorkflowResponse(
      transform({ plan, deleted }, ({ plan }) => ({
        deleted: plan.variant_ids.length,
        skipped: plan.skipped_ids.length,
      }))
    )
  }
)
