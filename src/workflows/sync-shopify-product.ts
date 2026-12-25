import {
  batchProductVariantsWorkflow,
  createProductsWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows"
import {
  createWorkflow,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { createOffersWorkflow, updateOffersWorkflow } from "@mercurjs/core/workflows"
import { SYNC_ACTOR } from "../lib/constants"
import { deleteExtraVariantsWorkflow } from "./delete-extra-variants"
import { ensureOptionValuesWorkflow } from "./ensure-option-values"
import { buildOfferPlanStep } from "./steps/build-offer-plan"
import { buildSyncPlanStep } from "./steps/build-sync-plan"
import { collectVariantMappingsStep } from "./steps/collect-variant-mappings"
import { markSyncedStep } from "./steps/mark-row"

/**
 * Shopify product -> one master product (create or update) -> one offer per vendor.
 *
 * Strict dependency chain — every step's output feeds the next, so nothing runs
 * against half-written state:
 *
 *   buildSyncPlan
 *     -> create/update master product
 *     -> ensure-option-values      (all Shopify options + values must exist)
 *     -> batch-product-variants    (create/update only)
 *     -> delete-extra-variants     (variants Shopify no longer has)
 *     -> offers (create/update)
 *     -> markSynced
 *
 * Any failure rolls back the nested workflows, so a retry starts clean.
 */
export const syncShopifyProductWorkflow = createWorkflow(
  "sync-shopify-product",
  (input: { shopify_product_id: string }) => {
    const plan = buildSyncPlanStep({ shopify_product_id: input.shopify_product_id })

    // 1. Master product: create (new) or update (existing).
    const created = when("create-master-product", { plan }, ({ plan }) => plan.action === "create").then(
      () =>
        createProductsWorkflow.runAsStep({
          input: transform({ plan }, ({ plan }) => ({ products: [plan.create_input!] })),
        })
    )

    const updated = when("update-master-product", { plan }, ({ plan }) => plan.action === "update").then(
      () =>
        updateProductsWorkflow.runAsStep({
          input: transform({ plan }, ({ plan }) => {
            // Options and their Mercur attribute mirrors are reconciled in step 2
            // (`ensureOptionValuesWorkflow`), so updateProductsWorkflow only touches
            // product fields and never writes unmirrored options/values.
            const { options: _options, ...update } = plan.update_input!
            return {
              selector: { id: plan.product_id! },
              update,
            }
          }),
        })
    )

    const productId = transform({ plan, created }, ({ plan, created }) => {
      return plan.product_id ?? (created as { id: string }[] | undefined)?.[0]?.id
    }) as unknown as string

    // 2. Every Shopify option and value must exist before any variant is written.
    //    Depends on the update step (via `updated`), so it never reads stale options.
    const options = ensureOptionValuesWorkflow.runAsStep({
      input: transform({ plan, productId, updated }, ({ plan, productId }) => ({
        product_id: productId,
        shopify_product_id: plan.shopify_product_id,
      })),
    })

    // 3. Variants of an existing product (options were ensured in step 2).
    const batched = when(
      "batch-product-variants",
      { plan, productId, options },
      ({ plan }) => plan.action === "update" && plan.variants_create.length + plan.variants_update.length > 0
    ).then(() =>
      batchProductVariantsWorkflow.runAsStep({
        input: transform({ plan, productId, options }, ({ plan, productId }) => ({
          create: plan.variants_create.map((variant) => ({ ...variant, product_id: productId })),
          update: plan.variants_update,
        })),
      })
    )

    // 4. Delete variants Shopify no longer has, after create/update and before offers.
    const cleaned = when(
      "delete-extra-variants",
      { plan, productId, batched, options },
      ({ plan }) => plan.action === "update"
    ).then(() =>
      deleteExtraVariantsWorkflow.runAsStep({
        input: transform({ plan, productId, batched, options }, ({ plan, productId }) => ({
          product_id: productId,
          shopify_product_id: plan.shopify_product_id,
        })),
      })
    )

    // 5. Vendor offers, one per vendor per variant.
    const variants = collectVariantMappingsStep(
      transform({ plan, productId, cleaned }, ({ plan, productId }) => ({
        product_id: productId,
        shopify_product_id: plan.shopify_product_id,
      }))
    )
    const offerPlan = buildOfferPlanStep(variants)

    const createdOffers = when("create-offers", { offerPlan }, ({ offerPlan }) => offerPlan.create.length > 0)
      .then(() =>
        createOffersWorkflow.runAsStep({
          input: transform({ offerPlan }, ({ offerPlan }) => ({ offers: offerPlan.create })),
        })
      )

    const updatedOffers = when("update-offers", { offerPlan }, ({ offerPlan }) => offerPlan.update.length > 0)
      .then(() =>
        updateOffersWorkflow.runAsStep({
          input: transform({ offerPlan }, ({ offerPlan }) => ({
            offers: offerPlan.update,
            updated_by: SYNC_ACTOR,
          })),
        })
      )

    // 6. Tracking row, after everything above has succeeded.
    markSyncedStep(
      transform({ plan, productId, createdOffers, updatedOffers }, ({ plan, productId }) => ({
        row_id: plan.row_id,
        product_id: productId,
      }))
    )

    const variantsDeleted = transform({ cleaned }, ({ cleaned }) => cleaned?.deleted ?? 0)
    const variantsSkipped = transform({ cleaned }, ({ cleaned }) => cleaned?.skipped ?? 0)

    return new WorkflowResponse({
      product_id: productId,
      variants_deleted: variantsDeleted,
      variants_skipped: variantsSkipped,
    })
  }
)
