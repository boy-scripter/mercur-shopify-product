import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { STEP_MAX_RETRIES } from "../../lib/constants"
import { buildOfferPlan, VariantMapping } from "../../lib/offer-plan"

export type { CreateOfferInput, OfferPlan, UpdateOfferInput, VariantMapping } from "../../lib/offer-plan"

/**
 * One master variant, one offer per vendor. Every vendor gets the Shopify price
 * and the single configured shipping profile. Inventory is not managed and
 * backorders are allowed, so the offer is always orderable.
 */
export const buildOfferPlanStep = createStep(
  { name: "build-shopify-offer-plan", maxRetries: STEP_MAX_RETRIES },
  async (variants: VariantMapping[], { container }) =>
    new StepResponse((await buildOfferPlan({ container, variants })).plan)
)
